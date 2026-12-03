
"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  RefreshCw,
  CreditCard,
  Copy,
  CheckCircle,
  AlertCircle,
  Loader2,
  ExternalLink,
  PlusCircle,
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
  pendingAmount: number;
  availableToRequest: number;
  totalRefunded: number;
  paymentStatus: "Unpaid" | "Partially Paid" | "Paid" | "Refunded";
};

type PaymentRequest = {
  id: number | string;
  booking_id: number;
  booking_reference: string;
  request_type: string | null;
  description: string | null;
  quotation_amount: number;
  advance_amount: number;
  processing_fee: number;
  amount_due: number;
  status: string;
  payment_token: string | null;
};

type RequestMode = "booking" | "additional_charge";

const formatRupees = (amount: number) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value: string | null) => {
  if (!value) return "Not specified";

  const dateValue = value.slice(0, 10);
  const date = new Date(`${dateValue}T00:00:00`);

  if (Number.isNaN(date.getTime())) return "Not specified";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getPaymentPath = (token: string) => `/payment/${token}`;

export default function AdminPaymentsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);

  const [selectedBooking, setSelectedBooking] = useState("");
  const [requestMode, setRequestMode] = useState<RequestMode>("booking");

  const [quotationAmount, setQuotationAmount] = useState("");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [processingFee, setProcessingFee] = useState("0");

  const [chargeDescription, setChargeDescription] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");

  const [paymentLink, setPaymentLink] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedRequestId, setCopiedRequestId] = useState<string | null>(null);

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
        throw new Error(result.error || "Unable to load payment information.");
      }

      setBookings(result.bookings || []);
      setPaymentRequests(result.paymentRequests || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load payment information."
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

  const isBookingClosed = [
    "cancelled",
    "trip completed",
  ].includes(String(selectedBookingDetails?.status || "").toLowerCase());

  const isFullyPaid =
    (selectedBookingDetails?.totalQuotation ?? 0) > 0 &&
    selectedBookingDetails?.paymentStatus === "Paid";

  // The original quotation must remain separate from additional charges.
  const originalQuotation = selectedBookingDetails
    ? Number(
        selectedBookingDetails.confirmed_fare ||
          paymentRequests.find(
            (request) =>
              Number(request.booking_id) === selectedBookingDetails.id &&
              request.request_type !== "additional_charge"
          )?.quotation_amount ||
          selectedBookingDetails.totalQuotation ||
          0
      )
    : 0;

  const maxAdvanceAmount = selectedBookingDetails
    ? Math.max(0, selectedBookingDetails.availableToRequest)
    : 0;

  const handleBookingChange = (id: string) => {
    setSelectedBooking(id);
    setPaymentLink("");
    setMessage("");
    setError("");
    setAdvanceAmount("");
    setProcessingFee("0");
    setChargeDescription("");
    setChargeAmount("");

    const booking = bookings.find((item) => String(item.id) === id);

    setQuotationAmount(
      booking
        ? String(
            booking.confirmed_fare ||
              paymentRequests.find(
                (request) =>
                  Number(request.booking_id) === booking.id &&
                  request.request_type !== "additional_charge"
              )?.quotation_amount ||
              booking.totalQuotation ||
              ""
          )
        : ""
    );
  };

  const handleModeChange = (mode: RequestMode) => {
    setRequestMode(mode);
    setPaymentLink("");
    setMessage("");
    setError("");
    setProcessingFee("0");
    setAdvanceAmount("");
    setChargeAmount("");
    setChargeDescription("");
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

    if (isBookingClosed) {
      setError(
        "Payment requests cannot be created for cancelled or completed bookings."
      );
      return;
    }

    let requestBody: Record<string, unknown>;

    if (requestMode === "additional_charge") {
      const description = chargeDescription.trim();
      const amount = Number(chargeAmount);
      const fee = Number(processingFee || 0);

      if (
        !description ||
        description.length > 250 ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isFinite(fee) ||
        fee < 0
      ) {
        setError(
          "Enter a valid charge description, amount and processing fee."
        );
        return;
      }

      requestBody = {
        bookingId: Number(selectedBooking),
        requestType: "additional_charge",
        description,
        chargeAmount: amount,
        processingFee: fee,
      };
    } else {
      if (isFullyPaid) {
        setError(
          "This booking is fully paid. Use Additional charge to request extra payments."
        );
        return;
      }

      const quotation = Number(quotationAmount);
      const advance = Number(advanceAmount);
      const fee = Number(processingFee || 0);

      if (
        !Number.isFinite(quotation) ||
        !Number.isFinite(advance) ||
        !Number.isFinite(fee) ||
        quotation <= 0 ||
        advance <= 0 ||
        advance > maxAdvanceAmount + 0.001 ||
        fee < 0
      ) {
        setError(
          `Enter valid amounts. The maximum available payment request is ${formatRupees(maxAdvanceAmount)}.`
        );
        return;
      }

      requestBody = {
        bookingId: Number(selectedBooking),
        requestType: "booking",
        quotationAmount: quotation,
        advanceAmount: advance,
        processingFee: fee,
      };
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
        body: JSON.stringify(requestBody),
      });

      const result = await response.json();

      if (!response.ok || !result.paymentRequest?.paymentToken) {
        throw new Error(
          result.error || "Unable to create payment request."
        );
      }

      const newPaymentLink =
        `${window.location.origin}/payment/${result.paymentRequest.paymentToken}`;

      setPaymentLink(newPaymentLink);

      if (requestMode === "additional_charge") {
        setMessage(
          `Additional charge "${chargeDescription.trim()}" created for ${result.paymentRequest.bookingReference}.`
        );
      } else {
        setMessage(
          `Payment request created for ${result.paymentRequest.bookingReference}.`
        );
      }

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
      setError("");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Unable to copy the link. Please copy it manually.");
    }
  };

  const copySavedPaymentLink = async (
    requestId: number | string,
    paymentToken: string | null,
    bookingReference: string
  ) => {
    if (!paymentToken) {
      setError("This payment request does not have a payment token.");
      return;
    }

    const link =
      `${window.location.origin}${getPaymentPath(paymentToken)}`;

    try {
      await navigator.clipboard.writeText(link);
      setCopiedRequestId(String(requestId));
      setMessage(`Payment link copied for ${bookingReference}.`);
      setError("");

      window.setTimeout(() => setCopiedRequestId(null), 2000);
    } catch {
      setError("Unable to copy the payment link. Please try again.");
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
      maxWidth: "1200px",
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
      textDecoration: "none",
    },
    secondaryButton: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "7px",
      padding: "8px 11px",
      border: "1px solid #d7e0d9",
      borderRadius: "8px",
      background: "#fff",
      color: "#176b4d",
      fontWeight: 650,
      cursor: "pointer",
      textDecoration: "none",
      fontSize: "13px",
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
    tableCell: {
      padding: "12px 9px",
      borderBottom: "1px solid #edf0ed",
      verticalAlign: "top",
    },
    tab: {
      padding: "11px 16px",
      borderRadius: "8px",
      border: "1px solid #d7e0d9",
      fontWeight: 650,
      cursor: "pointer",
      fontSize: "14px",
    },
  };

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <div style={styles.header}>
          <div>
            <h1 style={styles.title}>Payment Management</h1>
            <p style={styles.subtitle}>
              Manage booking quotations, additional charges and customer payment links.
            </p>
          </div>

          <button
            type="button"
            style={{ ...styles.button, opacity: loading ? 0.6 : 1 }}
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
                    {booking.phone || "No phone"} —{" "}
                    {booking.destination || "Destination not specified"} —{" "}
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
                  Booking reference: {selectedBookingDetails.booking_reference}
                  <br />
                  Pickup: {selectedBookingDetails.pickup || "Not specified"}
                  <br />
                  Destination: {selectedBookingDetails.destination || "Not specified"}
                  <br />
                  Travel date: {formatDate(selectedBookingDetails.travel_date)}
                  <br />
                  Travellers: {selectedBookingDetails.travellers ?? "Not specified"}
                  <br />
                  Trip type: {selectedBookingDetails.trip_type || "Not specified"}
                  <br />
                  Phone: {selectedBookingDetails.phone || "Not provided"}
                  <br />
                  Booking status: {selectedBookingDetails.status || "New Enquiry"}
                  <br />
                  Payment status:{" "}
                  <strong>{selectedBookingDetails.paymentStatus}</strong>
                </div>

                <div style={styles.grid}>
                  {[
                    {
                      label: "Total quotation (including charges)",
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
                      label: "Available for normal payment request",
                      value: selectedBookingDetails.availableToRequest,
                    },
                    {
                      label: "Total refunded",
                      value: selectedBookingDetails.totalRefunded,
                    },
                  ].map((item) => (
                    <div key={item.label} style={styles.summaryItem}>
                      <p style={styles.muted}>{item.label}</p>
                      <strong>{formatRupees(item.value)}</strong>
                    </div>
                  ))}
                </div>

                {isBookingClosed && (
                  <div
                    style={{
                      ...styles.notice,
                      background: "#fff5e8",
                      color: "#92520b",
                      marginTop: "18px",
                      marginBottom: 0,
                    }}
                  >
                    This booking is cancelled or completed. New payment requests are not permitted.
                  </div>
                )}
              </>
            )}

            {selectedBookingDetails && !isBookingClosed && (
              <>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "10px",
                    marginTop: "22px",
                    marginBottom: "22px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleModeChange("booking")}
                    style={{
                      ...styles.tab,
                      background:
                        requestMode === "booking" ? "#176b4d" : "#fff",
                      color: requestMode === "booking" ? "#fff" : "#176b4d",
                      borderColor:
                        requestMode === "booking" ? "#176b4d" : "#d7e0d9",
                    }}
                  >
                    <CreditCard
                      size={16}
                      style={{ verticalAlign: "middle", marginRight: 6 }}
                    />
                    Normal booking payment
                  </button>

                  <button
                    type="button"
                    onClick={() => handleModeChange("additional_charge")}
                    style={{
                      ...styles.tab,
                      background:
                        requestMode === "additional_charge" ? "#176b4d" : "#fff",
                      color:
                        requestMode === "additional_charge" ? "#fff" : "#176b4d",
                      borderColor:
                        requestMode === "additional_charge"
                          ? "#176b4d"
                          : "#d7e0d9",
                    }}
                  >
                    <PlusCircle
                      size={16}
                      style={{ verticalAlign: "middle", marginRight: 6 }}
                    />
                    Additional charge
                  </button>
                </div>

                {requestMode === "booking" && (
                  <>
                    {isFullyPaid ? (
                      <div
                        style={{
                          ...styles.notice,
                          background: "#eaf7ed",
                          color: "#176b4d",
                        }}
                      >
                        The original booking is fully paid. You can still create an additional charge using the tab above.
                      </div>
                    ) : (
                      <>
                        <div style={styles.grid}>
                          <div>
                            <label style={styles.label}>
                              Original booking quotation (₹)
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
                                Original quotation is locked because a payment has already been received.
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
                              max={maxAdvanceAmount}
                              step="0.01"
                              required
                              value={advanceAmount}
                              onChange={(event) => {
                                const value = event.target.value;
                                if (value === "") {
                                  setAdvanceAmount("");
                                } else {
                                  setAdvanceAmount(
                                    String(
                                      Math.min(Number(value), maxAdvanceAmount)
                                    )
                                  );
                                }
                              }}
                              style={styles.input}
                              placeholder="Example: 5000"
                            />
                            <p style={styles.muted}>
                              Maximum available: {formatRupees(maxAdvanceAmount)}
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
                          <strong>Amount customer will be asked to pay:</strong>{" "}
                          {formatRupees(
                            (Number(advanceAmount) || 0) +
                              (Number(processingFee) || 0)
                          )}
                          <p style={styles.muted}>
                            The advance is applied towards the original booking balance.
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
                          {creating ? "Creating..." : "Create booking payment request"}
                        </button>
                      </>
                    )}
                  </>
                )}

                {requestMode === "additional_charge" && (
                  <>
                    <div
                      style={{
                        ...styles.notice,
                        background: "#eef6f1",
                        color: "#285b43",
                      }}
                    >
                      This creates a separate payment link against the same booking reference. You can create multiple additional charges. The original booking quotation will not be changed.
                    </div>

                    <label style={styles.label}>
                      Charge description
                    </label>
                    <input
                      type="text"
                      maxLength={250}
                      required
                      value={chargeDescription}
                      onChange={(event) =>
                        setChargeDescription(event.target.value)
                      }
                      style={styles.input}
                      placeholder="Example: Extra sightseeing, extra day, parking, waiting charges"
                    />

                    <div style={styles.grid}>
                      <div>
                        <label style={styles.label}>
                          Additional charge amount (₹)
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                          value={chargeAmount}
                          onChange={(event) =>
                            setChargeAmount(event.target.value)
                          }
                          style={styles.input}
                          placeholder="Example: 1500"
                        />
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
                      <strong>Customer payment amount:</strong>{" "}
                      {formatRupees(
                        (Number(chargeAmount) || 0) +
                          (Number(processingFee) || 0)
                      )}
                      <p style={styles.muted}>
                        Charge: {formatRupees(Number(chargeAmount) || 0)}
                        {" · "}
                        Processing fee: {formatRupees(Number(processingFee) || 0)}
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
                        <PlusCircle size={18} />
                      )}
                      {creating ? "Creating..." : "Create additional charge payment link"}
                    </button>
                  </>
                )}
              </>
            )}
          </form>
        </section>

        {paymentLink && (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>Payment link created</h2>
            <p style={styles.muted}>
              The payment request has been saved. Share this link with the customer.
            </p>

            <div style={styles.paymentLink}>{paymentLink}</div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                style={styles.button}
                onClick={copyPaymentLink}
              >
                {copied ? <CheckCircle size={17} /> : <Copy size={17} />}
                {copied ? "Copied" : "Copy link"}
              </button>

              <a
                href={paymentLink}
                target="_blank"
                rel="noopener noreferrer"
                style={styles.secondaryButton}
              >
                <ExternalLink size={15} />
                Open payment page
              </a>
            </div>
          </section>
        )}

        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>
            Saved payment links ({paymentRequests.length})
          </h2>

          <p style={styles.muted}>
            Saved booking payment requests and additional charges. These remain available after refreshing this page.
          </p>

          {loading ? (
            <p style={styles.muted}>Loading saved payment requests...</p>
          ) : paymentRequests.length === 0 ? (
            <p style={styles.muted}>No saved payment requests found.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table
                style={{
                  width: "100%",
                  minWidth: "1000px",
                  borderCollapse: "collapse",
                  fontSize: "14px",
                  textAlign: "left",
                }}
              >
                <thead>
                  <tr>
                    {[
                      "Booking reference",
                      "Type / Description",
                      "Customer",
                      "Amount",
                      "Processing fee",
                      "Customer pays",
                      "Status",
                      "Payment link",
                    ].map((heading) => (
                      <th
                        key={heading}
                        style={{
                          padding: "12px 9px",
                          borderBottom: "1px solid #e5ebe6",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {paymentRequests.map((request) => {
                    const booking = bookings.find(
                      (item) =>
                        Number(item.id) === Number(request.booking_id)
                    );

                    const hasToken = Boolean(request.payment_token);
                    const paymentPath = hasToken
                      ? getPaymentPath(request.payment_token as string)
                      : "";

                    const isAdditional =
                      request.request_type === "additional_charge";

                    return (
                      <tr key={request.id}>
                        <td style={styles.tableCell}>
                          <strong>{request.booking_reference}</strong>
                        </td>

                        <td style={styles.tableCell}>
                          <strong>
                            {isAdditional ? "Additional charge" : "Booking payment"}
                          </strong>
                          {isAdditional && request.description && (
                            <div style={styles.muted}>
                              {request.description}
                            </div>
                          )}
                        </td>

                        <td style={styles.tableCell}>
                          {booking?.name || "Customer"}
                        </td>

                        <td style={styles.tableCell}>
                          {formatRupees(Number(request.advance_amount))}
                        </td>

                        <td style={styles.tableCell}>
                          {formatRupees(Number(request.processing_fee))}
                        </td>

                        <td style={styles.tableCell}>
                          <strong>
                            {formatRupees(Number(request.amount_due))}
                          </strong>
                        </td>

                        <td style={styles.tableCell}>
                          {request.status}
                        </td>

                        <td style={styles.tableCell}>
                          {hasToken ? (
                            <div
                              style={{
                                display: "flex",
                                gap: "8px",
                                flexWrap: "wrap",
                              }}
                            >
                              <button
                                type="button"
                                style={styles.button}
                                onClick={() =>
                                  copySavedPaymentLink(
                                    request.id,
                                    request.payment_token,
                                    request.booking_reference
                                  )
                                }
                              >
                                {copiedRequestId === String(request.id) ? (
                                  <CheckCircle size={14} />
                                ) : (
                                  <Copy size={14} />
                                )}
                                {copiedRequestId === String(request.id)
                                  ? "Copied"
                                  : "Copy"}
                              </button>

                              <a
                                href={paymentPath}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={styles.secondaryButton}
                              >
                                <ExternalLink size={14} />
                                Open
                              </a>
                            </div>
                          ) : (
                            <span style={styles.muted}>No payment token</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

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
                  minWidth: "1050px",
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
                      "Pickup",
                      "Destination",
                      "Travel date",
                      "Travellers",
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
                          whiteSpace: "nowrap",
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
                      <td style={styles.tableCell}>
                        {booking.booking_reference}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.name || "—"}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.phone || "—"}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.pickup || "—"}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.destination || "Not specified"}
                      </td>
                      <td style={styles.tableCell}>
                        {formatDate(booking.travel_date)}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.travellers ?? "—"}
                      </td>
                      <td style={styles.tableCell}>
                        {booking.paymentStatus}
                      </td>
                      <td style={styles.tableCell}>
                        {formatRupees(booking.totalQuotation)}
                      </td>
                      <td
                        style={{
                          ...styles.tableCell,
                          color: "#176b4d",
                        }}
                      >
                        {formatRupees(booking.amountPaid)}
                      </td>
                      <td
                        style={{
                          ...styles.tableCell,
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
