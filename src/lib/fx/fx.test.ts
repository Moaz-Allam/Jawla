import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";
import { parseListingParams } from "@/lib/discovery/params";
import {
  convertPiasters,
  formatUnits,
  parseChosenCurrency,
  piasterBounds,
  ratesFresh,
  unitsToEgp,
} from "./convert";
import { FEED_URL, fetchFeed, parseFeed } from "./feed";
import { priceFilter } from "./filter";
import { refreshDue, refreshRates, type StoredRates } from "./rates";
import { safeNextPath, safeReturnPath } from "./return-path";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: vi.fn() }));
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert: vi.fn() }));

// Spec 0005 slice 06b: the display currency maths, the feed, the refresh, and the filter.

const RATE_0_019 = 190_000_000n; // 0.019 units per EGP
const NOW = new Date("2026-11-10T12:00:00Z");

describe("conversion (AC-21)", () => {
  it("rounds half up by integer arithmetic: EGP 1,500 at 0.019 is 28.5, shown as 29", () => {
    expect(convertPiasters(150_000, RATE_0_019)).toBe(29);
    expect(convertPiasters(149_900, RATE_0_019)).toBe(28); // 28.481
    expect(convertPiasters(100, RATE_0_019)).toBe(0); // under 1 unit
  });

  it("turns a budget in units back into whole EGP, rounded half up (spec 0032)", () => {
    expect(unitsToEgp(300, RATE_0_019)).toBe(15_789); // 15,789.47
    expect(unitsToEgp(19, RATE_0_019)).toBe(1000);
    expect(() => unitsToEgp(1.5, RATE_0_019)).toThrow(RangeError);
  });

  it("formats with the currency code and Western digits in both languages", () => {
    expect(formatUnits(29, "USD", "en").replace(/\s/g, " ")).toBe("USD 29");
    expect(formatUnits(1234, "EUR", "ar")).toMatch(/1,234/);
    expect(formatUnits(1234, "EUR", "ar")).toMatch(/EUR/);
  });
});

describe("filter bounds (AC-24)", () => {
  it("includes a trip shown as about USD 29 for a minimum of 29 and excludes it for 30", () => {
    const at29 = piasterBounds(29, null, RATE_0_019);
    const at30 = piasterBounds(30, null, RATE_0_019);
    expect(150_000 >= (at29.min ?? 0)).toBe(true);
    expect(150_000 >= (at30.min ?? 0)).toBe(false);
  });

  it("matches the card's rounding exactly at every edge", () => {
    for (let units = 1; units <= 60; units += 1) {
      const { min, max } = piasterBounds(units, units, RATE_0_019);
      expect(convertPiasters(min ?? 0, RATE_0_019)).toBe(units);
      expect(convertPiasters(max ?? 0, RATE_0_019)).toBe(units);
      expect(convertPiasters((min ?? 0) - 1, RATE_0_019)).toBe(units - 1);
      expect(convertPiasters((max ?? 0) + 1, RATE_0_019)).toBe(units + 1);
    }
  });

  it("keeps a minimum of 0 at 0 and leaves open sides open", () => {
    expect(piasterBounds(0, null, RATE_0_019)).toEqual({ min: 0, max: null });
    expect(piasterBounds(null, null, RATE_0_019)).toEqual({ min: null, max: null });
  });
});

describe("freshness (AC-23)", () => {
  it("counts rates up to 3 days old as fresh", () => {
    expect(ratesFresh("2026-11-07T12:00:00Z", NOW)).toBe(true);
    expect(ratesFresh("2026-11-07T11:59:59Z", NOW)).toBe(false);
    expect(ratesFresh("not a date", NOW)).toBe(false);
  });
});

describe("the chosen currency (AC-20)", () => {
  it("accepts only the configured codes, anything else is EGP", () => {
    expect(parseChosenCurrency("USD")).toBe("USD");
    expect(parseChosenCurrency("usd")).toBe("EGP");
    expect(parseChosenCurrency("JPY")).toBe("JPY");
    expect(parseChosenCurrency("XYZ")).toBe("EGP");
    expect(parseChosenCurrency(undefined)).toBe("EGP");
  });

  it("matches the database allowlist of fx_rates.currency (its newest definition)", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    const sql = readdirSync(dir)
      .sort()
      .map((name) => readFileSync(join(dir, name), "utf8"))
      .filter((text) => /fx_rates_currency check/.test(text))
      .at(-1);
    const allowed = /fx_rates_currency check \(currency in \(([^)]*)\)/.exec(sql ?? "")?.[1] ?? "";
    expect(
      allowed
        .split(",")
        .map((code) => code.trim().replace(/'/g, ""))
        .sort(),
    ).toEqual([...platform.displayCurrencies].sort());
  });

  it("matches the sample rates db:seed sends (the database refuses any other set)", () => {
    const seed = readFileSync(join(process.cwd(), "scripts", "db-seed.mjs"), "utf8");
    const block = /const SAMPLE_RATES = \{([^}]*)\}/.exec(seed)?.[1] ?? "";
    const codes = [...block.matchAll(/^\s*([A-Z]{3}):/gm)].map((match) => match[1]);
    expect(codes.sort()).toEqual([...platform.displayCurrencies].sort());
  });
});

describe("return path (AC-20)", () => {
  it("goes back to a same site path without the price filter", () => {
    expect(safeReturnPath("/trips?q=nile&min=10&max=90&cur=USD&page=2", "/")).toBe("/trips?q=nile");
    expect(safeReturnPath("/ar/destinations/dahab", "/ar")).toBe("/ar/destinations/dahab");
  });

  it("refuses other sites and odd values", () => {
    expect(safeReturnPath("//evil.example/x", "/")).toBe("/");
    expect(safeReturnPath("/\\evil.example", "/")).toBe("/");
    expect(safeReturnPath("https://evil.example/", "/ar")).toBe("/ar");
    expect(safeReturnPath("trips", "/")).toBe("/");
    expect(safeReturnPath(null, "/")).toBe("/");
  });

  it("refuses paths that only become another site after the URL parser resolves them", () => {
    for (const raw of [
      "/a/..//evil.com",
      "/.//evil.com",
      "/%2e%2e//evil.com",
      "/\t/evil.com",
      "/x\\evil.com",
      "/trips\nLocation: //evil.com",
    ]) {
      expect(safeReturnPath(raw, "/fallback")).toBe("/fallback");
    }
    expect(safeReturnPath("/a/..//evil.com", "/ar")).toBe("/ar");
    expect(safeReturnPath("/%2e%2e//evil.com", "/ar")).toBe("/ar");
  });
});

const GOOD_FEED = {
  result: "success",
  base_code: "EGP",
  time_last_update_unix: 1_762_732_800,
  time_next_update_unix: 1_762_819_200,
  rates: {
    EGP: 1,
    ...Object.fromEntries(platform.displayCurrencies.map((code) => [code, 0.05])),
    USD: 0.019047,
    EUR: 0.0175,
    GBP: 0.015,
  } as Record<string, number>,
};

describe("next path after sign in (spec 0016 AC-3)", () => {
  it("keeps a same-site path with its whole query", () => {
    expect(safeNextPath("/ar/trips/blue-hole?min=100&max=900&cur=USD", "/bookings")).toBe(
      "/ar/trips/blue-hole?min=100&max=900&cur=USD",
    );
    expect(safeNextPath("/account", "/bookings")).toBe("/account");
  });

  it("refuses anything that could leave the site", () => {
    for (const raw of [
      "//evil.com",
      "/\\evil.com",
      "https://evil.com",
      "/a/..//evil.com",
      "",
      null,
    ]) {
      expect(safeNextPath(raw, "/bookings")).toBe("/bookings");
    }
  });
});

describe("feed (AC-22)", () => {
  it("parses a good answer into integer rates and ISO times", () => {
    const result = parseFeed(GOOD_FEED);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.rates).toMatchObject({
      USD: 190_470_000,
      EUR: 175_000_000,
      GBP: 150_000_000,
      JPY: 500_000_000,
    });
    expect(Object.keys(result.answer.rates)).toHaveLength(platform.displayCurrencies.length);
    expect(result.answer.sourceUpdatedAt).toBe("2025-11-10T00:00:00.000Z");
  });

  it("refuses error results, the wrong base, a missing currency, and a zero rate", () => {
    expect(parseFeed({ ...GOOD_FEED, result: "error" })).toEqual({
      ok: false,
      reason: "result_not_success",
    });
    expect(parseFeed({ ...GOOD_FEED, base_code: "USD" }).ok).toBe(false);
    expect(parseFeed({ ...GOOD_FEED, rates: { USD: 0.019, EUR: 0.0175 } }).ok).toBe(false);
    expect(parseFeed({ ...GOOD_FEED, rates: { ...GOOD_FEED.rates, USD: 0 } }).ok).toBe(false);
    const withoutKrw = { ...GOOD_FEED.rates };
    delete withoutKrw.KRW;
    expect(parseFeed({ ...GOOD_FEED, rates: withoutKrw })).toEqual({
      ok: false,
      reason: "bad_rate_KRW",
    });
    expect(parseFeed("nope").ok).toBe(false);
  });

  it("sends a plain GET with no credentials and a timeout, and treats 429 as a failure", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 429 }));
    expect(await fetchFeed(fetcher)).toEqual({ ok: false, reason: "http_429" });
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(FEED_URL);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({ Accept: "application/json" });
  });

  it("reports a timeout", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    expect(await fetchFeed(vi.fn().mockRejectedValue(timeout))).toEqual({
      ok: false,
      reason: "timeout",
    });
  });
});

function stored(updatedAt: string, nextAt: string): StoredRates {
  const rate = (rateE10: bigint) => ({
    rateE10,
    sourceUpdatedAt: updatedAt,
    sourceNextUpdateAt: nextAt,
  });
  return {
    ...Object.fromEntries(platform.displayCurrencies.map((code) => [code, rate(500_000_000n)])),
    USD: rate(190_470_000n),
    EUR: rate(175_000_000n),
    GBP: rate(150_000_000n),
  } as StoredRates;
}

describe("refresh (AC-22, AC-23)", () => {
  it("is due when a currency is missing or the next update passed", () => {
    expect(refreshDue({}, NOW)).toBe(true);
    expect(refreshDue(stored("2026-11-10T00:00:00Z", "2026-11-11T00:00:00Z"), NOW)).toBe(false);
    expect(refreshDue(stored("2026-11-09T00:00:00Z", "2026-11-10T00:00:00Z"), NOW)).toBe(true);
  });

  it("answers due: false without fetching when not due", async () => {
    const fetchFeed = vi.fn();
    const summary = await refreshRates({
      now: NOW,
      read: async () => stored("2026-11-10T00:00:00Z", "2026-11-11T00:00:00Z"),
      fetchFeed,
    });
    expect(summary).toEqual({ due: false });
    expect(fetchFeed).not.toHaveBeenCalled();
  });

  it("stores a good answer", async () => {
    const apply = vi.fn().mockResolvedValue({ outcome: "applied" });
    const summary = await refreshRates({
      now: NOW,
      read: async () => ({}),
      fetchFeed: async () => parseFeed(GOOD_FEED),
      apply,
    });
    expect(summary).toEqual({ due: true, outcome: "applied" });
    expect(apply.mock.calls[0]?.[0].rates.USD).toBe(190_470_000);
  });

  it("keeps the old rates and warns on a failure while they are fresh", async () => {
    const alert = vi.fn();
    const summary = await refreshRates({
      now: NOW,
      read: async () => stored("2026-11-09T00:00:00Z", "2026-11-10T00:00:00Z"),
      fetchFeed: async () => ({ ok: false, reason: "http_429" }),
      alert,
    });
    expect(summary).toEqual({ due: true, outcome: "failed", reason: "http_429" });
    expect(alert).toHaveBeenCalledWith(expect.any(String), { reason: "http_429" }, "warning");
  });

  it("reports an answer that is not newer than the stored one (a feed stuck on an old time)", async () => {
    const alert = vi.fn();
    const summary = await refreshRates({
      now: NOW,
      read: async () => stored("2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"),
      fetchFeed: async () => parseFeed(GOOD_FEED),
      apply: async () => ({ outcome: "ignored" }),
      alert,
    });
    expect(summary).toEqual({ due: true, outcome: "failed", reason: "not_newer" });
    expect(alert).toHaveBeenCalledWith(expect.any(String), { reason: "not_newer" }, "error");
  });

  it("reports an error when the stored rates are older than the limit, or a jump is refused", async () => {
    const alert = vi.fn();
    const summary = await refreshRates({
      now: NOW,
      read: async () => stored("2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"),
      fetchFeed: async () => parseFeed(GOOD_FEED),
      apply: async () => ({ error: "rate_out_of_range" }),
      alert,
    });
    expect(summary).toEqual({ due: true, outcome: "failed", reason: "apply_rate_out_of_range" });
    expect(alert).toHaveBeenCalledWith(
      expect.any(String),
      { reason: "apply_rate_out_of_range" },
      "error",
    );
  });
});

describe("price filter in a display currency (AC-24)", () => {
  const fresh = { USD: { rateE10: RATE_0_019 } };

  it("reads min and max in the URL's cur", () => {
    const state = parseListingParams({ min: "29", cur: "USD" });
    const filter = priceFilter(state, fresh, "EGP");
    expect(filter.form).toEqual({ currency: "USD", rateE10: RATE_0_019 });
    expect(filter.bounds.min).toBeLessThanOrEqual(150_000);
    expect(filter.dropped).toBe(false);
  });

  it("drops the price filter when cur has no fresh rate", () => {
    const state = parseListingParams({ min: "29", max: "40", cur: "EUR" });
    const filter = priceFilter(state, fresh, "USD");
    expect(filter.dropped).toBe(true);
    expect(filter.state.min).toBeNull();
    expect(filter.bounds).toEqual({ min: null, max: null });
    expect(filter.form.currency).toBe("USD");
  });

  it("reads bounds without cur as EGP, and drops cur=EGP or cur without a bound", () => {
    expect(parseListingParams({ min: "300", cur: "EGP" }).cur).toBeNull();
    expect(parseListingParams({ cur: "USD" }).cur).toBeNull();
    const filter = priceFilter(parseListingParams({ min: "300" }), fresh, "USD");
    expect(filter.bounds.min).toBe(30_000);
    expect(filter.form.currency).toBe("EGP");
  });

  it("labels an empty form with the chosen currency when it has a fresh rate", () => {
    expect(priceFilter(parseListingParams({}), fresh, "USD").form.currency).toBe("USD");
    expect(priceFilter(parseListingParams({}), fresh, "GBP").form.currency).toBe("EGP");
  });
});
