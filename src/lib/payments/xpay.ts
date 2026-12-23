import { logger } from "@/lib/observability/logger";
import { PaymentProviderError } from "./errors";
import { METADATA_KEYS, readEvent, readRefund, readRefundList, readSession } from "./events";
import { verifySignature } from "./signature";
import type { CreateCheckoutInput, PaymentProvider } from "./types";

// XPay hosted checkout (owner decision 2026-10-09; spec 0004 "Payment provider seam"). Plain fetch,
// no SDK. Every create carries an Idempotency-Key (our payment id for sessions, our refund id for
// refunds), so a timed out create retried once returns XPay's stored result instead of a second
// session or refund. Cards and ValU only: Fawry pays later at a kiosk (owner decision 2026-10-09).

export const XPAY_DEFAULT_API_BASE = "https://api.xpay.app";
const REQUEST_TIMEOUT_MS = 10_000;
/** XPay's minimum session life (docs: `expiresAfterMinutes`, minimum 30). */
const SESSION_EXPIRY_MINUTES = 30;
const PAYMENT_METHODS = ["card", "valu"] as const;
/** Longest wait honoured when XPay says the same key is still in flight (409 + Retry-After). */
const MAX_RETRY_AFTER_MS = 3_000;

/**
 * The tourist is sent only to XPay's own pages over https (G1 review 2026-10-11): the session URL is
 * followed by the browser, so it must never point anywhere else. The owner's test account (S1)
 * confirms the hosted page's host.
 */
export function isXpayPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "xpay.app" || parsed.hostname.endsWith(".xpay.app"))
    );
  } catch {
    return false;
  }
}

export type XpayConfig = {
  secretKey: string;
  webhookSecret: string;
  apiBase: string;
  /** From the key prefix: `sk_live_` or `sk_test_`. Events from the other mode are refused. */
  livemode: boolean;
};

/** Reads XPay's settings; throws on first use when one is missing (AC-35, fail closed). */
export function readXpayConfig(env: Record<string, string | undefined>): XpayConfig {
  const secretKey = env.XPAY_SECRET_KEY ?? "";
  const webhookSecret = env.XPAY_WEBHOOK_SECRET ?? "";
  if (!secretKey.startsWith("sk_test_") && !secretKey.startsWith("sk_live_")) {
    throw new Error("XPAY_SECRET_KEY must be set to an XPay secret key (sk_test_ or sk_live_).");
  }
  if (!webhookSecret.startsWith("whsec_")) {
    throw new Error("XPAY_WEBHOOK_SECRET must be set to the endpoint's signing secret (whsec_).");
  }
  const apiBase = (env.XPAY_API_BASE || XPAY_DEFAULT_API_BASE).replace(/\/+$/, "");
  if (!/^https:\/\//.test(apiBase)) throw new Error("XPAY_API_BASE must be an https URL.");
  return { secretKey, webhookSecret, apiBase, livemode: secretKey.startsWith("sk_live_") };
}

type Deps = {
  fetch?: typeof fetch;
  /** Unix seconds; injectable for signature tests. */
  nowSeconds?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type XpayResponse = {
  status: number;
  body: unknown;
  requestId: string | null;
  /** Seconds from a `Retry-After` header, when one is readable. */
  retryAfterSeconds: number | null;
};

function errorCode(body: unknown): string | null {
  const error = (body as { error?: { code?: unknown } } | null)?.error;
  return typeof error?.code === "string" ? error.code.slice(0, 100) : null;
}

/**
 * Spec 0029: what a checkout for saved cards adds. `externalCustomerId` is documented (XPay creates
 * the customer on first use and finds them again). `setupFutureUsage` is NOT in XPay's docs: it is the
 * usual name for "keep this card" in APIs shaped like this one, and stays an assumption until
 * `npm run xpay:saved-cards` passes against XPay's test mode. The feature is off until then.
 */
export function customerFields(customer: CreateCheckoutInput["customer"]) {
  if (!customer) return {};
  return {
    externalCustomerId: customer.ref,
    ...(customer.saveCard ? { paymentIntentData: { setupFutureUsage: "on_session" } } : {}),
  };
}

export function createXpayProvider(config: XpayConfig, deps: Deps = {}): PaymentProvider {
  const doFetch = deps.fetch ?? fetch;
  const nowSeconds = deps.nowSeconds ?? (() => Date.now() / 1000);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function send(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    idempotencyKey: string | null,
  ): Promise<XpayResponse> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.secretKey}`,
      Accept: "application/json",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    const response = await doFetch(`${config.apiBase}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
    let parsed: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    const requestId =
      response.headers.get("x-request-id") ??
      (typeof (parsed as { request_id?: unknown } | null)?.request_id === "string"
        ? (parsed as { request_id: string }).request_id
        : null);
    const retryAfter = response.headers.get("retry-after");
    const retryAfterSeconds =
      retryAfter !== null && /^\d{1,4}$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null;
    return { status: response.status, body: parsed, requestId, retryAfterSeconds };
  }

  /**
   * One call, retried once when it is safe: a read, or a create carrying an idempotency key (XPay
   * replays the stored result). Retried on a network error, a timeout, a 5xx, or a 409 saying the
   * same key is still in flight. Anything else is returned to the caller to decide.
   */
  async function request(
    operation: string,
    method: "GET" | "POST",
    path: string,
    options: { body?: unknown; idempotencyKey?: string } = {},
  ): Promise<XpayResponse> {
    const retryable = method === "GET" || Boolean(options.idempotencyKey);
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await send(method, path, options.body, options.idempotencyKey ?? null);
        const inFlight = response.status === 409 && options.idempotencyKey;
        if (retryable && attempt === 1 && (response.status >= 500 || inFlight)) {
          // XPay's Retry-After, capped (spec 0015 AC-4); unreadable or missing waits the cap.
          if (inFlight) {
            const asked = response.retryAfterSeconds;
            await sleep(
              asked === null ? MAX_RETRY_AFTER_MS : Math.min(asked * 1000, MAX_RETRY_AFTER_MS),
            );
          }
          continue;
        }
        return response;
      } catch (error) {
        if (retryable && attempt === 1) continue;
        throw new PaymentProviderError(
          `XPay ${operation} failed: ${error instanceof Error && error.name === "TimeoutError" ? "timed out" : "unreachable"}.`,
        );
      }
    }
  }

  function refused(operation: string, response: XpayResponse): PaymentProviderError {
    return new PaymentProviderError(`XPay ${operation} refused (${response.status}).`, {
      status: response.status,
      code: errorCode(response.body),
      requestId: response.requestId,
    });
  }

  function unreadable(operation: string, response: XpayResponse): PaymentProviderError {
    return new PaymentProviderError(`XPay ${operation} answer could not be read.`, {
      status: response.status,
      requestId: response.requestId,
    });
  }

  const getCheckout: PaymentProvider["getCheckout"] = async (sessionId) => {
    const response = await request(
      "session lookup",
      "GET",
      `/checkout/sessions/${encodeURIComponent(sessionId)}`,
    );
    if (response.status !== 200) throw refused("session lookup", response);
    const lookup = readSession(response.body);
    if (!lookup || lookup.sessionId !== sessionId) throw unreadable("session lookup", response);
    return lookup;
  };

  return {
    name: "xpay",

    async createCheckout(input) {
      const total = input.lineItems.reduce(
        (sum, item) => sum + item.unitAmountPiasters * item.quantity,
        0,
      );
      if (total !== input.amount.amountPiasters) {
        throw new Error("Line items must add up to the booking total (rule 2).");
      }
      const create = (key: string, customer: CreateCheckoutInput["customer"]) =>
        request("session create", "POST", "/checkout/sessions", {
          idempotencyKey: key,
          body: {
            mode: "payment",
            uiMode: "hosted",
            currency: input.amount.currency,
            lineItems: input.lineItems.map((item) => ({
              priceData: {
                currency: input.amount.currency,
                unitAmount: item.unitAmountPiasters,
                productData: { name: item.name },
              },
              quantity: item.quantity,
            })),
            afterCompletion: { type: "redirect", redirect: { url: input.returnUrl } },
            cancelUrl: input.cancelUrl,
            customerDetails: { email: input.customerEmail },
            locale: input.locale,
            paymentMethodTypes: [...PAYMENT_METHODS],
            expiresAfterMinutes: SESSION_EXPIRY_MINUTES,
            metadata: {
              [METADATA_KEYS.bookingReference]: input.bookingReference,
              [METADATA_KEYS.bookingId]: input.bookingId,
              [METADATA_KEYS.paymentId]: input.paymentId,
            },
            ...customerFields(customer),
          },
        });

      let customerAttached = input.customer !== undefined;
      let response = await create(input.idempotencyKey, input.customer);
      // A 400 or 422 means XPay read the request and made no session, so asking again without the
      // saved card part cannot make a second one: the booking is still paid, just not remembered. Any
      // other answer (a timeout, a 409, a 5xx) could hide a session and is never retried this way. A
      // changed request needs its own key (XPay: the same key with another body is refused).
      if (input.customer && (response.status === 400 || response.status === 422)) {
        logger.error("payment.saved_card_refused", {
          status: response.status,
          code: errorCode(response.body),
        });
        customerAttached = false;
        response = await create(`${input.idempotencyKey}:plain`, undefined);
      }
      if (response.status !== 200 && response.status !== 201)
        throw refused("session create", response);
      const body = response.body as { id?: unknown; url?: unknown } | null;
      if (
        typeof body?.id !== "string" ||
        !body.id ||
        typeof body.url !== "string" ||
        !isXpayPage(body.url)
      ) {
        throw unreadable("session create", response);
      }
      return { sessionId: body.id, url: body.url, customerAttached };
    },

    /**
     * Spec 0029. NOT in XPay's docs (checked by `npm run xpay:saved-cards`): the usual "detach" call.
     * Anything but success throws, so a card XPay still keeps is never shown as removed.
     */
    async removeCard({ methodId }) {
      const response = await request(
        "card removal",
        "POST",
        `/payment-methods/${encodeURIComponent(methodId)}/detach`,
      );
      if (response.status < 200 || response.status > 299) throw refused("card removal", response);
    },

    async expireCheckout(sessionId) {
      const response = await request(
        "session expire",
        "POST",
        `/checkout/sessions/${encodeURIComponent(sessionId)}/expire`,
      );
      if (response.status === 200) return { expired: true };
      // Only open sessions can be expired: paid or already expired. The caller looks it up next.
      if (response.status === 409) return { expired: false };
      throw refused("session expire", response);
    },

    getCheckout,

    async refund({ paymentIntentId, amountPiasters, idempotencyKey }) {
      const response = await request("refund create", "POST", "/refunds", {
        idempotencyKey,
        body: { paymentIntentId, amount: amountPiasters },
      });
      if (response.status !== 200 && response.status !== 201)
        throw refused("refund create", response);
      const refund = readRefund(response.body);
      if (!refund) throw unreadable("refund create", response);
      return refund;
    },

    async getRefund(refundId) {
      const response = await request(
        "refund lookup",
        "GET",
        `/refunds/${encodeURIComponent(refundId)}`,
      );
      if (response.status !== 200) throw refused("refund lookup", response);
      const refund = readRefund(response.body);
      if (!refund || refund.refundId !== refundId) throw unreadable("refund lookup", response);
      return refund;
    },

    async listRefunds(sessionId) {
      // XPay lists refunds by charge only (spec 0004, amended 2026-10-11).
      const { chargeId } = await getCheckout(sessionId);
      if (!chargeId) return [];
      const response = await request(
        "refund list",
        "GET",
        `/refunds?chargeId=${encodeURIComponent(chargeId)}&limit=100`,
      );
      if (response.status !== 200) throw refused("refund list", response);
      const refunds = readRefundList(response.body);
      if (!refunds) throw unreadable("refund list", response);
      return refunds;
    },

    async verifyCallback({ headers, rawBody }) {
      if (
        !verifySignature(config.webhookSecret, headers.get("xpay-signature"), rawBody, nowSeconds())
      ) {
        return null;
      }
      const event = readEvent(JSON.parse(rawBody));
      // A live event against a test key (or the reverse) is refused like a bad signature.
      return event.livemode === config.livemode ? event : null;
    },
  };
}
