
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getBookingPaymentSummary } from "@/lib/payment-accounting";

export const runtime = "nodejs";

async function verifyAdmin(request: NextRequest) {
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return { error: "Admin authentication required.", status: 401 };
  }

  const token = authorization.slice(7);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return { error: "Server configuration is incomplete.", status: 500 };
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: authData, error: authError } =
    await userClient.auth.getUser(token);

  if (authError || !authData.user) {
    console.error("Admin token validation failed:", {
      message: authError?.message,
      status: authError?.status,
      hasUser: Boolean(authData.user),
    });

    return { error: "Invalid admin session.", status: 401 };
  }

  const { data: isAdmin, error: adminError } =
    await userClient.rpc("is_support_admin");

  if (adminError || isAdmin !== true) {
    return {
      error: "You are not authorised to manage payments.",
      status: 403,
    };
  }

  return { supabaseUrl, serviceKey };
}

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

function createAdminClient(supabaseUrl: string, serviceKey: string) {
  return createClient(supabaseUrl, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

// GET: Load bookings, payment summaries and saved payment links.
export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAdmin(request);

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const supabaseAdmin = createAdminClient(
      auth.supabaseUrl,
      auth.serviceKey
    );

    const { data: bookings, error } = await supabaseAdmin
      .from("booking_enquiries")
      .select(`
        id,
        booking_reference,
        name,
        phone,
        pickup,
        destination,
        travel_date,
        travellers,
        trip_type,
        confirmed_fare,
        status,
        created_at
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Booking enquiries error:", error);

      return NextResponse.json(
        { error: "Unable to load booking enquiries." },
        { status: 500 }
      );
    }

    const bookingsWithPayments = await Promise.all(
      (bookings ?? []).map(async (booking) => {
        const summary = await getBookingPaymentSummary(
          supabaseAdmin,
          String(booking.id),
          money(booking.confirmed_fare)
        );

        return {
          ...booking,
          totalQuotation: summary.totalQuotation,
          amountPaid: summary.amountPaid,
          balanceAmount: summary.balanceAmount,
          pendingAmount: summary.pendingAmount,
          availableToRequest: summary.availableToRequest,
          totalRefunded: summary.totalRefunded,
          paymentStatus: summary.paymentStatus,
        };
      })
    );

    const { data: paymentRequests, error: requestsError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .select(`
          id,
          booking_id,
          booking_reference,
          request_type,
          description,
          quotation_amount,
          advance_amount,
          processing_fee,
          amount_due,
          status,
          payment_token
        `)
        .order("id", { ascending: false });

    if (requestsError) {
      console.error("Payment requests loading error:", requestsError);

      return NextResponse.json(
        { error: "Unable to load saved payment requests." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      bookings: bookingsWithPayments,
      paymentRequests: paymentRequests ?? [],
    });
  } catch (error) {
    console.error("Payment bookings API error:", error);

    return NextResponse.json(
      { error: "Unable to load booking payment information." },
      { status: 500 }
    );
  }
}


// POST: Create a payment request atomically using the database booking lock.
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAdmin(request);

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    let body: {
      bookingId?: unknown;
      requestType?: unknown;
      description?: unknown;
      chargeAmount?: unknown;
      quotationAmount?: unknown;
      advanceAmount?: unknown;
      processingFee?: unknown;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const bookingId = Number(body.bookingId);

    if (!Number.isSafeInteger(bookingId) || bookingId < 1) {
      return NextResponse.json(
        { error: "Please select a valid booking." },
        { status: 400 }
      );
    }

    const requestType =
      body.requestType === "additional_charge"
        ? "additional_charge"
        : "booking";

    const processingFee = Number(body.processingFee ?? 0);

    let quotationAmount: number | null = null;
    let advanceAmount: number;
    let description: string | null = null;

    if (requestType === "additional_charge") {
      description = String(body.description ?? "").trim();
      advanceAmount = Number(body.chargeAmount);

      if (
        !description ||
        description.length > 250 ||
        !Number.isFinite(advanceAmount) ||
        advanceAmount <= 0 ||
        !Number.isFinite(processingFee) ||
        processingFee < 0
      ) {
        return NextResponse.json(
          {
            error:
              "Enter a valid charge description and amount. The description must be 250 characters or fewer.",
          },
          { status: 400 }
        );
      }
    } else {
      quotationAmount = Number(body.quotationAmount);
      advanceAmount = Number(body.advanceAmount);

      if (
        !Number.isFinite(quotationAmount) ||
        !Number.isFinite(advanceAmount) ||
        !Number.isFinite(processingFee) ||
        quotationAmount <= 0 ||
        advanceAmount <= 0 ||
        advanceAmount > quotationAmount ||
        processingFee < 0
      ) {
        return NextResponse.json(
          { error: "Please enter valid payment amounts." },
          { status: 400 }
        );
      }
    }

    const roundMoney = (value: number) =>
      Math.round((value + Number.EPSILON) * 100) / 100;

    const supabaseAdmin = createAdminClient(
      auth.supabaseUrl,
      auth.serviceKey
    );

    // The database function locks the booking, checks the balance,
    // and inserts the payment request in one atomic transaction.
    const { data, error } = await supabaseAdmin.rpc(
      "create_booking_payment_request_atomic",
      {
        p_booking_id: bookingId,
        p_request_type: requestType,
        p_description: description,
        p_quotation_amount:
          quotationAmount === null
            ? null
            : roundMoney(quotationAmount),
        p_advance_amount: roundMoney(advanceAmount),
        p_processing_fee: roundMoney(processingFee),
      }
    );

    if (error) {
      console.error("Atomic payment request error:", error);

      return NextResponse.json(
        { error: "Unable to create the payment request." },
        { status: 500 }
      );
    }

    if (!data || data.success !== true) {
      const status = Number(data?.status) || 400;

      return NextResponse.json(
        {
          error: data?.error || "Unable to create the payment request.",
          availableToRequest: data?.availableToRequest,
          totalQuotation: data?.totalQuotation,
          amountPaid: data?.amountPaid,
          balanceAmount: data?.balanceAmount,
        },
        { status }
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Payment request API error:", error);

    return NextResponse.json(
      { error: "Unable to create the payment request." },
      { status: 500 }
    );
  }
}

