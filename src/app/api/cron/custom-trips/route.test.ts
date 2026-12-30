import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Spec 0033 AC-10: only the hourly job, with the bearer secret, can start the file cleanup.

vi.mock("server-only", () => ({}));
const removeCustomOfferFiles = vi.fn(async () => undefined);
vi.mock("@/lib/media/server", () => ({ removeCustomOfferFiles }));
vi.mock("@/lib/bookings/payment-flow", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const { POST } = await import("./route");

const SECRET = "a-test-cron-secret-of-enough-length";
const call = (headers: Record<string, string>) =>
  POST(new Request("http://localhost/api/cron/custom-trips", { method: "POST", headers }));

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  vi.clearAllMocks();
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

it("answers 401 without the bearer and deletes nothing", async () => {
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: SECRET }]) {
    const response = await call(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(removeCustomOfferFiles).not.toHaveBeenCalled();
});

it("deletes the files that left the offers", async () => {
  expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(200);
  expect(removeCustomOfferFiles).toHaveBeenCalledTimes(1);
});
