"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type PaymentDetails = {
  bookingReference: string;
  requestType: string;
  description: string | null;
  currency: string;
  quotationAmount: number;
  advanceAmount: number;
  processingFee: number;
  amountDue: number;
  expiresAt: string | null;
};

declare global {
  interface Window {
    Razorpay: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

export default function PaymentPage() {
  const params = useParams();
  const token = params.token as string;

  const [payment, setPayment] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isAdditionalCharge =
    payment?.requestType === "additional_charge";

  const formatMoney = (amount: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: payment?.currency || "INR",
      minimumFractionDigits: 2,
    }).format(amount);

  const loadPayment = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(`/api/payment/${token}`, {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to load payment details.");
      }

      setPayment(result.payment);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load payment details."
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      loadPayment();
    }
  }, [token, loadPayment]);

  const payNow = async () => {
    try {
      setPaying(true);
      setError("");
      setSuccess("");

      const scriptLoaded = await new Promise<boolean>((resolve) => {
        if (window.Razorpay) {
          resolve(true);
          return;
        }

        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });

      if (!scriptLoaded || !window.Razorpay) {
        throw new Error("Unable to load the payment gateway. Please try again.");
      }

      const orderResponse = await fetch(
        `/api/payment/${token}/order`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const orderResult = await orderResponse.json();

      if (!orderResponse.ok) {
        throw new Error(
          orderResult.error || "Unable to create payment order."
        );
      }

      const checkoutDescription = isAdditionalCharge
        ? `${payment?.description || "Additional charge"} - ${orderResult.bookingReference}`
        : `Booking ${orderResult.bookingReference}`;

      const options = {
        key: orderResult.keyId,
        amount: orderResult.order.amount,
currency: orderResult.order.currency,
        name: "Kerala Tours",
        description: checkoutDescription,
        order_id: orderResult.order.id,

        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyResponse = await fetch(
              `/api/payment/${token}/verify`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(response),
              }
            );

            const verifyResult = await verifyResponse.json();

            if (!verifyResponse.ok) {
              throw new Error(
                verifyResult.error || "Payment verification failed."
              );
            }

            setSuccess(
              "Payment successful! Your payment has been verified."
            );

            await loadPayment();
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : "Payment verification failed."
            );
          } finally {
            setPaying(false);
          }
        },

        modal: {
          ondismiss: () => {
            setPaying(false);
          },
        },

        theme: {
          color: "#0f766e",
        },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start payment."
      );
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <p>Loading payment details...</p>
      </main>
    );
  }

  if (error && !payment) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border p-6 text-center">
          <h1 className="text-xl font-semibold mb-3">
            Payment link unavailable
          </h1>
          <p className="text-red-600">{error}</p>
        </div>
      </main>
    );
  }

  if (!payment) {
    return null;
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-lg border p-6 sm:p-8">
        <div className="text-center mb-7">
          <h1 className="text-2xl font-bold text-gray-900">
            {isAdditionalCharge
              ? "Additional charge payment"
              : "Complete your booking payment"}
          </h1>

          <p className="text-sm text-gray-500 mt-2">
            Booking reference:{" "}
            <span className="font-semibold text-gray-800">
              {payment.bookingReference}
            </span>
          </p>
        </div>

        <div className="space-y-4">
          {isAdditionalCharge ? (
            <>
              <div className="rounded-xl bg-teal-50 border border-teal-100 p-4">
                <p className="text-sm text-gray-500 mb-1">
                  Charge description
                </p>
                <p className="font-semibold text-gray-900">
                  {payment.description || "Additional charge"}
                </p>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-gray-600">
                  Additional charge
                </span>
                <span className="font-semibold">
                  {formatMoney(payment.advanceAmount)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between gap-4">
                <span className="text-gray-600">
                  Total trip quotation
                </span>
                <span className="font-semibold">
                  {formatMoney(payment.quotationAmount)}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-gray-600">
                  Advance payment
                </span>
                <span className="font-semibold">
                  {formatMoney(payment.advanceAmount)}
                </span>
              </div>
            </>
          )}

          <div className="flex justify-between gap-4">
            <span className="text-gray-600">
              Processing fee
            </span>
            <span className="font-semibold">
              {formatMoney(payment.processingFee)}
            </span>
          </div>

          <div className="border-t pt-4 flex justify-between gap-4">
            <span className="font-bold text-gray-900">
              Total payable now
            </span>
            <span className="font-bold text-xl text-teal-700">
              {formatMoney(payment.amountDue)}
            </span>
          </div>
        </div>

        {payment.expiresAt && (
          <p className="text-xs text-gray-500 mt-5 text-center">
            Payment link expires:{" "}
            {new Date(payment.expiresAt).toLocaleString("en-IN")}
          </p>
        )}

        {error && (
          <div className="mt-5 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {success && (
          <div className="mt-5 rounded-lg bg-green-50 border border-green-200 p-3 text-sm text-green-700">
            {success}
          </div>
        )}

        <button
          type="button"
          onClick={payNow}
          disabled={paying}
          className="w-full mt-7 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold py-3 px-4 transition"
        >
          {paying ? "Processing..." : "Pay securely now"}
        </button>

        <p className="text-xs text-center text-gray-400 mt-4">
          Secure payment powered by Razorpay.
        </p>
      </div>
    </main>
  );
}