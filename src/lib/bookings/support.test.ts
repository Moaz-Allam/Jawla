import { describe, expect, it } from "vitest";
import { tripPageAddress, whatsAppSupportUrl } from "./support";

// Spec 0004 AC-31: the support link carries the booking reference and only our own number.
describe("whatsAppSupportUrl", () => {
  it("opens WhatsApp to our number with the message prefilled", () => {
    expect(whatsAppSupportUrl("+20 100 123 4567", "Hi, I need help with booking BK-7KQ2MX.")).toBe(
      "https://wa.me/201001234567?text=Hi%2C%20I%20need%20help%20with%20booking%20BK-7KQ2MX.",
    );
  });

  it("encodes Arabic text", () => {
    const url = whatsAppSupportUrl("201001234567", "مرحبًا BK-7KQ2MX");
    expect(url?.startsWith("https://wa.me/201001234567?text=%D9%85")).toBe(true);
  });

  it("is null without a usable number", () => {
    expect(whatsAppSupportUrl(undefined, "x")).toBeNull();
    expect(whatsAppSupportUrl("", "x")).toBeNull();
    expect(whatsAppSupportUrl("0100123456", "x")).toBeNull();
    expect(whatsAppSupportUrl("12345", "x")).toBeNull();
  });
});

// Spec 0010 AC-1: the trip page support message names the trip's own public address.
describe("tripPageAddress", () => {
  it("is unprefixed for English", () => {
    expect(tripPageAddress("https://leal.world", "dahab-snorkel", "en")).toBe(
      "https://leal.world/trips/dahab-snorkel",
    );
  });

  it("is /ar prefixed for Arabic", () => {
    expect(tripPageAddress("https://leal.world", "dahab-snorkel", "ar")).toBe(
      "https://leal.world/ar/trips/dahab-snorkel",
    );
  });
});
