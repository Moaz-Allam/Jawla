// Payment provider seam (brief §16: payment is modular and separate from booking, refund, settlement;
// spec 0004 "Payment provider seam"). Status values are the brief's payment states (rule 5); no others.

export type PaymentStatus =
  "CREATED" | "PENDING" | "PAID" | "FAILED" | "REFUND_PENDING" | "REFUNDED";

export type ProviderName = "xpay" | "fake";

/** Integer piasters (1 EGP = 100 piasters). Never floats. */
export type Money = { amountPiasters: number; currency: "EGP" };

/**
 * What the provider reports it captured, in whatever currency it says, so a mismatch is refunded for
 * exactly what was taken (AC-24). Minor units.
 */
export type CapturedAmount = { amountPiasters: number; currency: string };

/** One line on the hosted page: trip title and date, never personal data. */
export type CheckoutLineItem = { name: string; unitAmountPiasters: number; quantity: number };

export type CreateCheckoutInput = {
  bookingReference: string;
  bookingId: string;
  paymentId: string;
  lineItems: CheckoutLineItem[];
  /** Exactly the booking total; the line items must add up to it. */
  amount: Money;
  /** Prefilled on the hosted page; never logged. */
  customerEmail: string;
  locale: "en" | "ar";
  /** May contain `{CHECKOUT_SESSION_ID}`, which the provider replaces. The return proves nothing. */
  returnUrl: string;
  cancelUrl: string;
  /** Our payment id: a retried create returns the same session. */
  idempotencyKey: string;
  /**
   * Spec 0029: a signed in tourist who keeps, or already has, saved cards. `ref` is our own opaque
   * reference for them at the provider. Absent for everyone else, whose checkout is unchanged.
   */
  customer?: { ref: string; saveCard: boolean };
};

export type CheckoutSession = {
  sessionId: string;
  url: string;
  /** Spec 0029: the provider took `customer`; false when it refused it and the payment is a plain one. */
  customerAttached: boolean;
};

/** Spec 0029: a card the provider keeps, as it describes it. Never a card number. */
export type CardOnFile = {
  methodId: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
};

export type CheckoutLookup = {
  sessionId: string;
  status: "open" | "complete" | "expired";
  paid: boolean;
  /** Set only when paid and the provider shows the amount; a lookup without it never confirms. */
  captured: CapturedAmount | null;
  paymentIntentId: string | null;
  /** The payment's latest charge, which refunds are listed by. */
  chargeId: string | null;
  /** Our payment id, echoed from the session metadata. */
  paymentIdFromMetadata: string | null;
  /** Spec 0029: the card it was paid with; null when it is not a card or cannot be read. */
  card: CardOnFile | null;
};

export type RefundState = "pending" | "succeeded" | "failed";

export type RefundInfo = {
  refundId: string;
  status: RefundState;
  paymentIntentId: string | null;
  amount: CapturedAmount | null;
};

/** A verified provider event, normalized. Anything we do not act on is `ignored`. */
export type PaymentEvent = { eventId: string; eventType: string; livemode: boolean } & (
  | {
      kind: "checkout_paid";
      sessionId: string;
      paymentIdFromMetadata: string | null;
      /** Null when the event shows no amount: never confirms, alert instead. */
      captured: CapturedAmount | null;
      paymentIntentId: string | null;
    }
  | {
      kind: "checkout_failed";
      sessionId: string;
      paymentIdFromMetadata: string | null;
      reason: "expired" | "provider_failed";
    }
  | {
      kind: "refund_succeeded";
      refundId: string | null;
      paymentIntentId: string;
      /** What was refunded, when the event says; a refund below the capture is not ours. */
      amount: CapturedAmount | null;
    }
  | {
      kind: "refund_created";
      refundId: string;
      paymentIntentId: string;
      amount: CapturedAmount | null;
    }
  | { kind: "refund_failed"; refundId: string; paymentIntentId: string | null }
  | { kind: "ignored" }
);

export type CallbackHeaders = { get(name: string): string | null };

export interface PaymentProvider {
  readonly name: ProviderName;
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession>;
  /** Spec 0029: the provider forgets this card, so its page never offers it again. */
  removeCard(input: { customerRef: string; methodId: string }): Promise<void>;
  /** `expired: false` when the session is no longer open (paid, or already expired). */
  expireCheckout(sessionId: string): Promise<{ expired: boolean }>;
  getCheckout(sessionId: string): Promise<CheckoutLookup>;
  /** Refunds a captured payment; the idempotency key is our refund id. */
  refund(input: {
    paymentIntentId: string;
    amountPiasters: number;
    idempotencyKey: string;
  }): Promise<RefundInfo>;
  getRefund(refundId: string): Promise<RefundInfo>;
  /** Every refund of the payment made on this session (found through its charge). */
  listRefunds(sessionId: string): Promise<RefundInfo[]>;
  /**
   * Verifies the signature over the raw body, the timestamp, and the mode. Null when verification
   * fails (answer 400). Throws when a verified body cannot be read (answer 500, the provider retries).
   */
  verifyCallback(input: {
    headers: CallbackHeaders;
    rawBody: string;
  }): Promise<PaymentEvent | null>;
}
