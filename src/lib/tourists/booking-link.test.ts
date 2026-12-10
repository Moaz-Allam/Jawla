import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  bookingLinkExpired,
  bookingLinkHours,
  bookingLinkLifetimeSeconds,
  bookingLinkMatches,
  bookingLinkToken,
  bookingSignInCookieName,
  bookingSignInUrl,
  parseBookingLinkToken,
} = await import("./booking-link");

// Spec 0020 AC-1, AC-3: the confirmation email's sign in token is `<expiry>.<HMAC>`, good only for
// the booking and lead email it was made for, until its expiry, and only with our secret.

const SECRET = "a-test-secret-that-is-long-enough-1234567890";
const SUBJECT = {
  bookingId: "b0000000-0000-4000-8000-000000000001",
  leadEmail: "mona@example.com",
};
const NOW = new Date("2026-12-10T12:00:00Z");

function parsed(token: string) {
  const value = parseBookingLinkToken(token);
  if (!value) throw new Error("Token did not parse.");
  return value;
}

describe("booking sign in token", () => {
  it("lasts the configured hours, clamped to 1 to 24, which the email states too", () => {
    expect(bookingLinkHours(0)).toBe(1);
    expect(bookingLinkHours(48)).toBe(24);
    expect(bookingLinkHours(3)).toBe(3);
    expect(bookingLinkLifetimeSeconds(1)).toBe(3600);
    expect(bookingLinkLifetimeSeconds(0)).toBe(3600);
    expect(bookingLinkLifetimeSeconds(48)).toBe(24 * 3600);
    expect(bookingLinkLifetimeSeconds(2.9)).toBe(2 * 3600);
  });

  it("carries its expiry and matches only its own booking, email, and secret", () => {
    const token = bookingLinkToken(SUBJECT, NOW, SECRET);
    expect(token).toMatch(/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    const value = parsed(token);
    expect(value.expiresAt).toBe(NOW.getTime() / 1000 + bookingLinkLifetimeSeconds());
    expect(token).not.toContain(SUBJECT.bookingId);
    expect(token).not.toContain("mona");

    expect(bookingLinkMatches(SUBJECT, value, SECRET)).toBe(true);
    // The email's case does not matter (checkout stores it lowercased anyway).
    expect(bookingLinkMatches({ ...SUBJECT, leadEmail: "Mona@Example.com" }, value, SECRET)).toBe(
      true,
    );
    expect(bookingLinkMatches({ ...SUBJECT, leadEmail: "omar@example.com" }, value, SECRET)).toBe(
      false,
    );
    expect(
      bookingLinkMatches(
        { ...SUBJECT, bookingId: "b0000000-0000-4000-8000-000000000002" },
        value,
        SECRET,
      ),
    ).toBe(false);
    expect(bookingLinkMatches(SUBJECT, value, `${SECRET}-other`)).toBe(false);
  });

  it("refuses a changed expiry, since the expiry is signed", () => {
    const value = parsed(bookingLinkToken(SUBJECT, NOW, SECRET));
    expect(
      bookingLinkMatches(SUBJECT, { ...value, expiresAt: value.expiresAt + 3600 }, SECRET),
    ).toBe(false);
  });

  it("expires at its expiry", () => {
    const value = parsed(bookingLinkToken(SUBJECT, NOW, SECRET));
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    const lifetime = bookingLinkLifetimeSeconds();
    expect(bookingLinkExpired(value, at(lifetime - 1))).toBe(false);
    expect(bookingLinkExpired(value, at(lifetime))).toBe(true);
  });

  it("parses only the exact shape", () => {
    const token = bookingLinkToken(SUBJECT, NOW, SECRET);
    for (const bad of [
      null,
      undefined,
      42,
      "",
      token.slice(1),
      `${token}x`,
      token.replace(".", ":"),
      `${token.split(".")[0]}.${"a".repeat(42)}`,
      ` ${token}`,
      [token],
    ]) {
      expect(parseBookingLinkToken(bad)).toBeNull();
    }
  });

  it("names one cookie per booking, host only on deployments", () => {
    expect(bookingSignInCookieName("BK-ABC123", {})).toBe("leal_bsi_BK-ABC123");
    expect(bookingSignInCookieName("BK-ABC123", { VERCEL_ENV: "production" })).toBe(
      "__Host-leal_bsi_BK-ABC123",
    );
  });

  it("builds the email's URL on our own origin, in the booking's language", () => {
    const url = new URL(
      bookingSignInUrl({ ...SUBJECT, reference: "BK-ABC123", locale: "ar" }, NOW),
    );
    expect(url.pathname).toBe("/ar/bookings/BK-ABC123/sign-in/open");
    expect(url.searchParams.get("token")).toMatch(/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(url.search).not.toContain("mona");
    expect(
      new URL(bookingSignInUrl({ ...SUBJECT, reference: "BK-ABC123", locale: "en" }, NOW)).pathname,
    ).toBe("/bookings/BK-ABC123/sign-in/open");
  });
});
