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

    let payload: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            method?: string;
          };
        };
      };
    };

    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid webhook payload." },
        { status: 400 }
      );
    }

    const event = payload.event;

    const payment = payload.payload?.payment?.entity;

    if (!payment?.order_id || !payment.id) {
      return NextResponse.json({
        success: true,
        ignored: true,
      });
    }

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

    const { data: transaction, error: transactionError } =
      await supabaseAdmin
        .from("booking_payment_transactions")
        .select(
          "id, payment_request_id, amount, currency, payment_status"
        )
        .eq("razorpay_order_id", payment.order_id)
        .maybeSingle();

    if (transactionError) {
      console.error(
        "Webhook transaction lookup error:",
        transactionError
      );

      return NextResponse.json(
        { error: "Unable to process webhook." },
        { status: 500 }
      );
    }

    if (!transaction) {
      // The order may belong to another environment or may not
      // have been recorded yet. Do not create an unknown transaction.
      return NextResponse.json({
        success: true,
        ignored: true,
      });
    }

    const expectedAmount = Math.round(
      Number(transaction.amount) * 100
    );

    if (
      Number(payment.amount) !== expectedAmount ||
      payment.currency !== transaction.currency
    ) {
      console.error("Webhook amount/currency mismatch.");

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

      case "refund.processed":
        paymentStatus = "refunded";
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

    // Only a captured payment should mark the payment request as paid.
    if (paymentStatus === "captured") {
      const { data: paymentRequest } =
        await supabaseAdmin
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