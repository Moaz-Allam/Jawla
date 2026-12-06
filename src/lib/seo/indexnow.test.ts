import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn, error: vi.fn(), info: vi.fn() } }));

const { INDEXNOW_KEY_PATH, indexNowKey, indexNowRequest, sendIndexNow, shouldPing } =
  await import("./indexnow");

// Spec 0018 AC-14 to AC-16: the key, the request, when a ping goes out, and that a ping never throws
// or delays the action and never logs the key.

const KEY = "0123456789abcdef0123456789abcdef";
const base = new URL("https://leal.world");

describe("indexNowKey (AC-14)", () => {
  it("accepts 8 to 128 letters, digits, or hyphens", () => {
    expect(indexNowKey({ INDEXNOW_KEY: KEY })).toBe(KEY);
    expect(indexNowKey({ INDEXNOW_KEY: "abcd-1234" })).toBe("abcd-1234");
    expect(indexNowKey({ INDEXNOW_KEY: "a".repeat(128) })).toBe("a".repeat(128));
  });

  it("refuses a missing, short, long, or malformed key", () => {
    expect(indexNowKey({})).toBeNull();
    expect(indexNowKey({ INDEXNOW_KEY: "" })).toBeNull();
    expect(indexNowKey({ INDEXNOW_KEY: "short" })).toBeNull();
    expect(indexNowKey({ INDEXNOW_KEY: "a".repeat(129) })).toBeNull();
    expect(indexNowKey({ INDEXNOW_KEY: "has space in it" })).toBeNull();
    expect(indexNowKey({ INDEXNOW_KEY: "../../etc/passwd" })).toBeNull();
  });
});

describe("shouldPing (AC-15)", () => {
  it("pings only from production with a valid key", () => {
    expect(shouldPing({ VERCEL_ENV: "production", INDEXNOW_KEY: KEY })).toBe(true);
    expect(shouldPing({ VERCEL_ENV: "preview", INDEXNOW_KEY: KEY })).toBe(false);
    expect(shouldPing({ INDEXNOW_KEY: KEY })).toBe(false);
    expect(shouldPing({ VERCEL_ENV: "production" })).toBe(false);
    expect(shouldPing({ VERCEL_ENV: "production", INDEXNOW_KEY: "bad key" })).toBe(false);
  });
});

describe("indexNowRequest (AC-15)", () => {
  it("lists each path in both languages on leal.world, once, with the key file location", () => {
    expect(
      indexNowRequest(["/trips/luxor-day", "/destinations/luxor", "/trips/luxor-day"], KEY, base),
    ).toEqual({
      host: "leal.world",
      key: KEY,
      keyLocation: `https://leal.world${INDEXNOW_KEY_PATH}`,
      urlList: [
        "https://leal.world/trips/luxor-day",
        "https://leal.world/ar/trips/luxor-day",
        "https://leal.world/destinations/luxor",
        "https://leal.world/ar/destinations/luxor",
      ],
    });
  });

  it("serves the key at /indexnow-key.txt", () => {
    expect(INDEXNOW_KEY_PATH).toBe("/indexnow-key.txt");
  });
});

describe("sendIndexNow (AC-16)", () => {
  const env = { VERCEL_ENV: "production", INDEXNOW_KEY: KEY };

  it("posts the request as JSON to the IndexNow endpoint", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    await sendIndexNow(["/trips/a"], { env, base, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.indexnow.org/indexnow");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json; charset=utf-8" });
    expect(JSON.parse(String(init.body))).toMatchObject({
      host: "leal.world",
      urlList: ["https://leal.world/trips/a", "https://leal.world/ar/trips/a"],
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends nothing off production, without a key, or with no paths", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await sendIndexNow(["/trips/a"], { env: { INDEXNOW_KEY: KEY }, base, fetchImpl });
    await sendIndexNow(["/trips/a"], { env: { VERCEL_ENV: "production" }, base, fetchImpl });
    await sendIndexNow([], { env, base, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("logs a refused ping without the key and never throws", async () => {
    warn.mockClear();
    const fetchImpl = vi.fn(async () => new Response("Forbidden", { status: 403 }));
    await expect(sendIndexNow(["/trips/a"], { env, base, fetchImpl })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
    expect(JSON.stringify(warn.mock.calls)).toContain("403");
  });

  it("never throws on a malformed site address either (security review 0018)", async () => {
    warn.mockClear();
    const saved = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "not a host";
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    try {
      await expect(sendIndexNow(["/trips/a"], { env, fetchImpl })).resolves.toBeUndefined();
    } finally {
      if (saved === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      else process.env.VERCEL_PROJECT_PRODUCTION_URL = saved;
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
  });

  it("swallows a network error or timeout, logging it without the key", async () => {
    warn.mockClear();
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    await expect(sendIndexNow(["/trips/a"], { env, base, fetchImpl })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
  });
});
