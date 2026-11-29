
"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Booking = {
  id: number;
  booking_reference: string;
  name: string | null;
  phone: string | null;
  pickup: string | null;
  destination: string | null;
  travel_date: string | null;
  travellers: number | null;
  trip_type: string | null;
  confirmed_fare: number | null;
  status: string | null;
  created_at: string;
};

type PaymentRequest = {
  id: string;
  bookingReference: string;
  paymentToken: string;
  amountDue: number;
};

export default function AdminPaymentsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [quotation, setQuotation] = useState("");
  const [advance, setAdvance] = useState("");
  const [processingFee, setProcessingFee] = useState("0");
  const [paymentRequest, setPaymentRequest] =
    useState<PaymentRequest | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      if (!supabase) {
        throw new Error("Supabase configuration is missing.");
      }

      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session) {
        throw new Error("Please log in to your admin account first.");
      }

      const response = await fetch("/api/admin/payments/requests", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        cache: "no-store",
      });

      const responseText = await response.text();
      let result: { bookings?: Booking[]; error?: string };

      try {
        result = JSON.parse(responseText);
      } catch {
        throw new Error(
          `Server returned an unexpected response (HTTP ${response.status}).`
        );
      }

      if (!response.ok) {
        throw new Error(result.error || "Unable to load bookings.");
      }

      setBookings(result.bookings || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load bookings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const createPaymentRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setPaymentRequest(null);

    if (!selectedBooking) {
      setError("Please select a booking.");
      return;
    }

    const quotationAmount = Number(quotation);
    const advanceAmount = Number(advance);
    const feeAmount = Number(processingFee);

    if (
      !Number.isFinite(quotationAmount) ||
      !Number.isFinite(advanceAmount) ||
      !Number.isFinite(feeAmount) ||
      quotationAmount <= 0 ||
      advanceAmount <= 0 ||
      advanceAmount > quotationAmount ||
      feeAmount < 0
    ) {
      setError("Please enter valid quotation, advance and fee amounts.");
      return;
    }

    setCreating(true);

    try {
      if (!supabase) {
        throw new Error("Supabase configuration is missing.");
      }

      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session) {
        throw new Error("Your admin session has expired. Please log in again.");
      }

      const response = await fetch("/api/admin/payments/requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({
          bookingId: selectedBooking.id,
          quotationAmount,
          advanceAmount,
          processingFee: feeAmount,
        }),
      });

      const responseText = await response.text();
      let result: {
        error?: string;
        paymentRequest?: PaymentRequest;
      };

      try {
        result = JSON.parse(responseText);
      } catch {
        throw new Error(
          `Server returned an unexpected response (HTTP ${response.status}).`
        );
      }

      if (!response.ok || !result.paymentRequest) {
        throw new Error(result.error || "Unable to create payment request.");
      }

      setPaymentRequest(result.paymentRequest);
      setMessage("Payment request created successfully.");
      await loadBookings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create payment request."
      );
    } finally {
      setCreating(false);
    }
  };

  const paymentLink = paymentRequest
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/payment/${paymentRequest.paymentToken}`
    : "";

  const copyPaymentLink = async () => {
    try {
      await navigator.clipboard.writeText(paymentLink);
      setMessage("Payment link copied. You can now send it to the customer.");
    } catch {
      setError("Unable to copy the link. Please copy it manually.");
    }
  };

  const filteredBookings = bookings.filter((booking) => {
    const term = search.toLowerCase();

    return (
      (booking.name || "").toLowerCase().includes(term) ||
      (booking.phone || "").toLowerCase().includes(term) ||
      (booking.booking_reference || "").toLowerCase().includes(term)
    );
  });

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Payment Management</h1>
            <p className="mt-1 text-sm text-gray-500">
              Create advance payment requests for customer bookings.
            </p>
          </div>

          <button
            onClick={loadBookings}
            disabled={loading}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium hover:bg-gray-100 disabled:opacity-50"
          >
            {loading ? "Loading..." : "Refresh bookings"}
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {message && (
          <div className="mb-5 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
            {message}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">
              Booking enquiries
            </h2>

            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search customer, phone or booking reference"
              className="mb-4 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-green-600"
            />

            {loading ? (
              <p className="py-8 text-center text-sm text-gray-500">
                Loading bookings...
              </p>
            ) : filteredBookings.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">
                No booking enquiries found.
              </p>
            ) : (
              <div className="max-h-[600px] space-y-3 overflow-y-auto">
                {filteredBookings.map((booking) => (
                  <button
                    key={booking.id}
                    type="button"
                    onClick={() => {
                      setSelectedBooking(booking);
                      setQuotation(
                        booking.confirmed_fare
                          ? String(booking.confirmed_fare)
                          : ""
                      );
                      setAdvance("");
                      setProcessingFee("0");
                      setPaymentRequest(null);
                      setError("");
                      setMessage("");
                    }}
                    className={`w-full rounded-lg border p-4 text-left transition ${
                      selectedBooking?.id === booking.id
                        ? "border-green-600 bg-green-50"
                        : "border-gray-200 hover:border-gray-400"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {booking.name || "Customer"}
                      </span>
                      <span className="rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-600">
                        {booking.status || "New Enquiry"}
                      </span>
                    </div>

                    <p className="mt-1 text-xs text-gray-500">
                      {booking.booking_reference}
                    </p>
                    <p className="mt-2 text-sm">
                      {booking.phone || "No phone number"}
                    </p>
                    <p className="mt-1 text-sm text-gray-600">
                      {booking.pickup || "Pickup not specified"} →{" "}
                      {booking.destination || "Destination not specified"}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">
              Create payment request
            </h2>

            {!selectedBooking ? (
              <p className="rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-500">
                Select a booking from the list to prepare its payment request.
              </p>
            ) : (
              <>
                <div className="mb-5 rounded-lg bg-gray-50 p-4">
                  <p className="font-semibold">
                    {selectedBooking.name || "Customer"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {selectedBooking.booking_reference}
                  </p>
                  <p className="mt-2 text-sm">
                    {selectedBooking.phone || "No phone number"}
                  </p>
                  <p className="mt-1 text-sm text-gray-600">
                    {selectedBooking.destination}
                  </p>
                </div>

                <form onSubmit={createPaymentRequest} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-sm font-medium">
                      Total quotation amount (₹)
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={quotation}
                      onChange={(event) => setQuotation(event.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-green-600"
                      placeholder="Example: 15000"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium">
                      Advance payment amount (₹)
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={advance}
                      onChange={(event) => setAdvance(event.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-green-600"
                      placeholder="Example: 5000"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium">
                      Payment processing fee (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={processingFee}
                      onChange={(event) =>
                        setProcessingFee(event.target.value)
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-green-600"
                    />
                    <p className="mt-1 text-xs text-gray-500">
                      Enter the applicable fee after checking your payment
                      provider's charges and applicable rules.
                    </p>
                  </div>

                  <div className="rounded-lg bg-gray-50 p-4 text-sm">
                    <div className="flex justify-between py-1">
                      <span>Advance</span>
                      <span>₹{Number(advance || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span>Processing fee</span>
                      <span>₹{Number(processingFee || 0).toFixed(2)}</span>
                    </div>
                    <div className="mt-2 flex justify-between border-t border-gray-200 pt-3 font-bold">
                      <span>Customer pays</span>
                      <span>
                        ₹
                        {(
                          Number(advance || 0) +
                          Number(processingFee || 0)
                        ).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {creating ? "Creating request..." : "Create payment request"}
                  </button>
                </form>
              </>
            )}
          </section>
        </div>

        {paymentRequest && (
          <section className="mt-6 rounded-xl border border-green-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-green-800">
              Payment request created
            </h2>

            <p className="mt-2 text-sm text-gray-600">
              Booking reference: {paymentRequest.bookingReference}
            </p>

            <p className="mt-1 text-sm text-gray-600">
              Amount requested: ₹{Number(paymentRequest.amountDue).toFixed(2)}
            </p>

            <label className="mb-2 mt-4 block text-sm font-medium">
              Payment link
            </label>
            <input
              readOnly
              value={paymentLink}
              className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm"
            />

            <button
              type="button"
              onClick={copyPaymentLink}
              className="mt-3 rounded-lg bg-green-700 px-5 py-2 font-medium text-white hover:bg-green-800"
            >
              Copy payment link
            </button>

            <p className="mt-3 text-xs text-amber-700">
              This creates the payment request and link record. The customer
              payment page and Razorpay checkout still need to be implemented
              before this link can collect payments.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
