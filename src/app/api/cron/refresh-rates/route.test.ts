import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const refreshRates = vi.fn();
vi.mock("@/lib/fx/rates", () => ({ refreshRates: () => refreshRates() }));
vi.mock("@/lib/bookings/recheck", async () => {
  const { timingSafeEqual } = await import("node:crypto");
  return {
    cronSecret: () => process.env.CRON_SECRET ?? null,
    cronAuthorized: (header: string | null, secret: string | null) => {
      if (!secret || !header?.startsWith("Bearer ")) return false;
      const given = Buffer.from(header.slice(7));
      const expected = Buffer.from(secret);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
});

// Spec 0005 AC-22: only the hourly job, with the bearer secret, can start a refresh.

const SECRET = "a-test-cron-secret-of-enough-length";
const URL_ = "http://localhost/api/cron/refresh-rates";

describe("POST /api/cron/refresh-rates", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    refreshRates.mockReset().mockResolvedValue({ due: false });
  });
  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("answers 401 without the bearer, with a wrong one, and never refreshes", async () => {
    const { POST } = await import("./route");
    const cases: Record<string, string>[] = [
      {},
      { authorization: "Bearer wrong" },
      { authorization: SECRET },
    ];
    for (const headers of cases) {
      const response = await POST(new Request(URL_, { method: "POST", headers }));
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(refreshRates).not.toHaveBeenCalled();
  });

  it("refreshes with the right bearer and returns the summary", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request(URL_, { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ due: false });
    expect(refreshRates).toHaveBeenCalledTimes(1);
  });
});
