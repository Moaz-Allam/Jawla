import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { CustomOffer, MyCustomRequest } from "@/lib/custom-trips/queries";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";

// Spec 0033 AC-12: the cards really render, in both languages. A message value of the wrong kind passes
// every test of the words alone and fails only when the page is drawn.

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }: { locale: "en" | "ar"; namespace: string }) =>
    createTranslator({
      locale,
      messages: (locale === "ar" ? ar : en) as never,
      namespace: namespace as never,
    }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/agencies/verified-badge", () => ({ VerifiedBadge: () => <i>verified</i> }));
vi.mock("@/components/reviews/stars", () => ({ RatingLine: () => <i>rating</i> }));
vi.mock("@/components/fx/display-currency", () => ({ PriceEstimate: () => null }));
vi.mock("@/lib/trips/media-url", () => ({ mediaUrl: (path: string) => path }));

const { OfferCards } = await import("./offer-cards");

const offer = (id: string, name: string, total: number, version: number): CustomOffer => ({
  ...{ id, version, sentAt: "2026-12-30T10:00:00Z", changedAt: null, date: "2027-02-01" },
  agency: { id, slug: id, name, lang: "en", logoPath: null, verified: version > 1 },
  ...{ departsAt: "2027-02-01T05:00:00Z", answers: { stops: [] }, own: [], mapUrl: null },
  page: { title: `Trip of ${name}` } as CustomOffer["page"],
  ...{ onTheDayPiasters: 240_000, groupPricePiasters: total, adultPricePiasters: null },
  ...{ childPricePiasters: null, childMaxAge: null, totalPiasters: total, adults: 2, children: 0 },
  photos: [],
});
const request = {
  ...{ id: "r", nights: 1, activities: [], ownActivities: [], stay: null, tripDate: "2027-02-01" },
  offers: [offer("new", "Nile & Co", 1_800_000, 2), offer("old", "Sinai Friends", 1_500_000, 1)],
} as unknown as MyCustomRequest;

async function draw(locale: "en" | "ar", sort: "newest" | "price") {
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(
    <OfferCards request={request} ratings={new Map()} sort={sort} locale={locale} />,
    { onError: (error) => void errors.push(error) },
  );
  await stream.allReady;
  const html = await new Response(stream).text();
  expect(errors).toEqual([]);
  return html;
}

describe("offer cards", () => {
  it.each(["en", "ar"] as const)("draws every card in %s", async (locale) => {
    const html = await draw(locale, "newest");
    expect(html).toContain("Nile &amp; Co");
    expect(html).toContain("Sinai Friends");
    expect(html).toContain("18,000");
    expect(html).toContain("15,000");
    // What is paid on the day stands beside the total, on each card.
    expect(html.split("2,400").length - 1).toBe(2);
    expect(html).not.toMatch(/customTrips\.|&lt;agency|undefined|NaN/);
    expect(html.indexOf("Nile &amp; Co")).toBeLessThan(html.indexOf("Sinai Friends"));
  });

  it("puts the lowest total first when asked", async () => {
    const html = await draw("en", "price");
    expect(html.indexOf("Sinai Friends")).toBeLessThan(html.indexOf("Nile &amp; Co"));
  });
});
