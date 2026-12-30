import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Spec 0033 AC-10, AC-22, AC-23: only the hourly job, with the bearer secret, starts emails and the cleanup.

vi.mock("server-only", () => ({}));
const removeCustomOfferFiles = vi.fn(async () => undefined);
vi.mock("@/lib/media/server", () => ({ removeCustomOfferFiles }));
const emailWhatIsDue = vi.fn(async () => ({ agencies: 2, travelers: 1 }));
vi.mock("@/lib/custom-trips/emails", () => ({ emailWhatIsDue }));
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

it("answers 401 without the bearer and does nothing", async () => {
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: SECRET }]) {
    const response = await call(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(removeCustomOfferFiles).not.toHaveBeenCalled();
  expect(emailWhatIsDue).not.toHaveBeenCalled();
});

it("sends what is due, then deletes the files that left the offers", async () => {
  const response = await call({ authorization: `Bearer ${SECRET}` });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, emails: { agencies: 2, travelers: 1 } });
  expect(removeCustomOfferFiles).toHaveBeenCalledTimes(1);
});
