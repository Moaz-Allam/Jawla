import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0016 AC-1, AC-2: which account control the header shows for each session, and the menu's
// contents and order.

let claims: Record<string, unknown> | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: claims ? { claims } : null }) },
  }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => `t:${key}`,
}));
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

const { AccountControl } = await import("./account-control");
const { AccountMenu, HeaderSignIn } = await import("./account-menu");

beforeEach(() => {
  claims = null;
});

describe("AccountControl (AC-1)", () => {
  it("shows Sign in to a visitor", async () => {
    const element = (await AccountControl({ locale: "en" })) as ReactElement<{ label: string }>;
    expect(element.type).toBe(HeaderSignIn);
    expect(element.props.label).toBe("t:signIn");
  });

  it("shows the account menu, with the email, to a tourist", async () => {
    claims = { sub: "u1", email: "tourist.one@example.com", app_metadata: { account: "tourist" } };
    const element = (await AccountControl({ locale: "ar" })) as ReactElement<{
      email: string;
      locale: string;
    }>;
    expect(element.type).toBe(AccountMenu);
    expect(element.props).toMatchObject({ email: "tourist.one@example.com", locale: "ar" });
  });

  it("shows Staff area to any other session, and never signs it out", async () => {
    claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    const html = renderToStaticMarkup(await AccountControl({ locale: "en" }));
    expect(html).toContain('href="/staff"');
    expect(html).toContain("t:staffArea");
    expect(html).not.toContain("t:signOut");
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
    match: "Match",
    matchHint: "People who match your vibe",
    soon: "Soon",
    settings: "Settings",
    signOut: "Sign out",
  };

  function render() {
    return renderToStaticMarkup(
      <AccountMenu
        email="tourist.one@example.com"
        locale="en"
        labels={labels}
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
