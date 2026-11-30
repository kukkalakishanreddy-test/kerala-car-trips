
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "node:crypto";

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

    const supabaseAdmin = createClient(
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
          .select("id, amount, currency, payment_status")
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
          .select("id")
          .eq("razorpay_refund_id", refund.id)
          .maybeSingle();

      if (existingRefundError) {
        console.error("Refund duplicate check error:", existingRefundError);

        return NextResponse.json(
          { error: "Unable to check existing refund." },
          { status: 500 }
        );
      }

      if (!existingRefund) {
        // Calculate existing refunds before inserting.
        const { data: existingRefunds, error: refundsError } =
          await supabaseAdmin
            .from("booking_payment_refunds")
            .select("amount")
            .eq("transaction_id", transaction.id)
            .eq("refund_status", "processed");

        if (refundsError) {
          console.error("Refund total lookup error:", refundsError);

          return NextResponse.json(
            { error: "Unable to calculate existing refunds." },
            { status: 500 }
          );
        }

        const existingTotal = (existingRefunds ?? []).reduce(
          (total, item) => total + Number(item.amount),
          0
        );

        if (existingTotal + refundAmount > originalAmount + 0.001) {
          return NextResponse.json(
            { error: "Total refunds would exceed the original payment." },
            { status: 400 }
          );
        }

        // Only insert columns that exist in the actual table.
        const { error: refundInsertError } = await supabaseAdmin
          .from("booking_payment_refunds")
          .insert({
            transaction_id: transaction.id,
            razorpay_refund_id: refund.id,
            amount: refundAmount,
            refund_status: "processed",
          });

        if (refundInsertError) {
          // Handle a duplicate webhook delivery safely.
          if (refundInsertError.code !== "23505") {
            console.error("Refund record insert error:", refundInsertError);

            return NextResponse.json(
              { error: "Unable to record refund." },
              { status: 500 }
            );
          }
        }
      }

      // Recalculate total refunds after insertion or duplicate delivery.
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
        (total, item) => total + Number(item.amount),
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

      return NextResponse.json({
        success: true,
        event,
        paymentStatus,
        totalRefunded,
      });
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
          "id, payment_request_id, amount, currency, payment_status"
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

    // A captured payment must not be downgraded by an older event.
    if (
      transaction.payment_status === "captured" &&
      (paymentStatus === "authorized" || paymentStatus === "failed")
    ) {
      return NextResponse.json({
        success: true,
        ignored: true,
        reason: "Payment is already captured.",
        event,
      });
    }

    const { error: updateTransactionError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .update({
          razorpay_payment_id: payment.id,
          payment_status: paymentStatus,
          payment_method: payment.method ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", transaction.id);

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
    // CAPTURED PAYMENT: ENSURE BOTH RECORDS ARE PAID
    // --------------------------------------------------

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

      // Update the payment request if it is not already paid.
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

      // Always update the booking, even if the payment request
      // was already marked as paid by an earlier attempt.
      const { error: bookingUpdateError } = await supabaseAdmin
        .from("booking_enquiries")
        .update({
          status: "Paid",
          updated_at: new Date().toISOString(),
        })
        .eq("id", paymentRequest.booking_id);

      if (bookingUpdateError) {
        console.error("Booking status update error:", bookingUpdateError);

        return NextResponse.json(
          { error: "Unable to update booking status." },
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
