// Payment provider seam (brief §16: payment is modular and separate from booking, refund, settlement).
// Status values are the brief's payment states (rule 5); no others.

export type PaymentStatus =
  "CREATED" | "PENDING" | "PAID" | "FAILED" | "REFUND_PENDING" | "REFUNDED";

/** Integer piasters (1 EGP = 100 piasters). Never floats. */
export type Money = { amountPiasters: number; currency: "EGP" };

export type CreatePaymentInput = {
  /** Our booking reference, echoed back by the provider (no PII). */
  bookingReference: string;
  amount: Money;
  /** Contact details the provider requires for card payments; never logged. */
  payer: { fullName: string; email: string; phone: string };
  /** Where the provider returns the browser. The browser return never changes payment state. */
  returnUrl: string;
};

export type CreatePaymentResult = {
  providerPaymentId: string;
  /** Hosted checkout page to send the tourist to. */
  redirectUrl: string;
};

export type VerifiedCallback = {
  providerPaymentId: string;
  bookingReference: string;
  status: Extract<PaymentStatus, "PENDING" | "PAID" | "FAILED">;
  amount: Money;
};

export type CallbackInput = {
  headers: Record<string, string | undefined>;
  query: Record<string, string | undefined>;
  body: unknown;
};

export interface PaymentProvider {
  readonly name: string;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  /** Returns null when the signature/HMAC doesn't verify. Callers must ignore unverified callbacks. */
  verifyCallback(input: CallbackInput): Promise<VerifiedCallback | null>;
  getStatus(providerPaymentId: string): Promise<PaymentStatus>;
  refund(input: {
    providerPaymentId: string;
    amount: Money;
  }): Promise<{ status: Extract<PaymentStatus, "REFUND_PENDING" | "REFUNDED"> }>;
}
