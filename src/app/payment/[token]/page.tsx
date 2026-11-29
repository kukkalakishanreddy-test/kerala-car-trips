
"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  CheckCircle2,
  ShieldCheck,
  CreditCard,
  Loader2,
  AlertCircle,
} from "lucide-react";

type PaymentDetails = {
  bookingReference: string;
  currency: string;
  quotationAmount: number;
  advanceAmount: number;
  processingFee: number;
  amountDue: number;
  expiresAt: string | null;
};

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void;
  modal: {
    ondismiss: () => void;
  };
  theme: {
    color: string;
  };
};

type RazorpayInstance = {
  open: () => void;
  on: (
    event: string,
    callback: (response: {
      error?: { description?: string };
    }) => void
  ) => void;
};

declare global {
  interface Window {
    Razorpay?: new (
      options: RazorpayOptions
    ) => RazorpayInstance;
  }
}

export default function CustomerPaymentPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [payment, setPayment] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    async function loadPayment() {
      try {
        setLoading(true);
        setError("");

        const response = await fetch(
          `/api/payment/${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error || "Unable to load payment details."
          );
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
    }

    if (token) {
      loadPayment();
    }
  }, [token]);

  const formatAmount = (amount: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: payment?.currency || "INR",
      minimumFractionDigits: 2,
    }).format(amount);

  async function handlePayment() {
    if (paying || paid) return;

    setPaying(true);
    setError("");
    setMessage("Preparing secure payment...");

    try {
      // Load Razorpay Checkout if it is not already loaded.
      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve();
          script.onerror = () =>
            reject(new Error("Unable to load Razorpay Checkout."));
          document.body.appendChild(script);
        });
      }

      if (!window.Razorpay) {
        throw new Error("Razorpay Checkout could not be initialized.");
      }

      // Ask our server to create the Razorpay order.
      const orderResponse = await fetch(
        `/api/payment/${encodeURIComponent(token)}/order`,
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

      const options: RazorpayOptions = {
        key: orderResult.keyId,
        amount: orderResult.order.amount,
        currency: orderResult.order.currency,
        name:
          process.env.NEXT_PUBLIC_BUSINESS_NAME ||
          "Kerala Car Trips",
        description: `Booking ${orderResult.bookingReference}`,
        order_id: orderResult.order.id,

        handler: async (response) => {
          setMessage("Verifying your payment securely...");

          try {
            const verifyResponse = await fetch(
              `/api/payment/${encodeURIComponent(token)}/verify`,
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
                verifyResult.error ||
                  "Payment verification could not be completed."
              );
            }

            setPaid(true);
            setMessage("Your payment has been verified successfully.");
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : "Payment verification failed. Please contact support."
            );
            setMessage(
              "If money was deducted, please do not pay again until the payment is checked."
            );
          } finally {
            setPaying(false);
          }
        },

        modal: {
          ondismiss: () => {
            setPaying(false);
            setMessage("");
          },
        },

        theme: {
          color: "#176b4d",
        },
      };

      const checkout = new window.Razorpay(options);

      checkout.on("payment.failed", (response) => {
        setPaying(false);
        setMessage("");
        setError(
          response.error?.description ||
            "Payment failed. Please try again."
        );
      });

      checkout.open();
      setMessage("");
    } catch (err) {
      setPaying(false);
      setMessage("");
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start payment."
      );
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f8f2] px-4 py-10 sm:py-16">
      <div className="mx-auto max-w-xl">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#176b4d] text-white">
            <CreditCard size={27} />
          </div>

          <h1 className="text-3xl font-bold text-[#132d27]">
            Secure Payment
          </h1>

          <p className="mt-2 text-sm text-[#63746d]">
            Complete your Kerala trip booking payment
          </p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e4e9e1] bg-white shadow-sm">
          <div className="border-b border-[#e4e9e1] px-6 py-5">
            <p className="text-sm text-[#63746d]">
              Booking reference
            </p>

            {loading ? (
              <div className="mt-2 h-6 w-40 animate-pulse rounded bg-gray-100" />
            ) : (
              <p className="mt-1 text-xl font-bold text-[#176b4d]">
                {payment?.bookingReference || "Unavailable"}
              </p>
            )}
          </div>

          <div className="p-6">
            {loading ? (
              <div className="flex flex-col items-center py-12 text-[#63746d]">
                <Loader2 className="mb-3 animate-spin" size={30} />
                <p>Loading payment details...</p>
              </div>
            ) : error && !payment ? (
              <div className="rounded-xl bg-red-50 p-5 text-center">
                <AlertCircle
                  className="mx-auto mb-3 text-red-600"
                  size={32}
                />
                <p className="font-semibold text-red-700">
                  Payment link unavailable
                </p>
                <p className="mt-2 text-sm text-red-600">
                  {error}
                </p>
              </div>
            ) : payment ? (
              <>
                {paid ? (
                  <div className="mb-6 rounded-xl bg-green-50 p-5 text-center">
                    <CheckCircle2
                      className="mx-auto mb-3 text-green-600"
                      size={42}
                    />
                    <h2 className="text-xl font-bold text-green-800">
                      Payment Successful!
                    </h2>
                    <p className="mt-2 text-sm text-green-700">
                      Your payment has been verified. Thank you for
                      booking with Kerala Car Trips.
                    </p>
                  </div>
                ) : (
                  <>
                    <h2 className="mb-5 text-lg font-bold text-[#132d27]">
                      Payment summary
                    </h2>

                    <div className="space-y-4 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-[#63746d]">
                          Total trip quotation
                        </span>
                        <span className="font-semibold text-[#132d27]">
                          {formatAmount(payment.quotationAmount)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-4">
                        <span className="text-[#63746d]">
                          Advance payment
                        </span>
                        <span className="font-semibold text-[#132d27]">
                          {formatAmount(payment.advanceAmount)}
                        </span>
                      </div>

                      <div className="flex justify-between gap-4">
                        <span className="text-[#63746d]">
                          Processing fee
                        </span>
                        <span className="font-semibold text-[#132d27]">
                          {formatAmount(payment.processingFee)}
                        </span>
                      </div>

                      <div className="border-t border-dashed border-[#e4e9e1] pt-4">
                        <div className="flex items-center justify-between gap-4">
                          <span className="font-bold text-[#132d27]">
                            Total payable now
                          </span>
                          <span className="text-2xl font-bold text-[#176b4d]">
                            {formatAmount(payment.amountDue)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-7 rounded-xl bg-[#f2f8f3] p-4">
                      <div className="flex gap-3">
                        <ShieldCheck
                          className="shrink-0 text-[#176b4d]"
                          size={23}
                        />
                        <div>
                          <p className="font-semibold text-[#176b4d]">
                            Secure payment
                          </p>
                          <p className="mt-1 text-xs leading-5 text-[#63746d]">
                            Your payment will be processed securely
                            through Razorpay.
                          </p>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handlePayment}
                      disabled={paying}
                      className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#176b4d] px-5 py-4 font-bold text-white transition hover:bg-[#104c38] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {paying ? (
                        <>
                          <Loader2 size={20} className="animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          <CreditCard size={20} />
                          Pay {formatAmount(payment.amountDue)}
                        </>
                      )}
                    </button>
                  </>
                )}

                {error && (
                  <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                    {error}
                  </div>
                )}

                {message && (
                  <p className="mt-4 text-center text-sm text-[#63746d]">
                    {message}
                  </p>
                )}
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-[#63746d]">
          <CheckCircle2 size={15} />
          Kerala Car Trips
        </div>
      </div>
    </main>
  );
}
