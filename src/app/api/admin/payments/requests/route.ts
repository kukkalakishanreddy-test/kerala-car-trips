
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getBookingPaymentSummary } from "@/lib/payment-accounting";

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
    console.error("Admin token validation failed:", {
      message: authError?.message,
      status: authError?.status,
      hasUser: Boolean(authData.user),
    });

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

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

// GET: Load bookings with their payment summaries.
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
          totalRefunded: summary.totalRefunded,
          paymentStatus: summary.paymentStatus,
        };
      })
    );

    return NextResponse.json({
      success: true,
      bookings: bookingsWithPayments,
    });
  } catch (error) {
    console.error("Payment bookings API error:", error);

    return NextResponse.json(
      { error: "Unable to load booking payment information." },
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

    // Find the booking and its current details.
    const { data: booking, error: bookingError } =
      await supabaseAdmin
        .from("booking_enquiries")
        .select(
          "id, booking_reference, status, confirmed_fare"
        )
        .eq("id", bookingId)
        .single();

    if (bookingError || !booking) {
      return NextResponse.json(
        { error: "Booking not found." },
        { status: 404 }
      );
    }

    // Cancelled and completed bookings cannot receive new payment requests.
    if (
      booking.status === "Cancelled" ||
      booking.status === "Trip Completed"
    ) {
      return NextResponse.json(
        {
          error:
            "A payment request cannot be created for a cancelled or completed booking.",
        },
        { status: 409 }
      );
    }

    // Calculate actual payments received, less processed refunds.
    const existingQuotation = money(booking.confirmed_fare);

    const currentSummary = await getBookingPaymentSummary(
      supabaseAdmin,
      String(booking.id),
      existingQuotation > 0 ? existingQuotation : undefined
    );

    const amountAlreadyPaid = currentSummary.amountPaid;

    // Once money has been received, do not allow the quotation to change.
    if (
      amountAlreadyPaid > 0 &&
      currentSummary.totalQuotation > 0 &&
      Math.abs(quotation - currentSummary.totalQuotation) > 0.01
    ) {
      return NextResponse.json(
        {
          error:
            "The quotation cannot be changed after a payment has been received.",
          totalQuotation: currentSummary.totalQuotation,
          amountPaid: amountAlreadyPaid,
          balanceAmount: currentSummary.balanceAmount,
        },
        { status: 409 }
      );
    }

    // Use the new quotation for an unpaid booking.
    const effectiveQuotation =
      amountAlreadyPaid > 0
        ? currentSummary.totalQuotation
        : quotation;

    const remainingBalance = Number(
      Math.max(0, effectiveQuotation - amountAlreadyPaid).toFixed(2)
    );

    if (remainingBalance <= 0.01) {
      return NextResponse.json(
        {
          error:
            "This booking is fully paid. No further payment request is allowed.",
          totalQuotation: effectiveQuotation,
          amountPaid: amountAlreadyPaid,
          balanceAmount: 0,
          paymentStatus: "Paid",
        },
        { status: 409 }
      );
    }

    // The advance cannot exceed the outstanding fare balance.
    if (advance > remainingBalance + 0.001) {
      return NextResponse.json(
        {
         error: `The maximum additional advance payment is ₹${remainingBalance.toFixed(2)}.`,
          totalQuotation: effectiveQuotation,
          amountPaid: amountAlreadyPaid,
          balanceAmount: remainingBalance,
        },
        { status: 400 }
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

    // Create the payment request.
    const { data: paymentRequest, error: insertError } =
      await supabaseAdmin
        .from("booking_payment_requests")
        .insert({
          booking_id: booking.id,
          booking_reference: booking.booking_reference,
          currency,
          quotation_amount: effectiveQuotation,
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

    // Update the booking quotation and status.
    const { error: updateError } = await supabaseAdmin
      .from("booking_enquiries")
      .update({
        confirmed_fare: effectiveQuotation,
        status: "Payment Requested",
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingId);

    if (updateError) {
      console.error("Booking update error:", updateError);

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
      paymentSummary: {
        totalQuotation: effectiveQuotation,
        amountPaid: amountAlreadyPaid,
        balanceAmount: Number(
          (remainingBalance - advance).toFixed(2)
        ),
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
