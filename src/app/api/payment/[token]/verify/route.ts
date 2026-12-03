
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Razorpay from "razorpay";
import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { getBookingPaymentSummary } from "@/lib/payment-accounting";

export const runtime = "nodejs";

async function synchronizeBookingPaymentStatus(
  supabaseAdmin: any,
  bookingId: number | string
) {
  const { data, error: bookingError } = await supabaseAdmin
    .from("booking_enquiries")
    .select("id, confirmed_fare, status")
    .eq("id", bookingId)
    .single();

  const booking = data as unknown as {
    id: number | string;
    confirmed_fare: number | string | null;
    status: string;
  } | null;

  if (bookingError || !booking) {
    console.error("Booking payment status lookup error:", bookingError);
    throw new Error("Unable to retrieve booking payment status.");
  }

  // Do not overwrite the booking's trip workflow status.
  if (
    booking.status === "Cancelled" ||
    booking.status === "Trip Completed"
  ) {
    return;
  }

  const quotation = Number(booking.confirmed_fare ?? 0);

  const summary = await getBookingPaymentSummary(
    supabaseAdmin,
    String(bookingId),
    quotation
  );

  const adminClient = supabaseAdmin as any;

  const { error: updateError } = await adminClient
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

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(token)) {
      return NextResponse.json(
        { error: "Invalid payment link." },
        { status: 400 }
      );
    }

    const body = await request.json();

    const orderId =
      typeof body.razorpay_order_id === "string"
        ? body.razorpay_order_id
        : "";

    const paymentId =
      typeof body.razorpay_payment_id === "string"
        ? body.razorpay_payment_id
        : "";

    const signature =
      typeof body.razorpay_signature === "string"
        ? body.razorpay_signature
        : "";

    if (
      !orderId ||
      !paymentId ||
      !/^[a-f0-9]{64}$/i.test(signature)
    ) {
      return NextResponse.json(
        { error: "Invalid payment verification details." },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

    if (
      !supabaseUrl ||
      !serviceKey ||
      !razorpayKeyId ||
      !razorpayKeySecret
    ) {
      return NextResponse.json(
        { error: "Payment server configuration is incomplete." },
        { status: 500 }
      );
    }

    // Verify Razorpay Checkout signature.
    const expectedSignature = createHmac(
      "sha256",
      razorpayKeySecret
    )
      .update(`${orderId}|${paymentId}`)
      .digest();

    const receivedSignature = Buffer.from(signature, "hex");

    if (
      receivedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(expectedSignature, receivedSignature)
    ) {
      return NextResponse.json(
        { error: "Payment signature verification failed." },
        { status: 400 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Find the payment request.
    const { data: paymentRequest, error: requestError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .select("id, booking_id, amount_due, currency, status")
        .eq("payment_token", token)
        .maybeSingle();

    if (requestError) {
      console.error("Payment request lookup error:", requestError);

      return NextResponse.json(
        { error: "Unable to retrieve payment request." },
        { status: 500 }
      );
    }

    if (!paymentRequest) {
      return NextResponse.json(
        { error: "Payment request not found." },
        { status: 404 }
      );
    }

    // Find the transaction for this exact Razorpay order.
    const { data: transaction, error: transactionError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .select(
          "id, payment_request_id, razorpay_payment_id, amount, currency, payment_status"
        )
        .eq("payment_request_id", paymentRequest.id)
        .eq("razorpay_order_id", orderId)
        .maybeSingle();

    if (transactionError) {
      console.error("Payment transaction lookup error:", transactionError);

      return NextResponse.json(
        { error: "Unable to retrieve payment order." },
        { status: 500 }
      );
    }

    if (!transaction) {
      return NextResponse.json(
        { error: "Payment order not found." },
        { status: 404 }
      );
    }

    // Verify the stored transaction amount and currency.
    if (
      Number(transaction.amount) !== Number(paymentRequest.amount_due) ||
      transaction.currency !== paymentRequest.currency
    ) {
      return NextResponse.json(
        { error: "Payment amount validation failed." },
        { status: 400 }
      );
    }

    /*
     * Never allow a different Razorpay payment ID to replace
     * the payment already associated with this transaction.
     */
    if (
      transaction.razorpay_payment_id &&
      transaction.razorpay_payment_id !== paymentId
    ) {
      console.error("Payment ID mismatch:", {
        transactionId: transaction.id,
        existingPaymentId: transaction.razorpay_payment_id,
        incomingPaymentId: paymentId,
      });

      return NextResponse.json(
        {
          error:
            "A different payment is already associated with this transaction. Please contact support.",
        },
        { status: 409 }
      );
    }

    /*
     * Recovery path:
     * If this exact transaction was already captured, repair
     * the payment request and booking status without calling
     * Razorpay again.
     */
    if (
      transaction.payment_status === "captured" &&
      transaction.razorpay_payment_id === paymentId
    ) {
      const now = new Date().toISOString();

      const { error: requestUpdateError } = await supabaseAdmin
        .from("booking_payment_requests")
        .update({
          status: "paid",
          updated_at: now,
        })
        .eq("id", paymentRequest.id)
        .neq("status", "paid");

      if (requestUpdateError) {
        console.error("Payment request recovery error:", requestUpdateError);

        return NextResponse.json(
          {
            error:
              "Payment was captured but payment status could not be fully synchronized. Please contact support.",
          },
          { status: 500 }
        );
      }

      try {
        const summary = await synchronizeBookingPaymentStatus(
          supabaseAdmin,
          paymentRequest.booking_id
        );

        return NextResponse.json({
          success: true,
          message: "Payment has already been verified.",
          paymentSummary: summary,
        });
      } catch (error) {
        console.error("Booking status recovery error:", error);

        return NextResponse.json(
          {
            error:
              "Payment was captured but booking status could not be fully synchronized. Please contact support.",
          },
          { status: 500 }
        );
      }
    }

    // A payment request must still be usable.
    if (paymentRequest.status !== "pending") {
      return NextResponse.json(
        { error: "This payment request is no longer pending." },
        { status: 410 }
      );
    }

    const razorpay = new Razorpay({
      key_id: razorpayKeyId,
      key_secret: razorpayKeySecret,
    });

    // Fetch the actual payment directly from Razorpay.
    const razorpayPayment = await razorpay.payments.fetch(paymentId);

    if (
      razorpayPayment.order_id !== orderId ||
      Number(razorpayPayment.amount) !==
        Math.round(Number(paymentRequest.amount_due) * 100) ||
      razorpayPayment.currency !== paymentRequest.currency
    ) {
      return NextResponse.json(
        {
          error: "Razorpay payment details do not match the order.",
        },
        { status: 400 }
      );
    }

    /*
     * AUTOMATIC CAPTURE
     *
     * Razorpay handles capture according to the account's
     * Automatic Capture settings. Never manually capture here.
     */
    if (razorpayPayment.status !== "captured") {
      return NextResponse.json(
        {
          success: false,
          pending: razorpayPayment.status === "authorized",
          message:
            razorpayPayment.status === "authorized"
              ? "Your payment is authorised and awaiting automatic capture. Please do not pay again. Check the payment status shortly."
              : "Payment has not been captured. Please check the payment status or contact support.",
        },
        { status: 409 }
      );
    }

    const finalPayment = razorpayPayment;
    const now = new Date().toISOString();

    /*
     * Finalize only the transaction associated with this
     * Razorpay payment ID.
     */
    const updateBuilder = supabaseAdmin
      .from("booking_payment_transactions")
      .update({
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
        payment_status: "captured",
        payment_method: finalPayment.method ?? null,
        updated_at: now,
      })
      .eq("id", transaction.id)
      .in("payment_status", ["created", "authorized", "capturing"]);

    const updateQuery = transaction.razorpay_payment_id
      ? updateBuilder.eq("razorpay_payment_id", paymentId)
      : updateBuilder.is("razorpay_payment_id", null);

    const {
      data: updatedTransaction,
      error: updateTransactionError,
    } = await updateQuery.select("id").maybeSingle();

    if (updateTransactionError) {
      console.error("Transaction update error:", updateTransactionError);

      return NextResponse.json(
        {
          error:
            "Payment was captured but could not be recorded. Please contact support.",
        },
        { status: 500 }
      );
    }

    /*
     * A webhook may have finalized the same captured payment
     * before this verification request updated the transaction.
     */
    if (!updatedTransaction) {
      const {
        data: latestTransaction,
        error: latestTransactionError,
      } = await supabaseAdmin
        .from("booking_payment_transactions")
        .select("payment_status, razorpay_payment_id")
        .eq("id", transaction.id)
        .maybeSingle();

      if (
        latestTransactionError ||
        latestTransaction?.payment_status !== "captured" ||
        latestTransaction?.razorpay_payment_id !== paymentId
      ) {
        console.error("Transaction finalization conflict:", {
          transactionId: transaction.id,
          latestTransaction,
          latestTransactionError,
        });

        return NextResponse.json(
          {
            error:
              "Payment was captured but its transaction status needs reconciliation. Please contact support.",
          },
          { status: 500 }
        );
      }
    }

    // Mark this individual payment request as paid.
    const { error: updateRequestError } = await supabaseAdmin
      .from("booking_payment_requests")
      .update({
        status: "paid",
        updated_at: now,
      })
      .eq("id", paymentRequest.id);

    if (updateRequestError) {
      console.error("Payment request update error:", updateRequestError);

      return NextResponse.json(
        {
          error:
            "Payment was captured but booking payment status could not be updated. Please contact support.",
        },
        { status: 500 }
      );
    }

    /*
     * Recalculate the complete booking payment history.
     * An advance results in Partially Paid; only the full
     * quotation results in Paid.
     */
    let summary;

    try {
      summary = await synchronizeBookingPaymentStatus(
        supabaseAdmin,
        paymentRequest.booking_id
      );
    } catch (error) {
      console.error("Booking status synchronization error:", error);

      return NextResponse.json(
        {
          error:
            "Payment was captured and recorded, but booking status could not be synchronized. Please contact support.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Payment verified successfully.",
      paymentSummary: summary,
    });
  } catch (error) {
    console.error("Razorpay payment verification error:", error);

    return NextResponse.json(
      {
        error: "Unable to verify payment. Please contact support.",
      },
      { status: 500 }
    );
  }
}
