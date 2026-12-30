import { describe, expect, it } from "vitest";
import { afterSignInPath, headerSignInNext, isAccountOnlyPath, signInPath } from "./paths";

// Spec 0016 AC-2 to AC-5: the sign in address, where sign in leads, and where sign out goes home.

describe("signInPath", () => {
  it("builds the page in the locale, with an encoded next", () => {
    expect(signInPath("en")).toBe("/sign-in");
    expect(signInPath("ar", "/ar/bookings")).toBe("/ar/sign-in?next=%2Far%2Fbookings");
    expect(signInPath("en", "/trips?q=dahab&min=300")).toBe(
      "/sign-in?next=%2Ftrips%3Fq%3Ddahab%26min%3D300",
    );
  });
});

describe("afterSignInPath (AC-3)", () => {
  it("keeps a safe same-site path, query included", () => {
    expect(afterSignInPath("en", "/trips/blue-hole?adults=2")).toBe("/trips/blue-hole?adults=2");
    expect(afterSignInPath("ar", "/ar/account")).toBe("/ar/account");
  });

  it("falls back to My bookings in the locale for anything else", () => {
    for (const raw of [undefined, null, "", "https://evil.com", "//evil.com", "/\\evil.com", 3]) {
      expect(afterSignInPath("en", raw)).toBe("/bookings");
      expect(afterSignInPath("ar", raw)).toBe("/ar/bookings");
    }
  });

  it("never returns to a sign in page, with or without a trailing slash", () => {
    expect(afterSignInPath("en", "/sign-in?next=/account")).toBe("/bookings");
    expect(afterSignInPath("ar", "/ar/sign-in")).toBe("/ar/bookings");
    expect(afterSignInPath("en", "/sign-in/?next=/sign-in/")).toBe("/bookings");
    expect(afterSignInPath("en", "/bookings/sign-in?token=abc")).toBe("/bookings");
  });
});

describe("headerSignInNext (AC-1, security review)", () => {
  const next = (path: string, query = "") => headerSignInNext(path, new URLSearchParams(query));

  it("carries the page and its query, search text included", () => {
    expect(next("/trips", "sort=price_asc&q=dahab")).toBe("/trips?sort=price_asc&q=dahab");
    expect(next("/ar/trips/blue-hole")).toBe("/ar/trips/blue-hole");
  });

  it("never carries a credential", () => {
    expect(next("/trips", "token=abc&access_token=x&refresh_token=y&code=z&page=2")).toBe(
      "/trips?page=2",
    );
  });

  it("gives no next on either sign in page", () => {
    for (const path of ["/sign-in", "/ar/sign-in", "/sign-in/", "/bookings/sign-in"]) {
      expect(next(path, "token=abc")).toBeNull();
    }
  });
});

describe("isAccountOnlyPath (AC-2)", () => {
  it("marks My bookings, booking pages, and Settings in both languages", () => {
    for (const path of [
      "/bookings",
      "/ar/bookings?x=1",
      "/bookings/BK-K30001",
      "/account",
      "/ar/account",
      "/custom-trips",
      "/ar/custom-trips/new",
    ]) {
      expect(isAccountOnlyPath(path)).toBe(true);
    }
  });

  it("leaves every other page", () => {
    for (const path of ["/", "/ar", "/trips/blue-hole", "/accounts", "/bookingsx", "/agencies"]) {
      expect(isAccountOnlyPath(path)).toBe(false);
    }
  });
});
