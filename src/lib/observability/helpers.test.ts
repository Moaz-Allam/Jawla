import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0001 AC-21: the logger and analytics helpers themselves strip PII before anything leaves.

const emitted: { body: unknown; attributes: unknown }[] = [];
vi.mock("./otel", () => ({
  getLogProvider: () => ({
    getLogger: () => ({
      emit: (record: { body: unknown; attributes: unknown }) => emitted.push(record),
    }),
    forceFlush: async () => {},
  }),
}));

const captured: { event: string; properties: unknown }[] = [];
vi.mock("posthog-js", () => ({
  default: {
    __loaded: true,
    capture: (event: string, properties: unknown) => captured.push({ event, properties }),
  },
}));

beforeEach(() => {
  emitted.length = 0;
  captured.length = 0;
});

describe("logger", () => {
  it("scrubs PII from attributes and the message", async () => {
    const { logger } = await import("./logger");
    logger.error("Payment failed for mona@example.com", {
      bookingReference: "BK-00231",
      customerEmail: "mona@example.com",
      phoneNumber: "+201001234567",
    });
    expect(emitted).toEqual([
      expect.objectContaining({
        severityText: "ERROR",
        body: "[redacted]",
        attributes: { bookingReference: "BK-00231" },
      }),
    ]);
  });
});

describe("track", () => {
  it("scrubs PII from event properties", async () => {
    const { track } = await import("./analytics");
    track("checkout_started", { tripSlug: "siwa-3-days", travelers: 2, leadTravelerName: "Mona" });
    expect(captured).toEqual([
      { event: "checkout_started", properties: { tripSlug: "siwa-3-days", travelers: 2 } },
    ]);
  });
});
