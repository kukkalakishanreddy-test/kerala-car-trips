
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

    // Handle refund events separately.
    if (event === "refund.processed") {
      const refund = payload.payload?.refund?.entity;

      if (!refund?.id || !refund?.payment_id || !refund?.amount) {
        return NextResponse.json(
          { error: "Refund details are incomplete." },
          { status: 400 }
        );
      }

      const { data: transaction, error: transactionError } =
        await supabaseAdmin
          .from("booking_payment_transactions")
          .select("id, payment_request_id, amount, currency")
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

      const refundAmount = Number(refund.amount) / 100;

      // Insert refund record. Duplicate webhook deliveries are safe.
      const { error: refundInsertError } = await supabaseAdmin
        .from("booking_payment_refunds")
        .upsert(
          {
            transaction_id: transaction.id,
            razorpay_refund_id: refund.id,
            razorpay_payment_id: refund.payment_id,
            amount: refundAmount,
            currency: transaction.currency,
            refund_status: "processed",
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "razorpay_refund_id",
            ignoreDuplicates: true,
          }
        );

      if (refundInsertError) {
        console.error("Refund record insert error:", refundInsertError);

        return NextResponse.json(
          { error: "Unable to record refund." },
          { status: 500 }
        );
      }

      // Calculate total processed refunds for this payment.
      const { data: refunds, error: refundsError } =
        await supabaseAdmin
          .from("booking_payment_refunds")
          .select("amount")
          .eq("transaction_id", transaction.id)
          .eq("refund_status", "processed");

      if (refundsError) {
        console.error("Refund total lookup error:", refundsError);

        return NextResponse.json(
          { error: "Unable to calculate refund total." },
          { status: 500 }
        );
      }

      const totalRefunded = (refunds ?? []).reduce(
        (total, item) => total + Number(item.amount),
        0
      );

      const originalAmount = Number(transaction.amount);

      if (totalRefunded > originalAmount) {
        console.error("Refund total exceeds original payment amount.");

        return NextResponse.json(
          { error: "Refund total exceeds payment amount." },
          { status: 400 }
        );
      }

      const paymentStatus =
        totalRefunded >= originalAmount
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

    // Handle normal payment events.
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

    if (paymentStatus === "captured") {
      const { data: paymentRequest } = await supabaseAdmin
        .from("booking_payment_requests")
        .select("id, booking_id, status")
        .eq("id", transaction.payment_request_id)
        .maybeSingle();

      if (paymentRequest && paymentRequest.status === "pending") {
        await supabaseAdmin
          .from("booking_payment_requests")
          .update({
            status: "paid",
            updated_at: new Date().toISOString(),
          })
          .eq("id", paymentRequest.id);

        await supabaseAdmin
          .from("booking_enquiries")
          .update({
            status: "Paid",
            updated_at: new Date().toISOString(),
          })
          .eq("id", paymentRequest.booking_id);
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
