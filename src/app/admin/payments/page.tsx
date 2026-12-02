
"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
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
  totalQuotation: number;
  amountPaid: number;
  balanceAmount: number;
  totalRefunded: number;
  paymentStatus: "Unpaid" | "Partially Paid" | "Paid" | "Refunded";
};

const formatRupees = (amount: number) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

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

  const selectedBookingDetails = bookings.find(
    (booking) => String(booking.id) === selectedBooking
  );


const isFullyPaid =
  (selectedBookingDetails?.totalQuotation ?? 0) > 0 &&
  (
    selectedBookingDetails?.paymentStatus === "Paid" ||
    (selectedBookingDetails?.balanceAmount ?? 0) <= 0.01
  );


  const isBookingClosed = [
    "cancelled",
    "trip completed",
  ].includes(
    String(selectedBookingDetails?.status || "").toLowerCase()
  );

  const handleBookingChange = (id: string) => {
    setSelectedBooking(id);
    setPaymentLink("");
    setMessage("");
    setError("");
    setAdvanceAmount("");
    setProcessingFee("0");

    const booking = bookings.find((item) => String(item.id) === id);

    setQuotationAmount(
      booking
        ? String(booking.totalQuotation || booking.confirmed_fare || "")
        : ""
    );
  };

  const createPaymentRequest = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    setError("");
    setMessage("");
    setPaymentLink("");

    if (!selectedBooking || !selectedBookingDetails) {
      setError("Please select a valid booking.");
      return;
    }

    if (isFullyPaid) {
      setError(
        "This booking is fully paid. No further payment request can be created."
      );
      return;
    }

    if (isBookingClosed) {
      setError(
        "Payment requests cannot be created for cancelled or completed bookings."
      );
      return;
    }

    const quotation = Number(quotationAmount);
    const advance = Number(advanceAmount);
    const fee = Number(processingFee || 0);
    const balance = selectedBookingDetails.balanceAmount;

    if (
      !Number.isFinite(quotation) ||
      !Number.isFinite(advance) ||
      !Number.isFinite(fee) ||
      quotation <= 0 ||
      advance <= 0 ||
      advance > balance + 0.001 ||
      fee < 0
    ) {
      setError(
        `Enter valid amounts. The maximum permitted advance is ${formatRupees(balance)}.`
      );
      return;
    }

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
          quotationAmount: quotation,
          advanceAmount: advance,
          processingFee: fee,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.paymentRequest) {
        throw new Error(
          result.error || "Unable to create payment request."
        );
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
      maxWidth: "1100px",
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
      gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
      gap: "12px",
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
    summaryItem: {
      background: "#f5f7f5",
      borderRadius: "9px",
      padding: "13px",
      minWidth: 0,
    },
  };

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <div style={styles.header}>
          <div>
            <h1 style={styles.title}>Payment Management</h1>
            <p style={styles.subtitle}>
              Manage booking quotations and customer payment requests.
            </p>
          </div>

          <button
            type="button"
            style={{
              ...styles.button,
              opacity: loading ? 0.6 : 1,
            }}
            onClick={loadBookings}
            disabled={loading}
          >
            <RefreshCw size={17} />
            {loading ? "Loading..." : "Refresh bookings"}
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
            <AlertCircle
              size={17}
              style={{ verticalAlign: "middle" }}
            />{" "}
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
            <CheckCircle
              size={17}
              style={{ verticalAlign: "middle" }}
            />{" "}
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
                onChange={(event) =>
                  handleBookingChange(event.target.value)
                }
                required
                style={styles.input}
              >
                <option value="">Choose a booking</option>
                {bookings.map((booking) => (
                  <option key={booking.id} value={booking.id}>
                    {booking.booking_reference} —{" "}
                    {booking.name || "Customer"} —{" "}
                    {booking.phone || "No phone"} —{" "}
                    {booking.paymentStatus}
                  </option>
                ))}
              </select>
            )}

            {selectedBookingDetails && (
              <>
                <div style={styles.notice}>
                  <strong>
                    {selectedBookingDetails.name || "Customer"}
                  </strong>
                  <br />
                  {selectedBookingDetails.pickup ||
                    "Pickup not specified"}{" "}
                  →{" "}
                  {selectedBookingDetails.destination ||
                    "Destination not specified"}
                  <br />
                  Phone: {selectedBookingDetails.phone || "Not provided"}
                  <br />
                  Booking status:{" "}
{[
  "Paid",
  "Partially Paid",
  "Unpaid",
  "Refunded",
  "Payment Requested",
].includes(selectedBookingDetails.status || "")
  ? selectedBookingDetails.paymentStatus
  : selectedBookingDetails.status || "New Enquiry"}
                  <br />
                  Payment status:{" "}
                  <strong>
                    {selectedBookingDetails.paymentStatus}
                  </strong>
                </div>

                <div style={styles.grid}>
                  {[
                    {
                      label: "Total quotation",
                      value: selectedBookingDetails.totalQuotation,
                    },
                    {
                      label: "Amount paid",
                      value: selectedBookingDetails.amountPaid,
                    },
                    {
                      label: "Outstanding balance",
                      value: selectedBookingDetails.balanceAmount,
                    },
                    {
                      label: "Total refunded",
                      value: selectedBookingDetails.totalRefunded,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={styles.summaryItem}
                    >
                      <p style={styles.muted}>{item.label}</p>
                      <strong>{formatRupees(item.value)}</strong>
                    </div>
                  ))}
                </div>

                {isFullyPaid && (
                  <div
                    style={{
                      ...styles.notice,
                      background: "#eaf7ed",
                      color: "#176b4d",
                      marginTop: "18px",
                      marginBottom: "0",
                    }}
                  >
                    This booking is fully paid. No further payment request
                    can be created.
                  </div>
                )}

                {isBookingClosed && !isFullyPaid && (
                  <div
                    style={{
                      ...styles.notice,
                      background: "#fff5e8",
                      color: "#92520b",
                      marginTop: "18px",
                      marginBottom: "0",
                    }}
                  >
                    This booking is cancelled or completed. New payment
                    requests are not permitted.
                  </div>
                )}
              </>
            )}

            {selectedBookingDetails &&
              !isFullyPaid &&
              !isBookingClosed && (
                <>
                  <div style={{ ...styles.grid, marginTop: "22px" }}>
                    <div>
                      <label style={styles.label}>
                        Total quotation (₹)
                      </label>

<input
  type="number"
  min="0.01"
  step="0.01"
  required
  value={quotationAmount}
  onChange={(event) =>
    setQuotationAmount(event.target.value)
  }
  disabled={selectedBookingDetails.amountPaid > 0}
  style={{
    ...styles.input,
    background:
      selectedBookingDetails.amountPaid > 0
        ? "#f0f2f0"
        : "#fff",
  }}
  placeholder="Example: 18000"
/>

                      {selectedBookingDetails.amountPaid > 0 && (
                        <p style={styles.muted}>
                          Quotation is locked because a payment has
                          already been received.
                        </p>
                      )}
                    </div>

                    <div>
                      <label style={styles.label}>
                        Advance payment (₹)
                      </label>

<input
  type="number"
  min="0.01"
  max={selectedBookingDetails.balanceAmount}
  step="0.01"
  required
  value={advanceAmount}
  onChange={(event) => {
    const value = event.target.value;
    const maximum = selectedBookingDetails.balanceAmount;

    if (value === "") {
      setAdvanceAmount("");
    } else {
      setAdvanceAmount(
        String(Math.min(Number(value), maximum))
      );
    }
  }}
  style={styles.input}
  placeholder="Example: 5000"
/>

                      <p style={styles.muted}>
                        Maximum advance:{" "}
                        {formatRupees(
                          selectedBookingDetails.balanceAmount
                        )}
                      </p>
                    </div>

                    <div>
                      <label style={styles.label}>
                        Processing fee (₹)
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
                        style={styles.input}
                        placeholder="0"
                      />
                    </div>
                  </div>

                  <div style={styles.notice}>
                    <strong>
                      Amount customer will be asked to pay:
                    </strong>{" "}
                    {formatRupees(
                      (Number(advanceAmount) || 0) +
                        (Number(processingFee) || 0)
                    )}
                    <p style={styles.muted}>
                      The advance is applied towards the outstanding
                      booking balance. The processing fee is shown
                      separately.
                    </p>
                  </div>

                  <button
                    type="submit"
                    style={{
                      ...styles.button,
                      opacity: creating ? 0.6 : 1,
                    }}
                    disabled={creating || loading}
                  >
                    {creating ? (
                      <Loader2 size={18} />
                    ) : (
                      <CreditCard size={18} />
                    )}
                    {creating
                      ? "Creating..."
                      : "Create payment request"}
                  </button>
                </>
              )}
          </form>
        </section>

        {paymentLink && (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>
              Payment request created
            </h2>
            <p style={styles.muted}>
              The payment request has been saved. Share this link with
              the customer to complete payment.
            </p>

            <div style={styles.paymentLink}>{paymentLink}</div>

            <button
              type="button"
              style={styles.button}
              onClick={copyPaymentLink}
            >
              {copied ? (
                <CheckCircle size={17} />
              ) : (
                <Copy size={17} />
              )}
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
            <p style={styles.muted}>
              No booking enquiries found.
            </p>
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
                    {[
                      "Reference",
                      "Customer",
                      "Phone",
                      "Payment status",
                      "Quotation",
                      "Paid",
                      "Balance",
                    ].map((heading) => (
                      <th
                        key={heading}
                        style={{
                          padding: "12px 9px",
                          borderBottom: "1px solid #e5ebe6",
                        }}
                      >
                        {heading}
                      </th>
                    ))}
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
                        {booking.paymentStatus}
                      </td>
                      <td style={{ padding: "12px 9px" }}>
                        {formatRupees(booking.totalQuotation)}
                      </td>
                      <td
                        style={{
                          padding: "12px 9px",
                          color: "#176b4d",
                        }}
                      >
                        {formatRupees(booking.amountPaid)}
                      </td>
                      <td
                        style={{
                          padding: "12px 9px",
                          color: "#92520b",
                        }}
                      >
                        {formatRupees(booking.balanceAmount)}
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
