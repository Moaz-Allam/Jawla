import { z } from "zod";
import type {
  CardOnFile,
  CapturedAmount,
  CheckoutLookup,
  PaymentEvent,
  RefundInfo,
  RefundState,
} from "./types";

// Reads XPay's objects (docs.xpay.app API reference, re-checked 2026-10-10 and 2026-10-11) into the
// seam's shapes. The fake provider produces the same JSON, so both go through this one reader.
// Unknown fields are ignored; a field we rely on that is missing or malformed makes the object
// unreadable, never a guess.

const id = z.string().min(1).max(255);
const minor = z.number().int().nonnegative();
// Case is normalized on read: a provider writing "egp" or "COMPLETE" must not stop every payment.
const currency = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{3}$/));
const lowerEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(z.enum(values));

/** Our ids travel in the session metadata (no personal data). */
export const METADATA_KEYS = {
  paymentId: "payment_id",
  bookingId: "booking_id",
  bookingReference: "booking_reference",
} as const;

const uuid = z.uuid();

const chargeRef = z.union([id, z.object({ id }).loose()]);

// Spec 0029: XPay's payment intent object documents these fields. Read apart from the payment itself: a
// card we cannot read is simply not kept, and never makes a paid session unreadable.
const cardMethod = z
  .object({
    id,
    type: lowerEnum(["card"]),
    card: z
      .object({
        brand: z
          .string()
          .transform((value) => value.trim().toLowerCase())
          .pipe(z.string().regex(/^[a-z][a-z0-9_ -]{0,29}$/)),
        last4: z.string().regex(/^\d{4}$/),
        expMonth: z.coerce.number().int().min(1).max(12),
        expYear: z.coerce
          .number()
          .int()
          .transform((year) => (year < 100 ? 2000 + year : year))
          .pipe(z.number().min(2020).max(2100)),
      })
      .loose(),
  })
  .loose();

export function readCard(value: unknown): CardOnFile | null {
  const parsed = cardMethod.safeParse(value);
  if (!parsed.success) return null;
  const { brand, last4, expMonth, expYear } = parsed.data.card;
  return { methodId: parsed.data.id, brand, last4, expMonth, expYear };
}

const paymentIntent = z
  .object({
    id,
    amountReceived: minor.nullish(),
    currency: currency.nullish(),
    latestCharge: chargeRef.nullish(),
    paymentMethod: z.unknown().optional(),
  })
  .loose();

const session = z
  .object({
    id,
    status: lowerEnum(["open", "complete", "expired"]),
    paymentStatus: lowerEnum(["paid", "unpaid", "no_payment_required"]),
    currency: currency.nullish(),
    amountTotal: minor.nullish(),
    paymentIntentId: id.nullish(),
    paymentIntent: paymentIntent.nullish(),
    metadata: z.unknown().optional(),
  })
  .loose();

const refundStatus = z
  .string()
  .transform((value) => value.toUpperCase())
  .pipe(z.enum(["PENDING", "REQUIRES_ACTION", "SUCCEEDED", "FAILED", "CANCELED"]));

const refund = z
  .object({
    id,
    status: refundStatus,
    paymentIntentId: id.nullish(),
    amount: minor.nullish(),
    currency: currency.nullish(),
  })
  .loose();

const charge = z
  .object({
    id,
    paymentIntentId: id,
    amountCaptured: minor.nullish(),
    amountRefunded: minor.nullish(),
    currency: currency.nullish(),
    refunded: z.boolean().nullish(),
    refunds: z
      .union([z.array(z.unknown()), z.object({ data: z.array(z.unknown()) }).loose()])
      .nullish(),
  })
  .loose();

const envelope = z
  .object({
    id,
    type: z.string().min(1).max(100),
    livemode: z.boolean(),
    data: z.object({ object: z.unknown() }).loose(),
  })
  .loose();

export function metadataPaymentId(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const value = (metadata as Record<string, unknown>)[METADATA_KEYS.paymentId];
  return uuid.safeParse(value).success ? (value as string) : null;
}

/** Reads a checkout session (GET response or event object). Null when unreadable. */
export function readSession(value: unknown): CheckoutLookup | null {
  const parsed = session.safeParse(value);
  if (!parsed.success) return null;
  const s = parsed.data;
  const paid = s.paymentStatus === "paid";

  // Captured: the payment intent's received amount, else the session total (XPay docs). A paid
  // session showing neither has no amount, and a lookup without an amount never confirms (AC-22).
  let captured: CapturedAmount | null = null;
  if (paid) {
    const received = s.paymentIntent?.amountReceived ?? 0;
    const amount = received > 0 ? received : (s.amountTotal ?? 0);
    const code = s.paymentIntent?.currency ?? s.currency ?? null;
    if (amount > 0 && code) captured = { amountPiasters: amount, currency: code };
  }

  const latestCharge = s.paymentIntent?.latestCharge;
  return {
    sessionId: s.id,
    status: s.status,
    paid,
    captured,
    paymentIntentId: s.paymentIntentId ?? s.paymentIntent?.id ?? null,
    chargeId: typeof latestCharge === "string" ? latestCharge : (latestCharge?.id ?? null),
    paymentIdFromMetadata: metadataPaymentId(s.metadata),
    card: paid ? readCard(s.paymentIntent?.paymentMethod) : null,
  };
}

function refundState(status: z.infer<typeof refundStatus>): RefundState {
  if (status === "SUCCEEDED") return "succeeded";
  if (status === "FAILED" || status === "CANCELED") return "failed";
  return "pending";
}

/** Reads a refund object. Null when unreadable. */
export function readRefund(value: unknown): RefundInfo | null {
  const parsed = refund.safeParse(value);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    refundId: r.id,
    status: refundState(r.status),
    paymentIntentId: r.paymentIntentId ?? null,
    amount:
      r.amount != null && r.amount > 0 && r.currency
        ? { amountPiasters: r.amount, currency: r.currency }
        : null,
  };
}

/** A list response: a bare array or `{ data: [...] }` (the docs do not say which). */
export function readRefundList(value: unknown): RefundInfo[] | null {
  const items = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { data?: unknown }).data)
      ? (value as { data: unknown[] }).data
      : null;
  if (!items) return null;
  const refunds = items.map(readRefund);
  return refunds.every((r): r is RefundInfo => r !== null) ? refunds : null;
}

/**
 * Reads a verified event body into a normalized event. Throws when the body or an object we act on
 * cannot be read: the route answers 500 so the provider delivers it again, and the recheck covers it.
 */
export function readEvent(json: unknown): PaymentEvent {
  const parsed = envelope.safeParse(json);
  if (!parsed.success) throw new Error("Unreadable payment event envelope.");
  const { id: eventId, type: eventType, livemode, data } = parsed.data;
  const base = { eventId, eventType, livemode };

  switch (eventType) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const s = readSession(data.object);
      if (!s) throw new Error(`Unreadable session in ${eventType}.`);
      // The payment status decides, whatever the event name says.
      if (s.paid) {
        return {
          ...base,
          kind: "checkout_paid",
          sessionId: s.sessionId,
          paymentIdFromMetadata: s.paymentIdFromMetadata,
          captured: s.captured,
          paymentIntentId: s.paymentIntentId,
        };
      }
      if (
        eventType === "checkout.session.async_payment_failed" ||
        eventType === "checkout.session.expired"
      ) {
        return {
          ...base,
          kind: "checkout_failed",
          sessionId: s.sessionId,
          paymentIdFromMetadata: s.paymentIdFromMetadata,
          reason: eventType === "checkout.session.expired" ? "expired" : "provider_failed",
        };
      }
      // Completed but unpaid is a kiosk reference (Fawry), which we never offer.
      return { ...base, kind: "ignored" };
    }

    case "charge.refunded": {
      const c = charge.safeParse(data.object);
      if (!c.success) throw new Error("Unreadable charge in charge.refunded.");
      const { amountCaptured, amountRefunded, refunded } = c.data;
      // We only ever refund in full. Only a charge that says it was refunded in full counts; a
      // partial refund (made by hand) or a charge that does not say is left to the team, and our own
      // refunds are still confirmed by the recheck's lookup (G1 review 2026-10-11).
      const full =
        refunded === true ||
        (amountCaptured != null && amountRefunded != null && amountRefunded >= amountCaptured);
      if (!full) return { ...base, kind: "ignored" };
      const list = c.data.refunds;
      const items = Array.isArray(list) ? list : (list?.data ?? []);
      const succeeded = items.map(readRefund).find((r) => r?.status === "succeeded");
      return {
        ...base,
        kind: "refund_succeeded",
        refundId: succeeded?.refundId ?? null,
        paymentIntentId: c.data.paymentIntentId,
        amount:
          amountRefunded != null && c.data.currency
            ? { amountPiasters: amountRefunded, currency: c.data.currency }
            : null,
      };
    }

    case "refund.created":
    case "refund.failed": {
      const r = readRefund(data.object);
      if (!r) throw new Error(`Unreadable refund in ${eventType}.`);
      if (r.status === "failed") {
        return {
          ...base,
          kind: "refund_failed",
          refundId: r.refundId,
          paymentIntentId: r.paymentIntentId,
        };
      }
      if (!r.paymentIntentId) throw new Error(`Refund without a payment intent in ${eventType}.`);
      if (r.status === "succeeded") {
        return {
          ...base,
          kind: "refund_succeeded",
          refundId: r.refundId,
          paymentIntentId: r.paymentIntentId,
          amount: r.amount,
        };
      }
      return {
        ...base,
        kind: "refund_created",
        refundId: r.refundId,
        paymentIntentId: r.paymentIntentId,
        amount: r.amount,
      };
    }

    default:
      return { ...base, kind: "ignored" };
  }
}
