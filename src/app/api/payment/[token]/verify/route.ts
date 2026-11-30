import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Razorpay from "razorpay";
import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export const runtime = "nodejs";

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
        .select(
          "id, booking_id, amount_due, currency, status"
        )
        .eq("payment_token", token)
        .maybeSingle();

    if (requestError) {
      console.error(
        "Payment request lookup error:",
        requestError
      );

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
      console.error(
        "Payment transaction lookup error:",
        transactionError
      );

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
      Number(transaction.amount) !==
        Number(paymentRequest.amount_due) ||
      transaction.currency !== paymentRequest.currency
    ) {
      return NextResponse.json(
        { error: "Payment amount validation failed." },
        { status: 400 }
      );
    }

    /*
     * If this exact transaction was already captured, do not call
     * Razorpay again. Instead, finish any database state that may
     * have failed during an earlier attempt.
     */
    if (
      transaction.payment_status === "captured" &&
      transaction.razorpay_payment_id === paymentId
    ) {
      const now = new Date().toISOString();

      const { error: requestUpdateError } =
        await supabaseAdmin
          .from("booking_payment_requests")
          .update({
            status: "paid",
            updated_at: now,
          })
          .eq("id", paymentRequest.id)
          .neq("status", "paid");

      if (requestUpdateError) {
        console.error(
          "Payment request recovery error:",
          requestUpdateError
        );

        return NextResponse.json(
          {
            error:
              "Payment was captured but payment status could not be fully synchronized. Please contact support.",
          },
          { status: 500 }
        );
      }

      const { error: bookingRecoveryError } =
        await supabaseAdmin
          .from("booking_enquiries")
          .update({
            status: "Paid",
            updated_at: now,
          })
          .eq("id", paymentRequest.booking_id)
          .neq("status", "Paid");

      if (bookingRecoveryError) {
        console.error(
          "Booking status recovery error:",
          bookingRecoveryError
        );

        return NextResponse.json(
          {
            error:
              "Payment was captured but booking status could not be fully synchronized. Please contact support.",
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: "Payment has already been verified.",
      });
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
    const razorpayPayment =
      await razorpay.payments.fetch(paymentId);

    if (
      razorpayPayment.order_id !== orderId ||
      Number(razorpayPayment.amount) !==
        Math.round(Number(paymentRequest.amount_due) * 100) ||
      razorpayPayment.currency !== paymentRequest.currency
    ) {
      return NextResponse.json(
        {
          error:
            "Razorpay payment details do not match the order.",
        },
        { status: 400 }
      );
    }

    let finalPayment = razorpayPayment;

    // Capture an authorized payment if automatic capture
    // has not already happened.
    if (razorpayPayment.status === "authorized") {
      finalPayment = await razorpay.payments.capture(
        paymentId,
        Number(razorpayPayment.amount),
        razorpayPayment.currency
      );
    }

    if (finalPayment.status !== "captured") {
      return NextResponse.json(
        {
          error:
            "Payment has not been captured yet. Please contact support if money was deducted.",
        },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();

    /*
     * Record the captured payment.
     *
     * The order ID and transaction ID are already tied to this
     * payment request, so the update is restricted to this
     * transaction.
     */
    const { error: updateTransactionError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .update({
          razorpay_payment_id: paymentId,
          razorpay_signature: signature,
          payment_status: "captured",
          payment_method: finalPayment.method ?? null,
          updated_at: now,
        })
        .eq("id", transaction.id);

    if (updateTransactionError) {
      console.error(
        "Transaction update error:",
        updateTransactionError
      );

      return NextResponse.json(
        {
          error:
            "Payment was captured but could not be recorded. Please contact support.",
        },
        { status: 500 }
      );
    }

    /*
     * Mark the payment request as paid.
     */
    const { error: updateRequestError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .update({
          status: "paid",
          updated_at: now,
        })
        .eq("id", paymentRequest.id);

    if (updateRequestError) {
      console.error(
        "Payment request update error:",
        updateRequestError
      );

      return NextResponse.json(
        {
          error:
            "Payment was captured but booking payment status could not be updated. Please contact support.",
        },
        { status: 500 }
      );
    }

    /*
     * Independently synchronize the booking.
     *
     * This is intentionally not conditional on whether the
     * payment request was already marked paid. That allows
     * retries/webhooks to repair a booking that was left behind.
     */
    const { error: bookingUpdateError } =
      await supabaseAdmin
        .from("booking_enquiries")
        .update({
          status: "Paid",
          updated_at: now,
        })
        .eq("id", paymentRequest.booking_id);

    if (bookingUpdateError) {
      console.error(
        "Booking status update error:",
        bookingUpdateError
      );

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
    });
  } catch (error) {
    console.error(
      "Razorpay payment verification error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Unable to verify payment. Please contact support.",
      },
      { status: 500 }
    );
  }
}