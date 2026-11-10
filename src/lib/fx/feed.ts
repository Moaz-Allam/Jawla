import "server-only";
import { platform } from "@/config/platform";
import type { DisplayCurrency } from "./convert";

// The rates feed (spec 0005 AC-22): ExchangeRate-API Open Access, no key. One GET with a 5 second
// timeout and nothing of ours attached (no cookie, no tourist data). The answer is parsed strictly;
// anything unexpected is a failure that keeps the stored rates.

export const FEED_URL = "https://open.er-api.com/v6/latest/EGP";
export const FEED_TIMEOUT_MS = 5_000;

export type FeedAnswer = {
  /** Integer rates: units per 1 EGP times 10^10. */
  rates: Record<DisplayCurrency, number>;
  sourceUpdatedAt: string;
  sourceNextUpdateAt: string;
};

export type FeedResult = { ok: true; answer: FeedAnswer } | { ok: false; reason: string };

/** Parses the feed's JSON; every configured currency needs a finite rate above 0. */
export function parseFeed(body: unknown): FeedResult {
  if (typeof body !== "object" || body === null) return { ok: false, reason: "not_json_object" };
  const data = body as Record<string, unknown>;
  if (data.result !== "success") return { ok: false, reason: "result_not_success" };
  if (data.base_code !== "EGP") return { ok: false, reason: "wrong_base" };
  const last = data.time_last_update_unix;
  const next = data.time_next_update_unix;
  if (typeof last !== "number" || !Number.isFinite(last) || last <= 0) {
    return { ok: false, reason: "bad_update_time" };
  }
  if (typeof next !== "number" || !Number.isFinite(next) || next <= 0) {
    return { ok: false, reason: "bad_next_update_time" };
  }
  const raw = data.rates;
  if (typeof raw !== "object" || raw === null) return { ok: false, reason: "no_rates" };
  const rates = {} as Record<DisplayCurrency, number>;
  for (const code of platform.displayCurrencies) {
    const value = (raw as Record<string, unknown>)[code];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      return { ok: false, reason: `bad_rate_${code}` };
    }
    const scaled = Math.round(value * 1e10);
    if (!Number.isSafeInteger(scaled) || scaled <= 0)
      return { ok: false, reason: `bad_rate_${code}` };
    rates[code] = scaled;
  }
  return {
    ok: true,
    answer: {
      rates,
      sourceUpdatedAt: new Date(last * 1000).toISOString(),
      sourceNextUpdateAt: new Date(next * 1000).toISOString(),
    },
  };
}

/** GET the feed. A timeout, a network error, a non 200 (429 included), or bad JSON is a failure. */
export async function fetchFeed(fetcher: typeof fetch = fetch): Promise<FeedResult> {
  let response: Response;
  try {
    response = await fetcher(FEED_URL, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    return { ok: false, reason: name === "TimeoutError" ? "timeout" : "network_error" };
  }
  if (response.status !== 200) return { ok: false, reason: `http_${response.status}` };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: "bad_json" };
  }
  return parseFeed(body);
}
