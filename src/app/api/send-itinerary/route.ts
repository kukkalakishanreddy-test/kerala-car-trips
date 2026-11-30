
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export const runtime = "nodejs";

function clean(value: unknown, max = 500): string {
  return String(value ?? "Not provided")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max) || "Not provided";
}

// Use the client IP supplied by the hosting proxy.
function getClientIp(request: NextRequest): string | null {
  const candidate =
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for");

  if (!candidate) return null;

  const ip = candidate.trim();

  return isIP(ip) ? ip : null;
}

export async function POST(request: NextRequest) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName =
    process.env.WHATSAPP_ITINERARY_TEMPLATE || "kerala_tours_quotation";
  const language = process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en";
  const graphVersion = process.env.WHATSAPP_GRAPH_API_VERSION || "v26.0";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!token || !phoneNumberId || !supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: "WhatsApp service is not configured on the server." },
      { status: 503 }
    );
  }

  const contentLength = Number(
    request.headers.get("content-length") || 0
  );

  if (contentLength > 20_000) {
    return NextResponse.json(
      { error: "Request is too large." },
      { status: 413 }
    );
  }

  const body = await request.json().catch(() => null);

  if (
    !body ||
    typeof body.phone !== "string" ||
    typeof body.name !== "string" ||
    typeof body.pickup !== "string" ||
    typeof body.destination !== "string" ||
    typeof body.travelDate !== "string" ||
    typeof body.itinerary !== "string" ||
    typeof body.total !== "string" ||
    typeof body.tripType !== "string" ||
    body.whatsappConsent !== true
  ) {
    return NextResponse.json(
      {
        error:
          "Some quotation details are missing or WhatsApp consent was not provided. Please check the form.",
      },
      { status: 400 }
    );
  }

  const to = body.phone.replace(/\D/g, "");

  // WhatsApp Cloud API expects an international number
  // containing country code, without the leading plus sign.
  if (!/^[1-9]\d{7,14}$/.test(to)) {
    return NextResponse.json(
      { error: "Enter a valid WhatsApp number with country code." },
      { status: 400 }
    );
  }

  const tripType = body.tripType.trim().toLowerCase();

  if (
    tripType !== "kerala grand scenic circuit" &&
    tripType !== "kochi local sightseeing"
  ) {
    return NextResponse.json(
      { error: "Invalid trip type." },
      { status: 400 }
    );
  }

  const clientIp = getClientIp(request);

  if (!clientIp) {
    console.error("WhatsApp rate limit: client IP unavailable.");

    return NextResponse.json(
      { error: "Unable to verify your request. Please try again." },
      { status: 503 }
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // A keyed hash prevents storing the original IP address.
  const ipHash = createHmac("sha256", serviceKey)
    .update(clientIp)
    .digest("hex");

  try {
    // Allow 3 quotation requests per IP in a rolling 10-minute window.
    const { data: allowed, error: rateLimitError } =
      await supabaseAdmin.rpc("check_whatsapp_rate_limit", {
        p_ip_hash: ipHash,
        p_limit: 3,
        p_window_seconds: 600,
      });

    if (rateLimitError) {
      console.error("WhatsApp rate-limit check failed:", rateLimitError);

      return NextResponse.json(
        { error: "WhatsApp service is temporarily unavailable." },
        { status: 503 }
      );
    }

    if (allowed !== true) {
      return NextResponse.json(
        {
          error:
            "You have requested too many quotations. Please wait 10 minutes and try again.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": "600",
          },
        }
      );
    }

    /*
     * Meta template placeholders:
     * {{1}} Customer name
     * {{2}} Pickup location
     * {{3}} Destination
     * {{4}} Travel dates
     * {{5}} Short quotation summary
     * {{6}} Total quotation
     */

    const shortQuotation =
      tripType === "kochi local sightseeing"
        ? [
            "Kochi local sightseeing",
            "₹2,000/day",
            "130 km/day FREE",
            "Extra distance: ₹17/km",
          ].join(" | ")
        : [
            "4-day Kerala Grand Scenic Circuit",
            "₹3,500/day",
            "130 km/day FREE",
            "Extra distance: ₹17/km",
          ].join(" | ");

    const parameters = [
      clean(body.name, 80),
      clean(body.pickup, 80),
      clean(body.destination, 100),
      clean(body.travelDate, 80),
      clean(shortQuotation, 250),
      clean(body.total, 50),
    ];

    const response = await fetch(
      `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: language },
            components: [
              {
                type: "body",
                parameters: parameters.map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ],
          },
        }),
        cache: "no-store",
      }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const metaMessage =
        result?.error?.message || "WhatsApp could not send the quotation.";

      const metaCode = result?.error?.code;

      return NextResponse.json(
        {
          error: `${metaMessage} (Meta error ${
            metaCode ?? "unknown"
          }). Please check the template name, language, approval and API credentials.`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message:
        "WhatsApp accepted your quotation for delivery. Please check the customer's WhatsApp account.",
      messageId: result?.messages?.[0]?.id || null,
    });
  } catch (error) {
    console.error("WhatsApp quotation error:", error);

    return NextResponse.json(
      { error: "Could not connect to WhatsApp. Please try again." },
      { status: 502 }
    );
  }
}
