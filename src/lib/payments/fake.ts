import { randomUUID } from "node:crypto";
import { PaymentProviderError } from "./errors";
import { METADATA_KEYS, readEvent, readRefund, readSession } from "./events";
import { signatureHeader, verifySignature } from "./signature";
import type { PaymentProvider, RefundInfo } from "./types";

// Deterministic stand in for XPay on local machines and CI (refused on deployments, see index.ts and
// AC-35). It speaks XPay's JSON and signs its events the same way with a PUBLIC secret, so the
// routes, the event reader, and the database paths run exactly as they will against XPay. Its hosted
// page (`/api/payments/fake/<session>`) lets a person or an end to end test pay, pay without a
// webhook, fail, or cancel. State lives in this server process (`globalThis`), which is enough for
// `next dev` and `next start`.

export const FAKE_CALLBACK_SECRET = "fake-provider-test-secret";
export const FAKE_SIGNATURE_HEADER = "x-fake-signature";

const SESSION_MINUTES = 30;

type FakeSession = {
  id: string;
  status: "open" | "complete" | "expired";
  paymentStatus: "paid" | "unpaid";
  currency: string;
  amountTotal: number;
  amountReceived: number;
  lineItems: { name: string; unitAmount: number; quantity: number }[];
  metadata: Record<string, string>;
  url: string;
  returnUrl: string;
  cancelUrl: string;
  locale: string;
  expiresAtMs: number;
  paymentIntentId: string | null;
  chargeId: string | null;
  customer: { ref: string; saveCard: boolean } | null;
  card: FakeCard | null;
};

/** Spec 0029: a card the fake keeps for a customer, in the shape XPay documents. */
type FakeCard = {
  id: string;
  type: "card";
  card: { brand: string; last4: string; expMonth: number; expYear: number };
};

type FakeRefund = {
  id: string;
  sessionId: string;
  paymentIntentId: string;
  amount: number;
  currency: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
};

export type FakeStore = {
  sessions: Map<string, FakeSession>;
  refunds: Map<string, FakeRefund>;
  /** Idempotency keys → created object id, like XPay's stored results. */
  keys: Map<string, string>;
  /** Last event body delivered per session, for "deliver again". */
  lastEvent: Map<string, string>;
  /** Spec 0029: saved cards by customer reference. */
  cards: Map<string, FakeCard[]>;
};

export function createFakeStore(): FakeStore {
  return {
    sessions: new Map(),
    refunds: new Map(),
    keys: new Map(),
    lastEvent: new Map(),
    cards: new Map(),
  };
}

const globalStore = globalThis as typeof globalThis & { __lealFakePayments?: FakeStore };
function sharedStore(): FakeStore {
  globalStore.__lealFakePayments ??= createFakeStore();
  return globalStore.__lealFakePayments;
}

export type FakeAction = "pay" | "pay_saved" | "pay_silent" | "fail" | "cancel" | "redeliver";
export const FAKE_ACTIONS: readonly FakeAction[] = [
  "pay",
  "pay_saved",
  "pay_silent",
  "fail",
  "cancel",
  "redeliver",
];

export type FakeConsole = {
  /** HTML of the hosted page, or null for an unknown session. */
  page(sessionId: string): string | null;
  /** Runs an action; returns where to send the browser, or null for an unknown session. */
  act(sessionId: string, action: FakeAction): Promise<string | null>;
  /** Waits for deliveries started in the background (refund confirmations). */
  flush(): Promise<void>;
};

export type FakePaymentProvider = PaymentProvider & { console: FakeConsole };

type Options = {
  /** The app's own origin: hosted page URLs and the webhook target. */
  origin: () => string;
  store?: FakeStore;
  /** Delivers a signed event; defaults to POSTing our own `/api/webhooks/fake`. */
  deliver?: (rawBody: string, signature: string) => Promise<void>;
  nowMs?: () => number;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function signFakeEvent(rawBody: string, nowSeconds = Date.now() / 1000): string {
  return signatureHeader(FAKE_CALLBACK_SECRET, rawBody, nowSeconds);
}

export function createFakeProvider(options: Options): FakePaymentProvider {
  const store = options.store ?? sharedStore();
  const nowMs = options.nowMs ?? Date.now;
  const inflight = new Set<Promise<void>>();

  const deliver =
    options.deliver ??
    (async (rawBody: string, signature: string) => {
      await fetch(`${options.origin()}/api/webhooks/fake`, {
        method: "POST",
        headers: { "Content-Type": "application/json", [FAKE_SIGNATURE_HEADER]: signature },
        body: rawBody,
        cache: "no-store",
      });
    });

  function session(id: string): FakeSession | null {
    const s = store.sessions.get(id) ?? null;
    if (s && s.status === "open" && nowMs() > s.expiresAtMs) s.status = "expired";
    return s;
  }

  function sessionJson(s: FakeSession) {
    return {
      id: s.id,
      object: "checkout.session",
      status: s.status,
      paymentStatus: s.paymentStatus,
      currency: s.currency,
      amountTotal: s.amountTotal,
      url: s.url,
      cancelUrl: s.cancelUrl,
      locale: s.locale,
      livemode: false,
      metadata: s.metadata,
      paymentIntentId: s.paymentIntentId,
      paymentIntent: s.paymentIntentId
        ? {
            id: s.paymentIntentId,
            object: "payment_intent",
            amount: s.amountTotal,
            amountReceived: s.amountReceived,
            currency: s.currency,
            status: s.paymentStatus === "paid" ? "SUCCEEDED" : "REQUIRES_PAYMENT_METHOD",
            latestCharge: s.chargeId ? { id: s.chargeId, object: "charge" } : null,
            paymentMethod: s.card,
          }
        : null,
    };
  }

  function refundJson(r: FakeRefund) {
    return {
      id: r.id,
      object: "refund",
      amount: r.amount,
      currency: r.currency,
      status: r.status,
      paymentIntentId: r.paymentIntentId,
      chargeId: store.sessions.get(r.sessionId)?.chargeId ?? null,
    };
  }

  async function send(sessionId: string, type: string, object: unknown): Promise<void> {
    const rawBody = JSON.stringify({
      id: `evt_test_${randomUUID().replaceAll("-", "")}`,
      object: "event",
      type,
      created: new Date(nowMs()).toISOString(),
      livemode: false,
      data: { object },
    });
    store.lastEvent.set(sessionId, rawBody);
    try {
      await deliver(rawBody, signFakeEvent(rawBody, nowMs() / 1000));
    } catch {
      // A lost delivery is what the return page's lookup and the recheck exist for.
    }
  }

  function background(work: Promise<void>) {
    inflight.add(work);
    void work.finally(() => inflight.delete(work));
  }

  function notFound(operation: string): PaymentProviderError {
    return new PaymentProviderError(`Fake ${operation} refused (404).`, { status: 404 });
  }

  const fakeConsole: FakeConsole = {
    page(sessionId) {
      const s = session(sessionId);
      if (!s) return null;
      const amount = (s.amountTotal / 100).toLocaleString("en-US", { minimumFractionDigits: 0 });
      const button = (action: FakeAction, label: string) =>
        `<form method="post"><input type="hidden" name="action" value="${action}"><button type="submit">${label}</button></form>`;
      const saved = s.customer ? store.cards.get(s.customer.ref)?.at(-1) : undefined;
      const savedButton = saved
        ? button("pay_saved", `Pay with saved ${saved.card.brand} ending in ${saved.card.last4}`)
        : "";
      return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Fake payment</title><style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem}form{margin:.75rem 0}button{width:100%;padding:.75rem;font-size:1rem}</style></head><body><h1>Fake payment</h1><p>Local and CI only. Nothing is charged.</p><p>Session <code>${escapeHtml(s.id)}</code></p><p>Amount: EGP ${escapeHtml(amount)}</p><p>Status: <strong>${escapeHtml(s.status)}</strong>, ${escapeHtml(s.paymentStatus)}</p>${button("pay", "Pay")}${savedButton}${button("pay_silent", "Pay without webhook")}${button("fail", "Fail")}${button("cancel", "Cancel")}${button("redeliver", "Deliver the last event again")}</body></html>`;
    },

    async act(sessionId, action) {
      const s = session(sessionId);
      if (!s) return null;
      const back = s.returnUrl.replaceAll("{CHECKOUT_SESSION_ID}", s.id);

      switch (action) {
        case "pay":
        case "pay_saved":
        case "pay_silent": {
          if (s.status !== "open") return back;
          const kept = s.customer ? (store.cards.get(s.customer.ref) ?? []) : [];
          if (action === "pay_saved") {
            const saved = kept.at(-1);
            if (!saved) return back;
            s.card = saved;
          } else {
            s.card = {
              id: `pm_fake_${randomUUID().replaceAll("-", "")}`,
              type: "card",
              card: { brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 },
            };
            if (s.customer?.saveCard) store.cards.set(s.customer.ref, [...kept, s.card]);
          }
          s.status = "complete";
          s.paymentStatus = "paid";
          s.amountReceived = s.amountTotal;
          s.paymentIntentId = `pi_fake_${randomUUID().replaceAll("-", "")}`;
          s.chargeId = `ch_fake_${randomUUID().replaceAll("-", "")}`;
          if (action !== "pay_silent") {
            await send(s.id, "checkout.session.completed", sessionJson(s));
          }
          return back;
        }
        case "fail":
          if (s.status === "open") {
            s.status = "expired";
            await send(s.id, "checkout.session.expired", sessionJson(s));
          }
          return s.cancelUrl;
        case "cancel":
          return s.cancelUrl;
        case "redeliver": {
          const rawBody = store.lastEvent.get(s.id);
          if (rawBody) {
            try {
              await deliver(rawBody, signFakeEvent(rawBody, nowMs() / 1000));
            } catch {
              // Same as a lost delivery.
            }
          }
          return s.paymentStatus === "paid" ? back : s.cancelUrl;
        }
      }
    },

    async flush() {
      while (inflight.size > 0) await Promise.all([...inflight]);
    },
  };

  return {
    name: "fake",
    console: fakeConsole,

    async createCheckout(input) {
      const known = store.keys.get(`session:${input.idempotencyKey}`);
      const existing = known ? store.sessions.get(known) : undefined;
      if (existing) {
        return {
          sessionId: existing.id,
          url: existing.url,
          customerAttached: existing.customer !== null,
        };
      }

      const total = input.lineItems.reduce(
        (sum, item) => sum + item.unitAmountPiasters * item.quantity,
        0,
      );
      if (total !== input.amount.amountPiasters) {
        throw new Error("Line items must add up to the booking total (rule 2).");
      }
      const id = `cs_fake_${randomUUID().replaceAll("-", "")}`;
      const created: FakeSession = {
        id,
        status: "open",
        paymentStatus: "unpaid",
        currency: input.amount.currency,
        amountTotal: input.amount.amountPiasters,
        amountReceived: 0,
        lineItems: input.lineItems.map((i) => ({
          name: i.name,
          unitAmount: i.unitAmountPiasters,
          quantity: i.quantity,
        })),
        metadata: {
          [METADATA_KEYS.bookingReference]: input.bookingReference,
          [METADATA_KEYS.bookingId]: input.bookingId,
          [METADATA_KEYS.paymentId]: input.paymentId,
        },
        url: `${options.origin()}/api/payments/fake/${id}`,
        returnUrl: input.returnUrl,
        cancelUrl: input.cancelUrl,
        locale: input.locale,
        expiresAtMs: nowMs() + SESSION_MINUTES * 60_000,
        paymentIntentId: null,
        chargeId: null,
        customer: input.customer ?? null,
        card: null,
      };
      store.sessions.set(id, created);
      store.keys.set(`session:${input.idempotencyKey}`, id);
      return { sessionId: id, url: created.url, customerAttached: created.customer !== null };
    },

    async removeCard({ customerRef, methodId }) {
      const kept = store.cards.get(customerRef) ?? [];
      if (!kept.some((card) => card.id === methodId)) throw notFound("card removal");
      store.cards.set(
        customerRef,
        kept.filter((card) => card.id !== methodId),
      );
    },

    async expireCheckout(sessionId) {
      const s = session(sessionId);
      if (!s) throw notFound("session expire");
      if (s.status !== "open") return { expired: false };
      s.status = "expired";
      return { expired: true };
    },

    async getCheckout(sessionId) {
      const s = session(sessionId);
      if (!s) throw notFound("session lookup");
      const lookup = readSession(sessionJson(s));
      if (!lookup) throw new PaymentProviderError("Fake session lookup could not be read.");
      return lookup;
    },

    async refund({ paymentIntentId, amountPiasters, idempotencyKey }) {
      const known = store.keys.get(`refund:${idempotencyKey}`);
      const existing = known ? store.refunds.get(known) : undefined;
      if (existing) return readRefund(refundJson(existing)) as RefundInfo;

      const s = [...store.sessions.values()].find((x) => x.paymentIntentId === paymentIntentId);
      if (!s || s.paymentStatus !== "paid") throw notFound("refund create");
      if (amountPiasters <= 0 || amountPiasters > s.amountReceived) {
        throw new PaymentProviderError("Fake refund create refused (400).", {
          status: 400,
          code: "parameter_invalid",
        });
      }
      const refund: FakeRefund = {
        id: `re_fake_${randomUUID().replaceAll("-", "")}`,
        sessionId: s.id,
        paymentIntentId,
        amount: amountPiasters,
        currency: s.currency,
        status: "PENDING",
      };
      store.refunds.set(refund.id, refund);
      store.keys.set(`refund:${idempotencyKey}`, refund.id);
      const answer = readRefund(refundJson(refund)) as RefundInfo;

      // XPay confirms a refund later with `charge.refunded`; the fake does it right after answering.
      background(
        (async () => {
          await Promise.resolve();
          refund.status = "SUCCEEDED";
          await send(s.id, "charge.refunded", {
            id: s.chargeId,
            object: "charge",
            paymentIntentId,
            amountCaptured: s.amountReceived,
            amountRefunded: refund.amount,
            currency: s.currency,
            refunded: refund.amount >= s.amountReceived,
            refunds: { data: [refundJson(refund)] },
          });
        })(),
      );
      return answer;
    },

    async getRefund(refundId) {
      const refund = store.refunds.get(refundId);
      if (!refund) throw notFound("refund lookup");
      return readRefund(refundJson(refund)) as RefundInfo;
    },

    async listRefunds(sessionId) {
      if (!session(sessionId)) throw notFound("session lookup");
      return [...store.refunds.values()]
        .filter((r) => r.sessionId === sessionId)
        .map((r) => readRefund(refundJson(r)) as RefundInfo);
    },

    async verifyCallback({ headers, rawBody }) {
      if (
        !verifySignature(
          FAKE_CALLBACK_SECRET,
          headers.get(FAKE_SIGNATURE_HEADER),
          rawBody,
          nowMs() / 1000,
        )
      ) {
        return null;
      }
      const event = readEvent(JSON.parse(rawBody));
      return event.livemode ? null : event;
    },
  };
}
