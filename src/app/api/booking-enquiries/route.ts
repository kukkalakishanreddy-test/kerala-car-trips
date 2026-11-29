
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

function clean(value: unknown, max = 500): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max);
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export async function POST(request: NextRequest) {
  try {
    // Reject unusually large request bodies.
    const contentLength = Number(request.headers.get("content-length") || 0);

    if (contentLength > 20_000) {
      return NextResponse.json(
        { error: "Request is too large." },
        { status: 413 }
      );
    }

    const body = await request.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid enquiry details." },
        { status: 400 }
      );
    }

    const name = clean(body.name, 120);
    const phone = clean(body.phone, 30);
    const pickup = clean(body.pickup, 200);
    const destination = clean(body.destination, 200);
    const tripType = clean(body.tripType, 120);
    const notes = clean(body.notes, 3000);

    if (
      name.length < 1 ||
      phone.length < 8 ||
      phone.length > 30 ||
      pickup.length < 1 ||
      destination.length < 1 ||
      tripType.length < 1 ||
      notes.length > 3000
    ) {
      return NextResponse.json(
        { error: "Please check your enquiry details." },
        { status: 400 }
      );
    }

    const travellers = Number(body.travellers);

    if (
      !Number.isInteger(travellers) ||
      travellers < 1 ||
      travellers > 8
    ) {
      return NextResponse.json(
        { error: "Invalid number of travellers." },
        { status: 400 }
      );
    }

    const travelDate = body.travelDate
      ? clean(body.travelDate, 10)
      : null;

    if (travelDate && !isValidDate(travelDate)) {
      return NextResponse.json(
        { error: "Invalid travel date." },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      console.error("Missing server-side Supabase configuration.");

      return NextResponse.json(
        { error: "Booking service is not configured." },
        { status: 500 }
      );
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

    const { data, error } = await supabaseAdmin
      .from("booking_enquiries")
      .insert({
        name,
        phone,
        pickup,
        destination,
        travel_date: travelDate,
        travellers,
        trip_type: tripType,
        notes,
      })
      .select("booking_reference")
      .single();

    if (error) {
      console.error("Booking database error:", error);

      return NextResponse.json(
        { error: "Unable to save your enquiry. Please try again." },
        { status: 500 }
      );
    }

    if (!data?.booking_reference) {
      console.error("Booking reference was not returned by the database.");

      return NextResponse.json(
        { error: "Your enquiry could not be verified. Please contact us." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      bookingReference: data.booking_reference,
    });
  } catch (error) {
    console.error("Booking API error:", error);

    return NextResponse.json(
      { error: "Unable to process your enquiry." },
      { status: 500 }
    );
  }
}
