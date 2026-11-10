import "server-only";
import { platform } from "@/config/platform";
import { raiseAlert } from "@/lib/observability/alerts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { type DisplayCurrency, isDisplayCurrency, ratesFresh } from "./convert";
import { type FeedResult, fetchFeed } from "./feed";

// Stored rates (spec 0005 slice 06b): one anonymous read for pages, and the hourly refresh behind
// `/api/cron/refresh-rates`. Only the refresh uses the secret key, only for `api.apply_fx_rates`
// (AC-26); no visitor request writes rates or starts a fetch.

export type StoredRate = {
  rateE10: bigint;
  sourceUpdatedAt: string;
  sourceNextUpdateAt: string;
};

export type StoredRates = Partial<Record<DisplayCurrency, StoredRate>>;

/** Every stored rate, read anonymously (the table is public). An error is thrown to the caller. */
export async function readStoredRates(client = createPublicClient()): Promise<StoredRates> {
  const { data, error } = await client
    .from("fx_rates")
    .select("currency, per_egp_e10, source_updated_at, source_next_update_at");
  if (error) throw new Error(`readStoredRates failed (${error.code ?? "unknown"}).`);
  const rates: StoredRates = {};
  for (const row of data ?? []) {
    if (!isDisplayCurrency(row.currency)) continue;
    rates[row.currency] = {
      rateE10: BigInt(row.per_egp_e10),
      sourceUpdatedAt: row.source_updated_at,
      sourceNextUpdateAt: row.source_next_update_at,
    };
  }
  return rates;
}

/** AC-22: a fetch is due when a configured currency has no rate or the feed's next update passed. */
export function refreshDue(rates: StoredRates, now: Date = new Date()): boolean {
  return platform.displayCurrencies.some((code) => {
    const rate = rates[code];
    return !rate || Date.parse(rate.sourceNextUpdateAt) <= now.getTime();
  });
}

/** The oldest feed update time among the stored rates, or null when any is missing. */
function oldestUpdate(rates: StoredRates): string | null {
  let oldest: string | null = null;
  for (const code of platform.displayCurrencies) {
    const rate = rates[code];
    if (!rate) return null;
    if (oldest === null || Date.parse(rate.sourceUpdatedAt) < Date.parse(oldest)) {
      oldest = rate.sourceUpdatedAt;
    }
  }
  return oldest;
}

export type RefreshSummary =
  | { due: false }
  | { due: true; outcome: "applied" | "ignored" }
  | { due: true; outcome: "failed"; reason: string };

export type RefreshDeps = {
  now?: Date;
  read?: () => Promise<StoredRates>;
  fetchFeed?: () => Promise<FeedResult>;
  apply?: (input: {
    rates: Record<DisplayCurrency, number>;
    sourceUpdatedAt: string;
    sourceNextUpdateAt: string;
  }) => Promise<{ outcome: "applied" | "ignored" } | { error: string }>;
  alert?: typeof raiseAlert;
};

async function applyWithSecretKey(input: {
  rates: Record<DisplayCurrency, number>;
  sourceUpdatedAt: string;
  sourceNextUpdateAt: string;
}): Promise<{ outcome: "applied" | "ignored" } | { error: string }> {
  const { data, error } = await createAdminClient().schema("api").rpc("apply_fx_rates", {
    p_rates: input.rates,
    p_source_updated_at: input.sourceUpdatedAt,
    p_source_next_update_at: input.sourceNextUpdateAt,
  });
  if (error) return { error: error.message || error.code || "unknown" };
  return data === "applied" ? { outcome: "applied" } : { outcome: "ignored" };
}

/**
 * AC-22, AC-23: fetch and store new rates when due. Any failure keeps the stored rates and warns in
 * Sentry; once the stored rates are older than `ratesMaxAgeDays`, each failure is an error instead.
 */
export async function refreshRates(deps: RefreshDeps = {}): Promise<RefreshSummary> {
  const now = deps.now ?? new Date();
  const alert = deps.alert ?? raiseAlert;
  const stored = await (deps.read ?? readStoredRates)();
  if (!refreshDue(stored, now)) return { due: false };

  const fail = (reason: string): RefreshSummary => {
    const oldest = oldestUpdate(stored);
    const stale = oldest === null || !ratesFresh(oldest, now);
    alert(
      stale
        ? "Rates refresh failed and estimates are hidden (rates missing or older than the limit)"
        : "Rates refresh failed; the stored rates stay in use",
      { reason },
      stale ? "error" : "warning",
    );
    return { due: true, outcome: "failed", reason };
  };

  const feed = await (deps.fetchFeed ?? fetchFeed)();
  if (!feed.ok) return fail(feed.reason);

  const result = await (deps.apply ?? applyWithSecretKey)(feed.answer);
  if ("error" in result) return fail(`apply_${result.error}`);
  // AC-22: an answer that is not newer than the stored one changes nothing and is reported, so a feed
  // stuck on an old time still alerts (and errors once the stored rates are past the age limit).
  if (result.outcome === "ignored") return fail("not_newer");
  return { due: true, outcome: "applied" };
}
