
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

// Verify that the request comes from an authenticated admin.
async function verifyAdmin(request: NextRequest) {
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return {
      error: "Admin authentication required.",
      status: 401,
    };
  }

  const token = authorization.slice(7);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return {
      error: "Server configuration is incomplete.",
      status: 500,
    };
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
    return {
      error: "Invalid admin session.",
      status: 401,
    };
  }

  const { data: isAdmin, error: adminError } =
    await userClient.rpc("is_support_admin");

  if (adminError || isAdmin !== true) {
    return {
      error: "You are not authorised to manage payments.",
      status: 403,
    };
  }

  return {
    supabaseUrl,
    serviceKey,
  };
}

// GET: Load booking enquiries for the admin payments page.
export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAdmin(request);

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const supabaseAdmin = createClient(
      auth.supabaseUrl,
      auth.serviceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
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

    return NextResponse.json({
      success: true,
      bookings: bookings ?? [],
    });
  } catch (error) {
    console.error("Payment bookings API error:", error);

    return NextResponse.json(
      { error: "Unable to load booking enquiries." },
      { status: 500 }
    );
  }
}

// POST: Create a payment request for a selected booking.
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
    const quotationAmount = Number(body.quotationAmount);
    const advanceAmount = Number(body.advanceAmount);
    const processingFee = Number(body.processingFee ?? 0);

    if (
      !Number.isSafeInteger(bookingId) ||
      bookingId < 1 ||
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

    // Initial implementation uses INR.
    const currency = "INR";

    const quotation = Number(quotationAmount.toFixed(2));
    const advance = Number(advanceAmount.toFixed(2));
    const fee = Number(processingFee.toFixed(2));
    const amountDue = Number((advance + fee).toFixed(2));

    const supabaseAdmin = createClient(
      auth.supabaseUrl,
      auth.serviceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // Find the booking and its current status.
    const { data: booking, error: bookingError } =
      await supabaseAdmin
        .from("booking_enquiries")
        .select("id, booking_reference, status")
        .eq("id", bookingId)
        .single();

    if (bookingError || !booking) {
      return NextResponse.json(
        { error: "Booking not found." },
        { status: 404 }
      );
    }

    // Prevent payment requests for paid, cancelled or completed bookings.
    if (
      booking.status === "Paid" ||
      booking.status === "Cancelled" ||
      booking.status === "Trip Completed"
    ) {
      return NextResponse.json(
        {
          error:
            "A payment request cannot be created for this booking status.",
        },
        { status: 409 }
      );
    }

    // Prevent another active payment request for the same booking.
    const { data: existingRequest, error: existingRequestError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .select("id")
        .eq("booking_id", booking.id)
        .eq("status", "pending")
        .limit(1)
        .maybeSingle();

    if (existingRequestError) {
      console.error(
        "Existing payment request lookup error:",
        existingRequestError
      );

      return NextResponse.json(
        { error: "Unable to check existing payment requests." },
        { status: 500 }
      );
    }

    if (existingRequest) {
      return NextResponse.json(
        {
          error:
            "An active payment request already exists for this booking.",
        },
        { status: 409 }
      );
    }

    // Create the payment request first.
    const { data: paymentRequest, error: insertError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .insert({
          booking_id: booking.id,
          booking_reference: booking.booking_reference,
          currency,
          quotation_amount: quotation,
          advance_amount: advance,
          processing_fee: fee,
          amount_due: amountDue,
          status: "pending",
        })
        .select("id, booking_reference, payment_token, amount_due")
        .single();

    if (insertError || !paymentRequest) {
      console.error("Payment request error:", insertError);

      return NextResponse.json(
        { error: "Unable to create the payment request." },
        { status: 500 }
      );
    }

    // Update the booking after the payment request is created.
    const { error: updateError } = await supabaseAdmin
      .from("booking_enquiries")
      .update({
        confirmed_fare: quotation,
        status: "Payment Requested",
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingId);

    if (updateError) {
      console.error("Booking update error:", updateError);

      // Do not leave an active payment request if the booking update fails.
      await supabaseAdmin
        .from("booking_payment_requests")
        .delete()
        .eq("id", paymentRequest.id);

      return NextResponse.json(
        { error: "Unable to update the booking quotation." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      paymentRequest: {
        id: paymentRequest.id,
        bookingReference: paymentRequest.booking_reference,
        paymentToken: paymentRequest.payment_token,
        amountDue: paymentRequest.amount_due,
      },
    });
  } catch (error) {
    console.error("Payment request API error:", error);

    return NextResponse.json(
      { error: "Unable to create the payment request." },
      { status: 500 }
    );
  }
}
