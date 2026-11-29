
"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  RefreshCw,
  CreditCard,
  Copy,
  CheckCircle,
  AlertCircle,
  Loader2,
} from "lucide-react";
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

export default function AdminPaymentsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState("");
  const [quotationAmount, setQuotationAmount] = useState("");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [processingFee, setProcessingFee] = useState("0");
  const [paymentLink, setPaymentLink] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const getAccessToken = async () => {
    if (!supabase) {
      throw new Error("Supabase is not configured.");
    }

    const { data, error } = await supabase.auth.getSession();

    if (error || !data.session?.access_token) {
      throw new Error("Your admin session has expired. Please log in again.");
    }

    return data.session.access_token;
  };

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const token = await getAccessToken();

      const response = await fetch("/api/admin/payments/requests", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      const result = await response.json();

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

  const handleBookingChange = (id: string) => {
    setSelectedBooking(id);
    setPaymentLink("");
    setMessage("");

    const booking = bookings.find((item) => String(item.id) === id);

    setQuotationAmount(
      booking?.confirmed_fare ? String(booking.confirmed_fare) : ""
    );
    setAdvanceAmount("");
  };

  const createPaymentRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setError("");
    setMessage("");
    setPaymentLink("");
    setCreating(true);

    try {
      const token = await getAccessToken();

      const response = await fetch("/api/admin/payments/requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId: Number(selectedBooking),
          quotationAmount: Number(quotationAmount),
          advanceAmount: Number(advanceAmount),
          processingFee: Number(processingFee || 0),
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to create payment request.");
      }

      const link = `${window.location.origin}/payment/${result.paymentRequest.paymentToken}`;

      setPaymentLink(link);
      setMessage(
        `Payment request created for ${result.paymentRequest.bookingReference}.`
      );

      await loadBookings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setCreating(false);
    }
  };

  const copyPaymentLink = async () => {
    if (!paymentLink) return;

    try {
      await navigator.clipboard.writeText(paymentLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Unable to copy the link. Please copy it manually.");
    }
  };

  const styles: Record<string, React.CSSProperties> = {
    page: {
      minHeight: "100vh",
      background: "#f5f7f5",
      padding: "32px 18px",
      color: "#18352b",
    },
    container: {
      maxWidth: "1000px",
      margin: "0 auto",
    },
    header: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      flexWrap: "wrap",
      gap: "15px",
      marginBottom: "28px",
    },
    back: {
      display: "inline-flex",
      alignItems: "center",
      gap: "8px",
      color: "#176b4d",
      textDecoration: "none",
      fontWeight: 600,
      marginBottom: "18px",
    },
    title: {
      fontSize: "28px",
      fontWeight: 750,
      margin: "0 0 6px",
    },
    subtitle: {
      color: "#68776f",
      margin: 0,
    },
    button: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "8px",
      padding: "11px 17px",
      border: "none",
      borderRadius: "9px",
      background: "#176b4d",
      color: "#fff",
      fontWeight: 650,
      cursor: "pointer",
    },
    card: {
      background: "#fff",
      padding: "26px",
      borderRadius: "15px",
      border: "1px solid #e3eae4",
      marginBottom: "22px",
      boxShadow: "0 4px 18px rgba(20,50,35,0.04)",
    },
    sectionTitle: {
      fontSize: "19px",
      fontWeight: 700,
      margin: "0 0 20px",
    },
    label: {
      display: "block",
      fontSize: "14px",
      fontWeight: 650,
      marginBottom: "8px",
    },
    input: {
      width: "100%",
      padding: "12px 13px",
      border: "1px solid #d7e0d9",
      borderRadius: "8px",
      background: "#fff",
      color: "#18352b",
      fontSize: "15px",
      marginBottom: "18px",
      boxSizing: "border-box",
    },
    grid: {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
      gap: "0 18px",
    },
    notice: {
      padding: "13px 15px",
      borderRadius: "9px",
      marginBottom: "18px",
      fontSize: "14px",
    },
    paymentLink: {
      overflowWrap: "anywhere",
      padding: "12px",
      borderRadius: "8px",
      background: "#f2f6f2",
      border: "1px solid #dce8dd",
      marginBottom: "14px",
      fontSize: "14px",
    },
    muted: {
      color: "#738078",
      fontSize: "14px",
    },
  };

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <Link href="/admin" style={styles.back}>
          <ArrowLeft size={18} />
          Back to dashboard
        </Link>

        <div style={styles.header}>
          <div>
            <h1 style={styles.title}>Payment Management</h1>
            <p style={styles.subtitle}>
              Manage booking quotations and customer payment requests.
            </p>
          </div>

          <button
            type="button"
            style={styles.button}
            onClick={loadBookings}
            disabled={loading}
          >
            <RefreshCw size={17} />
            Refresh bookings
          </button>
        </div>

        {error && (
          <div
            style={{
              ...styles.notice,
              background: "#fff0ef",
              color: "#a52c26",
            }}
          >
            <AlertCircle size={17} style={{ verticalAlign: "middle" }} />{" "}
            {error}
          </div>
        )}

        {message && (
          <div
            style={{
              ...styles.notice,
              background: "#eaf7ed",
              color: "#176b4d",
            }}
          >
            <CheckCircle size={17} style={{ verticalAlign: "middle" }} />{" "}
            {message}
          </div>
        )}

        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Create a payment request</h2>

          <form onSubmit={createPaymentRequest}>
            <label style={styles.label}>Select customer booking</label>

            {loading ? (
              <p style={styles.muted}>Loading bookings...</p>
            ) : (
              <select
                value={selectedBooking}
                onChange={(event) => handleBookingChange(event.target.value)}
                required
                style={styles.input}
              >
                <option value="">Choose a booking</option>
                {bookings.map((booking) => (
                  <option key={booking.id} value={booking.id}>
                    {booking.booking_reference} — {booking.name || "Customer"} —{" "}
                    {booking.phone || "No phone"}
                  </option>
                ))}
              </select>
            )}

            {selectedBooking && (
              <div style={styles.notice}>
                {(() => {
                  const booking = bookings.find(
                    (item) => String(item.id) === selectedBooking
                  );

                  return booking ? (
                    <>
                      <strong>{booking.name || "Customer"}</strong>
                      <br />
                      {booking.pickup || "Pickup not specified"} →{" "}
                      {booking.destination || "Destination not specified"}
                      <br />
                      Phone: {booking.phone || "Not provided"}
                      <br />
                      Status: {booking.status || "New Enquiry"}
                    </>
                  ) : null;
                })()}
              </div>
            )}

            <div style={styles.grid}>
              <div>
                <label style={styles.label}>Total quotation (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={quotationAmount}
                  onChange={(event) => setQuotationAmount(event.target.value)}
                  style={styles.input}
                  placeholder="Example: 18000"
                />
              </div>

              <div>
                <label style={styles.label}>Advance payment (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={advanceAmount}
                  onChange={(event) => setAdvanceAmount(event.target.value)}
                  style={styles.input}
                  placeholder="Example: 5000"
                />
              </div>

              <div>
                <label style={styles.label}>Processing fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={processingFee}
                  onChange={(event) => setProcessingFee(event.target.value)}
                  style={styles.input}
                  placeholder="0"
                />
              </div>
            </div>

            <div style={styles.notice}>
              <strong>Amount customer will be asked to pay:</strong>{" "}
              ₹
              {(
                (Number(advanceAmount) || 0) +
                (Number(processingFee) || 0)
              ).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              <p style={styles.muted}>
                This is an initial payment-request record. Razorpay checkout
                and payment processing will be connected in the next step.
              </p>
            </div>

            <button
              type="submit"
              style={{
                ...styles.button,
                opacity: creating || !selectedBooking ? 0.6 : 1,
              }}
              disabled={creating || !selectedBooking}
            >
              {creating ? (
                <Loader2 size={18} />
              ) : (
                <CreditCard size={18} />
              )}
              {creating ? "Creating..." : "Create payment request"}
            </button>
          </form>
        </section>

        {paymentLink && (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>Payment request created</h2>
            <p style={styles.muted}>
              The payment request has been saved. The customer payment page
              still needs to be implemented before this link can accept
              payments.
            </p>

            <div style={styles.paymentLink}>{paymentLink}</div>

            <button
              type="button"
              style={styles.button}
              onClick={copyPaymentLink}
            >
              {copied ? <CheckCircle size={17} /> : <Copy size={17} />}
              {copied ? "Copied" : "Copy link"}
            </button>
          </section>
        )}

        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>
            Booking enquiries ({bookings.length})
          </h2>

          {loading ? (
            <p style={styles.muted}>Loading bookings...</p>
          ) : bookings.length === 0 ? (
            <p style={styles.muted}>No booking enquiries found.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: "14px",
                  textAlign: "left",
                }}
              >
                <thead>
                  <tr>
                    {["Reference", "Customer", "Phone", "Status", "Fare"].map(
                      (heading) => (
                        <th
                          key={heading}
                          style={{
                            padding: "12px 9px",
                            borderBottom: "1px solid #e5ebe6",
                          }}
                        >
                          {heading}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((booking) => (
                    <tr key={booking.id}>
                      <td style={{ padding: "12px 9px" }}>
                        {booking.booking_reference}
                      </td>
                      <td style={{ padding: "12px 9px" }}>
                        {booking.name || "—"}
                      </td>
                      <td style={{ padding: "12px 9px" }}>
                        {booking.phone || "—"}
                      </td>
                      <td style={{ padding: "12px 9px" }}>
                        {booking.status || "—"}
                      </td>
                      <td style={{ padding: "12px 9px" }}>
                        {booking.confirmed_fare
                          ? `₹${Number(booking.confirmed_fare).toLocaleString("en-IN")}`
                          : "Not quoted"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
