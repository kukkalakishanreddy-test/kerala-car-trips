
import type { SupabaseClient } from "@supabase/supabase-js";

type PaymentRequest = {
  id: string;
  quotation_amount: number | string | null;
  advance_amount: number | string | null;
  processing_fee: number | string | null;
};

type PaymentTransaction = {
  id: string;
  payment_request_id: string;
  amount: number | string | null;
  payment_status: string | null;
};

type PaymentRefund = {
  transaction_id: string;
  amount: number | string | null;
};

export type BookingPaymentSummary = {
  totalQuotation: number;
  amountPaid: number;
  balanceAmount: number;
  totalRefunded: number;
  paymentStatus: "Unpaid" | "Partially Paid" | "Paid" | "Refunded";
};

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function getBookingPaymentSummary(
  supabase: SupabaseClient,
  bookingId: string,
  quotationOverride?: number
): Promise<BookingPaymentSummary> {
  const { data: requests, error: requestError } = await supabase
    .from("booking_payment_requests")
    .select("id, quotation_amount, advance_amount, processing_fee")
    .eq("booking_id", bookingId);

  if (requestError) {
    throw new Error("Unable to load booking payment requests.");
  }

  const paymentRequests = (requests ?? []) as PaymentRequest[];

  const totalQuotation = roundMoney(
    quotationOverride !== undefined
      ? money(quotationOverride)
      : paymentRequests.length > 0
        ? money(paymentRequests[paymentRequests.length - 1].quotation_amount)
        : 0
  );

  if (paymentRequests.length === 0) {
    return {
      totalQuotation,
      amountPaid: 0,
      balanceAmount: totalQuotation,
      totalRefunded: 0,
      paymentStatus: "Unpaid",
    };
  }

  const requestIds = paymentRequests.map((request) => request.id);

  const { data: transactions, error: transactionError } = await supabase
    .from("booking_payment_transactions")
    .select("id, payment_request_id, amount, payment_status")
    .in("payment_request_id", requestIds);

  if (transactionError) {
    throw new Error("Unable to load booking payment transactions.");
  }

  const paymentTransactions = (transactions ?? []) as PaymentTransaction[];

  const eligibleTransactions = paymentTransactions.filter((transaction) =>
    ["captured", "partially_refunded", "refunded"].includes(
      String(transaction.payment_status ?? "").toLowerCase()
    )
  );

  const transactionIds = eligibleTransactions.map(
    (transaction) => transaction.id
  );

  let refunds: PaymentRefund[] = [];

  if (transactionIds.length > 0) {
    const { data: refundRows, error: refundError } = await supabase
      .from("booking_payment_refunds")
      .select("transaction_id, amount")
      .in("transaction_id", transactionIds)
      .eq("refund_status", "processed");

    if (refundError) {
      throw new Error("Unable to load booking payment refunds.");
    }

    refunds = (refundRows ?? []) as PaymentRefund[];
  }

  const refundsByTransaction = new Map<string, number>();

  for (const refund of refunds) {
    const current = refundsByTransaction.get(refund.transaction_id) ?? 0;
    refundsByTransaction.set(
      refund.transaction_id,
      current + money(refund.amount)
    );
  }

  const requestsById = new Map(
    paymentRequests.map((request) => [request.id, request])
  );

  let amountPaid = 0;
  let totalRefunded = 0;
  let grossFarePaid = 0;

  for (const transaction of eligibleTransactions) {
    const request = requestsById.get(transaction.payment_request_id);

    if (!request) continue;

    const originalTransactionAmount = money(transaction.amount);
    const originalFareAmount = money(request.advance_amount);
    const originalFeeAmount = money(request.processing_fee);

    if (originalTransactionAmount <= 0 || originalFareAmount <= 0) {
      continue;
    }

    const transactionRefunded = Math.min(
      originalTransactionAmount,
      refundsByTransaction.get(transaction.id) ?? 0
    );

    const refundFraction = Math.min(
      1,
      transactionRefunded / originalTransactionAmount
    );

    const fareRefunded = originalFareAmount * refundFraction;
    const netFareReceived = Math.max(
      0,
      originalFareAmount - fareRefunded
    );

    grossFarePaid += originalFareAmount;
    amountPaid += netFareReceived;
    totalRefunded += transactionRefunded;

    // Keep the fee allocation explicit for accounting clarity.
    void originalFeeAmount;
  }

  amountPaid = roundMoney(amountPaid);
  totalRefunded = roundMoney(totalRefunded);

  const balanceAmount = roundMoney(
    Math.max(0, totalQuotation - amountPaid)
  );

  let paymentStatus: BookingPaymentSummary["paymentStatus"];

  if (grossFarePaid > 0 && amountPaid <= 0 && totalRefunded > 0) {
    paymentStatus = "Refunded";
  } else if (totalQuotation > 0 && balanceAmount <= 0.01) {
    paymentStatus = "Paid";
  } else if (amountPaid > 0) {
    paymentStatus = "Partially Paid";
  } else {
    paymentStatus = "Unpaid";
  }

  return {
    totalQuotation,
    amountPaid,
    balanceAmount,
    totalRefunded,
    paymentStatus,
  };
}
