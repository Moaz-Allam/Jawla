import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0033 AC-25: the ways in show only while custom trips are on for everyone. A test with one agency,
// the switch turned off, and a switch that cannot be read all hide them, and none of them breaks the page.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T,>(read: T) => read,
}));
const maybeSingle = vi.fn();
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({ from: () => ({ select: () => ({ maybeSingle }) }) }),
}));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn } }));

const { CustomTripsEntry } = await import("./entry");
const { customTripsOpen } = await import("@/lib/custom-trips/queries");

const entry = async () => {
  const element = await CustomTripsEntry({ locale: "en", className: "row" });
  return element && renderToStaticMarkup(element);
};

beforeEach(() => vi.clearAllMocks());

describe("the ways in to custom trips (AC-25)", () => {
  it("lead to custom trips while they are on", async () => {
    maybeSingle.mockResolvedValue({ data: { custom_trips: "on" }, error: null });
    expect(await customTripsOpen()).toBe(true);
    expect(await entry()).toContain('href="/custom-trips"');
  });

  it.each(["test", "off", undefined])(
    "leave nothing behind while the switch is %s",
    async (mode) => {
      maybeSingle.mockResolvedValue({ data: mode ? { custom_trips: mode } : null, error: null });
      expect(await customTripsOpen()).toBe(false);
      expect(await entry()).toBeNull();
    },
  );

  it("hide, and never throw, when the switch cannot be read", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: "57014" } });
    expect(await entry()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
