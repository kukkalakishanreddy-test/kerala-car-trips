
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Razorpay from "razorpay";
import { getBookingPaymentSummary } from "@/lib/payment-accounting";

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

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!supabaseUrl || !serviceKey || !razorpayKeyId || !razorpayKeySecret) {
      return NextResponse.json(
        { error: "Payment server configuration is incomplete." },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data: payment, error: paymentError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .select(`
          id,
          booking_id,
          booking_reference,
          currency,
          amount_due,
          advance_amount,
          processing_fee,
          status,
          expires_at
        `)
        .eq("payment_token", token)
        .maybeSingle();

    if (paymentError) {
      console.error("Payment request lookup error:", paymentError);
      return NextResponse.json(
        { error: "Unable to retrieve payment request." },
        { status: 500 }
      );
    }

    if (!payment) {
      return NextResponse.json(
        { error: "Payment link not found." },
        { status: 404 }
      );
    }

    if (payment.status !== "pending") {
      return NextResponse.json(
        { error: "This payment request is no longer pending." },
        { status: 410 }
      );
    }

    if (
      payment.expires_at &&
      new Date(payment.expires_at).getTime() <= Date.now()
    ) {
      return NextResponse.json(
        { error: "This payment link has expired." },
        { status: 410 }
      );
    }

    if (payment.currency !== "INR") {
      return NextResponse.json(
        { error: "Unsupported payment currency." },
        { status: 400 }
      );
    }

    // Load the booking and its confirmed quotation.
    const { data: booking, error: bookingError } =
      await supabaseAdmin
        .from("booking_enquiries")
        .select("id, confirmed_fare, status")
        .eq("id", payment.booking_id)
        .single();

    if (bookingError || !booking) {
      console.error("Payment booking lookup error:", bookingError);
      return NextResponse.json(
        { error: "The booking linked to this payment could not be found." },
        { status: 404 }
      );
    }

    if (
      booking.status === "Cancelled" ||
      booking.status === "Trip Completed"
    ) {
      return NextResponse.json(
        { error: "Payment is not available for this booking." },
        { status: 410 }
      );
    }

    // Recalculate the current outstanding fare before using this link.
    const quotation = Number(booking.confirmed_fare ?? 0);

    if (!Number.isFinite(quotation) || quotation <= 0) {
      return NextResponse.json(
        { error: "The booking quotation is invalid." },
        { status: 409 }
      );
    }

    const summary = await getBookingPaymentSummary(
      supabaseAdmin,
      String(booking.id),
      quotation
    );

    const advanceAmount = Number(payment.advance_amount);
    const processingFee = Number(payment.processing_fee ?? 0);
    const amountDue = Number(payment.amount_due);

    if (
      !Number.isFinite(advanceAmount) ||
      !Number.isFinite(processingFee) ||
      !Number.isFinite(amountDue) ||
      advanceAmount <= 0 ||
      processingFee < 0 ||
      amountDue <= 0 ||
      Math.abs(amountDue - (advanceAmount + processingFee)) > 0.01
    ) {
      return NextResponse.json(
        { error: "The payment request amount is invalid." },
        { status: 400 }
      );
    }

    if (summary.balanceAmount <= 0.01) {
      return NextResponse.json(
        {
          error: "This booking is already fully paid.",
          paymentStatus: summary.paymentStatus,
          amountPaid: summary.amountPaid,
          balanceAmount: summary.balanceAmount,
        },
        { status: 409 }
      );
    }

    if (advanceAmount > summary.balanceAmount + 0.001) {
      return NextResponse.json(
        {
          error:
            "This payment link exceeds the remaining booking balance. Please contact the tour operator for an updated payment link.",
          amountPaid: summary.amountPaid,
          balanceAmount: summary.balanceAmount,
        },
        { status: 409 }
      );
    }

    const amountInPaise = Math.round(amountDue * 100);

    if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
      return NextResponse.json(
        { error: "Invalid payment amount." },
        { status: 400 }
      );
    }

    const razorpay = new Razorpay({
      key_id: razorpayKeyId,
      key_secret: razorpayKeySecret,
    });

    // Check whether this payment request already has a Razorpay order.
    const { data: existingTransaction, error: lookupError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .select(
          "id, razorpay_order_id, amount, currency, payment_status"
        )
        .eq("payment_request_id", payment.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (lookupError) {
      console.error("Existing order lookup error:", lookupError);
      return NextResponse.json(
        { error: "Unable to check existing payment orders." },
        { status: 500 }
      );
    }

    if (existingTransaction) {
      if (
        Number(existingTransaction.amount) !== amountDue ||
        existingTransaction.currency !== payment.currency
      ) {
        return NextResponse.json(
          { error: "Existing payment order amount does not match." },
          { status: 409 }
        );
      }

      if (
        ["captured", "partially_refunded", "refunded"].includes(
          existingTransaction.payment_status
        )
      ) {
        return NextResponse.json(
          {
            error:
              "A payment has already been recorded for this request. Please contact support if you need assistance.",
          },
          { status: 409 }
        );
      }

      if (
        !["created", "authorized", "failed"].includes(
          existingTransaction.payment_status
        )
      ) {
        return NextResponse.json(
          { error: "Existing payment order cannot be reused." },
          { status: 409 }
        );
      }

      // Reuse the existing order only after the balance check above.
      return NextResponse.json({
        success: true,
        order: {
          id: existingTransaction.razorpay_order_id,
          amount: amountInPaise,
          currency: payment.currency,
        },
        keyId: razorpayKeyId,
        bookingReference: payment.booking_reference,
      });
    }

    // No existing transaction: create the Razorpay order.
    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency: payment.currency,
      receipt: `KCT-${payment.id.replace(/-/g, "").slice(0, 24)}`,
      notes: {
        payment_request_id: payment.id,
        booking_reference: payment.booking_reference,
      },
    });

    const { error: transactionError } = await supabaseAdmin
      .from("booking_payment_transactions")
      .insert({
        payment_request_id: payment.id,
        razorpay_order_id: order.id,
        amount: payment.amount_due,
        currency: payment.currency,
        payment_status: "created",
      });

    if (transactionError) {
      console.error("Payment transaction insert error:", transactionError);

      return NextResponse.json(
        {
          error:
            "The payment order was created but could not be recorded. Please contact support before trying again.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
      },
      keyId: razorpayKeyId,
      bookingReference: payment.booking_reference,
    });
  } catch (error) {
    console.error("Razorpay order creation error:", error);

    return NextResponse.json(
      { error: "Unable to start the payment. Please try again later." },
      { status: 500 }
    );
  }
}
