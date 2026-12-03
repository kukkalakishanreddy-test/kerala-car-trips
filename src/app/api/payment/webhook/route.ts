
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getBookingPaymentSummary } from "@/lib/payment-accounting";

export const runtime = "nodejs";

function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
) {
  const expected = createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const expectedBuffer = Buffer.from(expected, "utf8");
  const receivedBuffer = Buffer.from(signature, "utf8");

  if (expectedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, receivedBuffer);
}

/**
 * Recalculate the complete booking payment history.
 * Preserve trip workflow statuses such as Cancelled and Trip Completed.
 */
async function synchronizeBookingPaymentStatus(
  supabaseAdmin: any,
  bookingId: number | string
) {
  const { data, error: bookingError } = await supabaseAdmin
    .from("booking_enquiries")
    .select("id, confirmed_fare, status")
    .eq("id", bookingId)
    .single();

  const booking = data as {
    id: number | string;
    confirmed_fare: number | string | null;
    status: string;
  } | null;

  if (bookingError || !booking) {
    console.error("Booking payment lookup error:", bookingError);
    throw new Error("Unable to retrieve booking payment details.");
  }

  if (
    booking.status === "Cancelled" ||
    booking.status === "Trip Completed"
  ) {
    return null;
  }

  const summary = await getBookingPaymentSummary(
    supabaseAdmin,
    String(bookingId),
    Number(booking.confirmed_fare ?? 0)
  );

  const { error: updateError } = await supabaseAdmin
    .from("booking_enquiries")
    .update({
      status: summary.paymentStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId);

  if (updateError) {
    console.error("Booking payment status update error:", updateError);
    throw new Error("Unable to synchronize booking payment status.");
  }

  return summary;
}

export async function POST(request: NextRequest) {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!webhookSecret || !supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { error: "Webhook server configuration is incomplete." },
        { status: 500 }
      );
    }

    const signature = request.headers.get("x-razorpay-signature");

    if (!signature) {
      return NextResponse.json(
        { error: "Missing webhook signature." },
        { status: 400 }
      );
    }

    const rawBody = await request.text();

    if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      return NextResponse.json(
        { error: "Invalid webhook signature." },
        { status: 400 }
      );
    }

    let payload: any;

    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid webhook payload." },
        { status: 400 }
      );
    }

    const event = payload.event;

    // Use an explicit client type because this project does not
    // provide generated Supabase database types.
    const supabaseAdmin: any = createClient(
      supabaseUrl,
      serviceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // --------------------------------------------------
    // REFUND PROCESSED
    // --------------------------------------------------

    if (event === "refund.processed") {
      const refund = payload.payload?.refund?.entity;

      if (
        !refund?.id ||
        !refund?.payment_id ||
        !Number.isSafeInteger(Number(refund.amount)) ||
        Number(refund.amount) <= 0
      ) {
        return NextResponse.json(
          { error: "Refund details are incomplete or invalid." },
          { status: 400 }
        );
      }

      const { data: transaction, error: transactionError } =
        await supabaseAdmin
          .from("booking_payment_transactions")
          .select(
            "id, payment_request_id, amount, currency, payment_status"
          )
          .eq("razorpay_payment_id", refund.payment_id)
          .maybeSingle();

      if (transactionError) {
        console.error("Refund transaction lookup error:", transactionError);

        return NextResponse.json(
          { error: "Unable to find payment transaction." },
          { status: 500 }
        );
      }

      if (!transaction) {
        return NextResponse.json({
          success: true,
          ignored: true,
          event,
        });
      }

      if (refund.currency && refund.currency !== transaction.currency) {
        return NextResponse.json(
          { error: "Refund currency does not match payment currency." },
          { status: 400 }
        );
      }

      const refundAmount = Number(refund.amount) / 100;
      const originalAmount = Number(transaction.amount);

      if (
        !Number.isFinite(refundAmount) ||
        refundAmount <= 0 ||
        refundAmount > originalAmount
      ) {
        return NextResponse.json(
          { error: "Invalid refund amount." },
          { status: 400 }
        );
      }

      // Check whether this refund was already recorded.
      const { data: existingRefund, error: existingRefundError } =
        await supabaseAdmin
          .from("booking_payment_refunds")
          .select("id, amount, refund_status")
          .eq("razorpay_refund_id", refund.id)
          .maybeSingle();

      if (existingRefundError) {
        console.error("Refund duplicate check error:", existingRefundError);

        return NextResponse.json(
          { error: "Unable to check existing refund." },
          { status: 500 }
        );
      }

      if (
        !existingRefund ||
        existingRefund.refund_status !== "processed"
      ) {
        // Calculate other processed refunds before recording this one.
        const { data: existingRefunds, error: refundsError } =
          await supabaseAdmin
            .from("booking_payment_refunds")
            .select("amount")
            .eq("transaction_id", transaction.id)
            .eq("refund_status", "processed")
            .neq(
              "razorpay_refund_id",
              refund.id
            );

        if (refundsError) {
          console.error("Refund total lookup error:", refundsError);

          return NextResponse.json(
            { error: "Unable to calculate existing refunds." },
            { status: 500 }
          );
        }

        const existingTotal = (existingRefunds ?? []).reduce(
          (total: number, item: any) =>
            total + Number(item.amount ?? 0),
          0
        );

        if (existingTotal + refundAmount > originalAmount + 0.001) {
          return NextResponse.json(
            { error: "Total refunds would exceed the original payment." },
            { status: 400 }
          );
        }

        if (existingRefund) {
          // Update an existing refund record to processed.
          const { error: refundUpdateError } = await supabaseAdmin
            .from("booking_payment_refunds")
            .update({
              amount: refundAmount,
              refund_status: "processed",
            })
            .eq("id", existingRefund.id);

          if (refundUpdateError) {
            console.error("Refund record update error:", refundUpdateError);

            return NextResponse.json(
              { error: "Unable to update refund record." },
              { status: 500 }
            );
          }
        } else {
          // Insert this refund only once.
          const { error: refundInsertError } = await supabaseAdmin
            .from("booking_payment_refunds")
            .insert({
              transaction_id: transaction.id,
              razorpay_refund_id: refund.id,
              amount: refundAmount,
              refund_status: "processed",
            });

          if (refundInsertError) {
            // A duplicate webhook delivery may hit the unique constraint.
            if (refundInsertError.code !== "23505") {
              console.error("Refund record insert error:", refundInsertError);

              return NextResponse.json(
                { error: "Unable to record refund." },
                { status: 500 }
              );
            }
          }
        }
      }

      // Recalculate total processed refunds.
      const { data: allRefunds, error: allRefundsError } =
        await supabaseAdmin
          .from("booking_payment_refunds")
          .select("amount")
          .eq("transaction_id", transaction.id)
          .eq("refund_status", "processed");

      if (allRefundsError) {
        console.error("Refund total calculation error:", allRefundsError);

        return NextResponse.json(
          { error: "Unable to calculate total refunds." },
          { status: 500 }
        );
      }

      const totalRefunded = (allRefunds ?? []).reduce(
        (total: number, item: any) =>
          total + Number(item.amount ?? 0),
        0
      );

      if (totalRefunded > originalAmount + 0.001) {
        return NextResponse.json(
          { error: "Refund total exceeds original payment." },
          { status: 400 }
        );
      }

      const paymentStatus =
        totalRefunded >= originalAmount - 0.001
          ? "refunded"
          : "partially_refunded";

      const { error: updateError } = await supabaseAdmin
        .from("booking_payment_transactions")
        .update({
          payment_status: paymentStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", transaction.id);

      if (updateError) {
        console.error("Refund payment update error:", updateError);

        return NextResponse.json(
          { error: "Unable to update payment status." },
          { status: 500 }
        );
      }

      // Recalculate the booking's net payment after this refund.
      try {
        const { data: paymentRequest, error: requestError } =
          await supabaseAdmin
            .from("booking_payment_requests")
            .select("booking_id")
            .eq("id", transaction.payment_request_id)
            .maybeSingle();

        if (requestError || !paymentRequest) {
          console.error("Refund booking lookup error:", requestError);

          return NextResponse.json(
            { error: "Unable to find booking for refund." },
            { status: 500 }
          );
        }

        const summary = await synchronizeBookingPaymentStatus(
          supabaseAdmin,
          paymentRequest.booking_id
        );

        return NextResponse.json({
          success: true,
          event,
          paymentStatus,
          totalRefunded,
          paymentSummary: summary,
        });
      } catch (error) {
        console.error("Refund booking synchronization error:", error);

        return NextResponse.json(
          {
            error:
              "Refund was recorded but booking payment status could not be synchronized.",
          },
          { status: 500 }
        );
      }
    }

    // --------------------------------------------------
    // NORMAL PAYMENT EVENTS
    // --------------------------------------------------

    const payment = payload.payload?.payment?.entity;

    if (!payment?.order_id || !payment.id) {
      return NextResponse.json({
        success: true,
        ignored: true,
        event,
      });
    }

    const { data: transaction, error: transactionError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .select(
          "id, payment_request_id, razorpay_payment_id, amount, currency, payment_status"
        )
        .eq("razorpay_order_id", payment.order_id)
        .maybeSingle();

    if (transactionError) {
      console.error("Webhook transaction lookup error:", transactionError);

      return NextResponse.json(
        { error: "Unable to process webhook." },
        { status: 500 }
      );
    }

    if (!transaction) {
      return NextResponse.json({
        success: true,
        ignored: true,
        event,
      });
    }

    const expectedAmount = Math.round(
      Number(transaction.amount) * 100
    );

    if (
      Number(payment.amount) !== expectedAmount ||
      payment.currency !== transaction.currency
    ) {
      return NextResponse.json(
        { error: "Payment details do not match the order." },
        { status: 400 }
      );
    }

    let paymentStatus:
      | "created"
      | "authorized"
      | "captured"
      | "failed"
      | "refunded"
      | "partially_refunded";

    switch (event) {
      case "payment.authorized":
        paymentStatus = "authorized";
        break;

      case "payment.captured":
        paymentStatus = "captured";
        break;

      case "payment.failed":
        paymentStatus = "failed";
        break;

      default:
        return NextResponse.json({
          success: true,
          ignored: true,
          event,
        });
    }

    // Never allow an old payment event to overwrite refund status.
    if (
      transaction.payment_status === "partially_refunded" ||
      transaction.payment_status === "refunded"
    ) {
      return NextResponse.json({
        success: true,
        ignored: true,
        reason: "Payment already has a refund status.",
        event,
      });
    }

    // Never allow a different Razorpay payment ID to replace the one
    // already associated with this transaction.
    if (
      transaction.razorpay_payment_id &&
      transaction.razorpay_payment_id !== payment.id
    ) {
      console.error("Webhook payment ID mismatch:", {
        transactionId: transaction.id,
        existingPaymentId: transaction.razorpay_payment_id,
        incomingPaymentId: payment.id,
        event,
      });

      return NextResponse.json({
        success: true,
        ignored: true,
        reason: "A different payment ID is already associated with this transaction.",
        event,
      });
    }

    // Older authorization/failure events must not downgrade a captured
    // or currently capturing transaction.
    if (
      (transaction.payment_status === "captured" ||
        transaction.payment_status === "capturing") &&
      (paymentStatus === "authorized" || paymentStatus === "failed")
    ) {
      return NextResponse.json({
        success: true,
        ignored: true,
        reason: "Payment is already captured or being captured.",
        event,
      });
    }

    const updateBuilder = supabaseAdmin
      .from("booking_payment_transactions")
      .update({
        razorpay_payment_id: payment.id,
        payment_status: paymentStatus,
        payment_method: payment.method ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", transaction.id)
      .eq("payment_status", transaction.payment_status);

    const updateQuery = transaction.razorpay_payment_id
      ? updateBuilder.eq(
          "razorpay_payment_id",
          transaction.razorpay_payment_id
        )
      : updateBuilder.is("razorpay_payment_id", null);

    const {
      data: updatedTransaction,
      error: updateTransactionError,
    } = await updateQuery.select("id").maybeSingle();

    if (updateTransactionError) {
      console.error(
        "Webhook transaction update error:",
        updateTransactionError
      );

      return NextResponse.json(
        { error: "Unable to update payment transaction." },
        { status: 500 }
      );
    }
    // --------------------------------------------------
    // CAPTURED PAYMENT: RECALCULATE BOOKING PAYMENT STATUS
    // --------------------------------------------------

       if (!updatedTransaction) {
      if (paymentStatus !== "captured") {
        return NextResponse.json({
          success: true,
          ignored: true,
          reason: "Transaction changed during webhook processing.",
          event,
        });
      }

      // A duplicate captured webhook may arrive after another
      // webhook already updated this transaction. Verify it.
      const { data: latestTransaction, error: latestTransactionError } =
        await supabaseAdmin
          .from("booking_payment_transactions")
          .select("id, payment_status, razorpay_payment_id")
          .eq("id", transaction.id)
          .maybeSingle();

      if (latestTransactionError) {
        console.error(
          "Webhook transaction recovery lookup error:",
          latestTransactionError
        );

        return NextResponse.json(
          { error: "Unable to verify captured transaction." },
          { status: 500 }
        );
      }

      if (
        !latestTransaction ||
        latestTransaction.payment_status !== "captured" ||
        latestTransaction.razorpay_payment_id !== payment.id
      ) {
        return NextResponse.json({
          success: true,
          ignored: true,
          reason: "Transaction changed and could not be verified as captured.",
          event,
        });
      }

      console.log(
        "Recovered duplicate captured webhook:",
        transaction.id
      );
    }
    if (paymentStatus === "captured") {
      const { data: paymentRequest, error: paymentRequestError } =
        await supabaseAdmin
          .from("booking_payment_requests")
          .select("id, booking_id, status")
          .eq("id", transaction.payment_request_id)
          .maybeSingle();

      if (paymentRequestError) {
        console.error("Payment request lookup error:", paymentRequestError);

        return NextResponse.json(
          { error: "Unable to find payment request." },
          { status: 500 }
        );
      }

      if (!paymentRequest) {
        console.error("Payment request not found for captured transaction.");

        return NextResponse.json(
          { error: "Payment request not found." },
          { status: 500 }
        );
      }

      // Update this individual payment request.
      if (paymentRequest.status !== "paid") {
        const { error: requestUpdateError } = await supabaseAdmin
          .from("booking_payment_requests")
          .update({
            status: "paid",
            updated_at: new Date().toISOString(),
          })
          .eq("id", paymentRequest.id);

        if (requestUpdateError) {
          console.error("Payment request update error:", requestUpdateError);

          return NextResponse.json(
            { error: "Unable to update payment request." },
            { status: 500 }
          );
        }
      }

      // Recalculate all captured payments and processed refunds.
      try {
        const summary = await synchronizeBookingPaymentStatus(
          supabaseAdmin,
          paymentRequest.booking_id
        );

        return NextResponse.json({
          success: true,
          event,
          paymentStatus,
          paymentSummary: summary,
        });
      } catch (error) {
        console.error("Booking payment synchronization error:", error);

        return NextResponse.json(
          {
            error:
              "Payment was recorded but booking payment status could not be synchronized.",
          },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      event,
      paymentStatus,
    });
  } catch (error) {
    console.error("Razorpay webhook error:", error);

    return NextResponse.json(
      { error: "Unable to process webhook." },
      { status: 500 }
    );
  }
}





