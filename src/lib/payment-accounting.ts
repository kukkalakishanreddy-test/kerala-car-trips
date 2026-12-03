
import type { SupabaseClient } from "@supabase/supabase-js";

type PaymentRequest = {
  id: string;
  quotation_amount: number | string | null;
  advance_amount: number | string | null;
  processing_fee: number | string | null;
  status: string | null;
  request_type: string | null;
  description: string | null;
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
  pendingAmount: 0;
  availableToRequest: number;
  paymentStatus: "Unpaid" | "Partially Paid" | "Paid" | "Refunded";
};

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeStatus(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function isAdditionalCharge(request: PaymentRequest): boolean {
  return normalizeStatus(request.request_type) === "additional_charge";
}

function isCancelledOrFailed(request: PaymentRequest): boolean {
  return ["cancelled", "canceled", "failed"].includes(
    normalizeStatus(request.status)
  );
}

export async function getBookingPaymentSummary(
  supabase: SupabaseClient,
  bookingId: string,
  quotationOverride?: number
): Promise<BookingPaymentSummary> {
  const { data: requests, error: requestError } = await supabase
    .from("booking_payment_requests")
    .select(
      "id, quotation_amount, advance_amount, processing_fee, status, request_type, description"
    )
    .eq("booking_id", bookingId);

  if (requestError) {
    throw new Error("Unable to load booking payment requests.");
  }

  const paymentRequests = (requests ?? []) as PaymentRequest[];

  // Separate original booking requests from additional charges.
  const bookingRequests = paymentRequests.filter(
    (request) => !isAdditionalCharge(request)
  );

  const additionalChargeRequests = paymentRequests.filter(
    (request) =>
      isAdditionalCharge(request) && !isCancelledOrFailed(request)
  );

  // The original quotation is never increased by changing an
  // additional-charge payment request.
  const latestBookingRequest =
    bookingRequests.length > 0
      ? bookingRequests[bookingRequests.length - 1]
      : null;

  const baseQuotation = roundMoney(
    quotationOverride !== undefined
      ? money(quotationOverride)
      : latestBookingRequest
        ? money(latestBookingRequest.quotation_amount)
        : 0
  );

  // Each additional charge increases the total booking quotation.
  const totalAdditionalCharges = roundMoney(
    additionalChargeRequests.reduce(
      (total, request) => total + money(request.advance_amount),
      0
    )
  );

  const totalQuotation = roundMoney(
    baseQuotation + totalAdditionalCharges
  );

  // Pending requests reserve their requested fare amounts.
  const pendingRequestAmount = roundMoney(
    paymentRequests.reduce((total, request) => {
      if (normalizeStatus(request.status) !== "pending") {
        return total;
      }

      return total + money(request.advance_amount);
    }, 0)
  );

  if (paymentRequests.length === 0) {
    return {
      totalQuotation,
      amountPaid: 0,
      balanceAmount: totalQuotation,
      totalRefunded: 0,
      pendingAmount: 0,
      availableToRequest: totalQuotation,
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

  const paymentTransactions =
    (transactions ?? []) as PaymentTransaction[];

  // Include captured payments and payments with processed refunds.
  const eligibleTransactions = paymentTransactions.filter((transaction) =>
    ["captured", "partially_refunded", "refunded"].includes(
      normalizeStatus(transaction.payment_status)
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

  // Sum processed refunds for each transaction.
  const refundsByTransaction = new Map<string, number>();

  for (const refund of refunds) {
    const current =
      refundsByTransaction.get(refund.transaction_id) ?? 0;

    refundsByTransaction.set(
      refund.transaction_id,
      current + money(refund.amount)
    );
  }

  const requestsById = new Map(
    paymentRequests.map((request) => [request.id, request])
  );

  // Group transaction amounts by payment request to avoid
  // counting the same payment request multiple times.
  const transactionTotalsByRequest = new Map<string, number>();

  for (const transaction of eligibleTransactions) {
    const amount = money(transaction.amount);

    if (amount <= 0) {
      continue;
    }

    const current =
      transactionTotalsByRequest.get(transaction.payment_request_id) ?? 0;

    transactionTotalsByRequest.set(
      transaction.payment_request_id,
      current + amount
    );
  }

  let amountPaid = 0;
  let totalRefunded = 0;
  let grossFarePaid = 0;

  for (const transaction of eligibleTransactions) {
    const request = requestsById.get(transaction.payment_request_id);

    if (!request) {
      continue;
    }

    const transactionAmount = money(transaction.amount);
    const requestAdvanceAmount = money(request.advance_amount);

    if (transactionAmount <= 0 || requestAdvanceAmount <= 0) {
      continue;
    }

    const totalRequestTransactions =
      transactionTotalsByRequest.get(transaction.payment_request_id) ?? 0;

    if (totalRequestTransactions <= 0) {
      continue;
    }

    // Allocate the request amount proportionally across transactions.
    const transactionShare = Math.min(
      1,
      transactionAmount / totalRequestTransactions
    );

    const allocatedFareAmount =
      requestAdvanceAmount * transactionShare;

    // A refund cannot exceed the original transaction amount.
    const transactionRefunded = Math.min(
      transactionAmount,
      refundsByTransaction.get(transaction.id) ?? 0
    );

    const refundFraction = Math.min(
      1,
      transactionRefunded / transactionAmount
    );

    const fareRefunded =
      allocatedFareAmount * refundFraction;

    const netFareReceived = Math.max(
      0,
      allocatedFareAmount - fareRefunded
    );

    grossFarePaid += allocatedFareAmount;
    amountPaid += netFareReceived;
    totalRefunded += fareRefunded;
  }

  amountPaid = roundMoney(amountPaid);
  totalRefunded = roundMoney(totalRefunded);
  grossFarePaid = roundMoney(grossFarePaid);

  // Outstanding balance includes original fare and additional charges,
  // less payments actually received after processed refunds.
  const balanceAmount = roundMoney(
    Math.max(0, totalQuotation - amountPaid)
  );

  // Prevent requesting amounts already reserved by pending requests.
  const availableToRequest = roundMoney(
    Math.max(0, balanceAmount - pendingRequestAmount)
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
    pendingAmount: 0,
    availableToRequest,
    paymentStatus,
  };
}
