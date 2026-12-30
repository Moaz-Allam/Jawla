import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Spec 0016 AC-1, AC-2: which account control the header shows for each session, and the menu's
// contents and order.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === "string" ? href : JSON.stringify(href)} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/trips/blue-hole",
  useSearchParams: () => new URLSearchParams("adults=2"),
}));
vi.mock("@/lib/tourists/actions", () => ({ signOutTourist: async () => undefined }));
vi.mock("@/lib/observability/analytics", () => ({ track: () => undefined }));

const { AccountMenu, HeaderSignIn } = await import("./account-menu");
const { HeaderAccountControl } = await import("./header-account-control");
const { headerAccount } = await import("@/lib/auth/session-cookie");

const b64url = (text: string) => Buffer.from(text, "utf8").toString("base64url");

/** A Supabase SSR auth cookie header for these access token claims, optionally in chunks. */
function authCookie(claims: Record<string, unknown>, chunks = 1): string {
  const token = `${b64url('{"alg":"ES256"}')}.${b64url(JSON.stringify(claims))}.sig`;
  const value = `base64-${b64url(JSON.stringify({ access_token: token, refresh_token: "r" }))}`;
  const name = "sb-ulfnk-auth-token";
  if (chunks === 1) return `other=1; ${name}=${value}`;
  const size = Math.ceil(value.length / chunks);
  return Array.from(
    { length: chunks },
    (_, index) => `${name}.${index}=${value.slice(index * size, (index + 1) * size)}`,
  ).join("; ");
}

describe("headerAccount: the control picked from the session cookie (AC-1)", () => {
  it("is Sign in without a session cookie, or with a broken one", () => {
    expect(headerAccount("")).toEqual({ kind: "none" });
    expect(headerAccount("leal_currency=USD")).toEqual({ kind: "none" });
    expect(headerAccount("sb-x-auth-token=base64-%%%")).toEqual({ kind: "none" });
    expect(headerAccount(`sb-x-auth-token=${b64url("{}")}`)).toEqual({ kind: "none" });
  });

  it("is the tourist's menu, with the email, for a tourist session (chunked or not)", () => {
    const claims = {
      sub: "u1",
      email: "tourist.one@example.com",
      app_metadata: { account: "tourist" },
    };
    const tourist = { kind: "tourist", email: "tourist.one@example.com" };
    expect(headerAccount(authCookie(claims))).toEqual(tourist);
    expect(headerAccount(authCookie(claims, 3))).toEqual(tourist);
  });

  it("is Staff area for any other session", () => {
    const claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    expect(headerAccount(authCookie(claims))).toEqual({ kind: "staff" });
  });
});

describe("AccountControl (AC-1)", () => {
  const labels = {
    signIn: "Sign in",
    staffArea: "Staff area",
    menu: {
      open: "o",
      menu: "m",
      myBookings: "b",
      customTrips: null,
      match: "x",
      matchHint: "h",
      soon: "s",
      settings: "g",
      signOut: "Sign out",
    },
  };

  it("renders Sign in on the server, so cached pages carry no visitor's session", () => {
    const html = renderToStaticMarkup(
      <HeaderAccountControl
        locale="en"
        labels={labels}
        pillClassName="pill"
        menuButtonClassName="round"
      />,
    );
    expect(html).toContain("/sign-in");
    expect(html).toContain('aria-label="Sign in"');
    expect(html).not.toContain("Sign out");
    expect(html).not.toContain("/staff");
  });

  it("uses the same sign in and menu pieces as before", () => {
    expect(typeof AccountMenu).toBe("function");
    expect(typeof HeaderSignIn).toBe("function");
  });
});

describe("HeaderSignIn", () => {
  it("carries the current page as next", () => {
    const html = renderToStaticMarkup(<HeaderSignIn label="Sign in" className="pill" />);
    expect(html).toContain("/sign-in");
    expect(html).toContain("/trips/blue-hole?adults=2");
    expect(html).toContain('aria-label="Sign in"');
  });
});

describe("AccountMenu (AC-2)", () => {
  const labels = {
    open: "Account menu",
    menu: "Account",
    myBookings: "My bookings",
    customTrips: null,
    match: "Match",
    matchHint: "People who match your vibe",
    soon: "Soon",
    settings: "Settings",
    signOut: "Sign out",
  };

  function render(customTrips: string | null = null) {
    return renderToStaticMarkup(
      <AccountMenu
        email="tourist.one@example.com"
        locale="en"
        labels={{ ...labels, customTrips }}
        buttonClassName="round"
      />,
    );
  }

  it("lists the email, My bookings, Match (Soon), Settings, then Sign out, in that order", () => {
    const html = render();
    const order = [
      "tourist.one@example.com",
      "My bookings",
      "Match",
      "Soon",
      "Settings",
      "Sign out",
    ];
    const positions = order.map((text) => html.indexOf(text));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("leads to Custom trips only while they are on for everyone (spec 0033 AC-25)", () => {
    expect(render()).not.toContain("/custom-trips");
    const html = render("Custom trips");
    expect(html).toContain('href="/custom-trips"');
    expect(html.indexOf("Custom trips")).toBeGreaterThan(html.indexOf("My bookings"));
  });

  it("masks the email in replay and keeps Match out of reach", () => {
    const html = render();
    expect(html).toMatch(/<p data-ph-mask="[^"]*"[^>]*>tourist\.one@example\.com<\/p>/);
    expect(html).toMatch(/<span aria-disabled="true"[^>]*>.*Match/);
    expect(html).not.toMatch(/<a[^>]*>[^<]*Match/);
  });

  it("links My bookings and Settings, and signs out back to this page", () => {
    const html = render();
    expect(html).toContain('href="/bookings"');
    expect(html).toContain('href="/account"');
    expect(html).toContain('name="returnTo" value="/trips/blue-hole?adults=2"');
    expect(html).toContain('name="locale" value="en"');
  });

  it("opens with the native popover, exposing its state", () => {
    const html = render();
    expect(html).toMatch(/popoverTarget="account-menu-[^"]+"|popovertarget="account-menu-[^"]+"/);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('popover="auto"');
    expect(html).toContain('aria-label="Account menu"');
  });
});
