
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

export async function GET(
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

    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { error: "Server configuration is incomplete." },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data: payment, error } = await supabaseAdmin
      .from("booking_payment_requests")
      .select(`
        booking_reference,
        request_type,
        description,
        currency,
        quotation_amount,
        advance_amount,
        processing_fee,
        amount_due,
        status,
        expires_at
      `)
      .eq("payment_token", token)
      .maybeSingle();

    if (error) {
      console.error("Customer payment lookup error:", error);

      return NextResponse.json(
        { error: "Unable to retrieve payment details." },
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
        { error: "This payment link is no longer available." },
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

    return NextResponse.json({
      success: true,
      payment: {
        bookingReference: payment.booking_reference,
        requestType: payment.request_type || "booking",
        description: payment.description,
        currency: payment.currency,
        quotationAmount: payment.quotation_amount,
        advanceAmount: payment.advance_amount,
        processingFee: payment.processing_fee,
        amountDue: payment.amount_due,
        expiresAt: payment.expires_at,
      },
    });
  } catch (error) {
    console.error("Customer payment API error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve payment details." },
      { status: 500 }
    );
  }
}
