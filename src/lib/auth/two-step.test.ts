import { describe, expect, it } from "vitest";
import {
  isSixDigitCode,
  mapTwoStepError,
  normalizeCode,
  qrImageSource,
  setupFriendlyName,
} from "./two-step";

describe("two step code checks (spec 0011 AC-5)", () => {
  it("accepts exactly 6 digits, spaces removed first", () => {
    expect(isSixDigitCode(normalizeCode("123 456"))).toBe(true);
    expect(isSixDigitCode(normalizeCode(" 000000 "))).toBe(true);
    for (const bad of ["", "12345", "1234567", "12345a", "١٢٣٤٥٦", "12-456", "+12345"]) {
      expect(isSixDigitCode(normalizeCode(bad))).toBe(false);
    }
  });
});

describe("mapTwoStepError (spec 0011 AC-3, AC-5)", () => {
  it("maps wrong and expired codes to one message", () => {
    expect(mapTwoStepError({ code: "mfa_verification_failed", status: 422 }, "code")).toBe(
      "invalid_code",
    );
    expect(mapTwoStepError({ code: "mfa_challenge_expired" }, "setup")).toBe("invalid_code");
  });

  it("maps the rate limit", () => {
    expect(mapTwoStepError({ code: "over_request_rate_limit", status: 429 }, "code")).toBe(
      "rate_limited",
    );
    expect(mapTwoStepError({ status: 429 }, "setup")).toBe("rate_limited");
  });

  it("treats a missing factor as a replaced setup, and anything else as unexpected", () => {
    expect(mapTwoStepError({ code: "mfa_factor_not_found" }, "setup")).toBe("replaced");
    expect(mapTwoStepError({ code: "mfa_factor_not_found" }, "code")).toBe("unexpected");
    expect(mapTwoStepError({ code: "insufficient_aal" }, "setup")).toBe("unexpected");
    expect(mapTwoStepError({}, "code")).toBe("unexpected");
  });
});

describe("setup helpers (spec 0011 AC-3)", () => {
  it("names each attempt uniquely", () => {
    expect(setupFriendlyName("Leal", new Date("2026-11-29T10:00:00.000Z"))).toBe(
      "Leal admin 2026-11-29T10:00:00.000Z",
    );
  });

  it("encodes the QR SVG into an image source and refuses anything else", () => {
    const source = qrImageSource('data:image/svg+xml;utf-8,<svg xmlns="x"><path d="M0 0"/></svg>');
    expect(source.startsWith("data:image/svg+xml;charset=utf-8,%3Csvg")).toBe(true);
    expect(source).not.toContain("<");
    expect(() => qrImageSource("data:image/svg+xml;utf-8,<script>x</script>")).toThrow();
  });
});
