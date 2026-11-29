
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Razorpay from "razorpay";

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

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Retrieve the payment request using its private token.
    const { data: payment, error: paymentError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .select(
          "id, booking_reference, currency, amount_due, status, expires_at"
        )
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

    // Convert the database amount into paise.
    const amountInPaise = Math.round(
      Number(payment.amount_due) * 100
    );

    if (
      !Number.isSafeInteger(amountInPaise) ||
      amountInPaise <= 0
    ) {
      return NextResponse.json(
        { error: "Invalid payment amount." },
        { status: 400 }
      );
    }

    // Initialize Razorpay on the server only.
    const razorpay = new Razorpay({
      key_id: razorpayKeyId,
      key_secret: razorpayKeySecret,
    });

    // Create the order using the amount stored in Supabase.
    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt: `KCT-${payment.id.replace(/-/g, "").slice(0, 24)}`,
      notes: {
        payment_request_id: payment.id,
        booking_reference: payment.booking_reference,
      },
    });

    // Record the Razorpay order in our transaction table.
    const { error: transactionError } = await supabaseAdmin
      .from("booking_payment_transactions")
      .insert({
        payment_request_id: payment.id,
        razorpay_order_id: order.id,
        amount: payment.amount_due,
        currency: "INR",
        payment_status: "created",
      });

    if (transactionError) {
      console.error(
        "Payment transaction insert error:",
        transactionError
      );

      return NextResponse.json(
        {
          error:
            "The payment order was created but could not be recorded. Please contact support before trying again.",
        },
        { status: 500 }
      );
    }

    await supabaseAdmin
      .from("booking_payment_requests")
      .update({
        updated_at: new Date().toISOString(),
      })
      .eq("id", payment.id);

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
