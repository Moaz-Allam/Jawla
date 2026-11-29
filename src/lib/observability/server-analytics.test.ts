import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0010 AC-6 (spec 0004 AC-33): server events go under the visitor's anonymous id when known,
// else the booking id with person processing off; personal data is scrubbed; a PostHog failure never
// throws; without a token and host nothing is sent.

vi.mock("server-only", () => ({}));
const captureImmediate = vi.fn<(message: unknown) => Promise<void>>(async () => {});
const PostHog = vi.fn(function PostHog() {
  return { captureImmediate };
});
vi.mock("posthog-node", () => ({ PostHog }));
vi.mock("./logger", () => ({ logger: { warn: vi.fn() } }));

async function load(env: { token?: string; host?: string }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", env.token ?? "");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", env.host ?? "");
  return (await import("./server-analytics")).captureServerEvent;
}

describe("captureServerEvent", () => {
  beforeEach(() => {
    captureImmediate.mockClear();
    PostHog.mockClear();
  });

  it("uses the visitor's anonymous id when the booking has one", async () => {
    const capture = await load({ token: "phc_test", host: "https://us.i.posthog.com" });
    await capture(
      "booking_confirmed",
      { analyticsId: "ph-anon-1", bookingId: "b-1" },
      { booking_reference: "BK-7KQ2MX" },
    );
    expect(captureImmediate).toHaveBeenCalledWith({
      distinctId: "ph-anon-1",
      event: "booking_confirmed",
      properties: { booking_reference: "BK-7KQ2MX" },
    });
  });

  it("falls back to the booking id with person processing off", async () => {
    const capture = await load({ token: "phc_test", host: "https://us.i.posthog.com" });
    await capture("payment_succeeded", { analyticsId: null, bookingId: "b-2" });
    expect(captureImmediate).toHaveBeenCalledWith({
      distinctId: "b-2",
      event: "payment_succeeded",
      properties: { $process_person_profile: false },
    });
  });

  it("scrubs personal data from properties", async () => {
    const capture = await load({ token: "phc_test", host: "https://us.i.posthog.com" });
    await capture(
      "cancellation_requested",
      { analyticsId: "ph-1", bookingId: "b-3" },
      { initiator: "customer", note: "mona@example.com" },
    );
    expect(JSON.stringify(captureImmediate.mock.calls)).not.toContain("mona@example.com");
  });

  it("never throws when PostHog fails", async () => {
    const capture = await load({ token: "phc_test", host: "https://us.i.posthog.com" });
    captureImmediate.mockRejectedValueOnce(new Error("down"));
    await expect(
      capture("booking_confirmed", { analyticsId: null, bookingId: "b-4" }),
    ).resolves.toBeUndefined();
  });

  it("sends nothing without a host (the e2e build) or a token", async () => {
    await (
      await load({ token: "phc_e2e_local_only" })
    )("booking_confirmed", {
      analyticsId: null,
      bookingId: "b-5",
    });
    await (
      await load({ host: "https://us.i.posthog.com" })
    )("booking_confirmed", {
      analyticsId: null,
      bookingId: "b-6",
    });
    expect(PostHog).not.toHaveBeenCalled();
    expect(captureImmediate).not.toHaveBeenCalled();
  });
});
