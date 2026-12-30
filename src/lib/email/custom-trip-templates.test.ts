import { describe, expect, it } from "vitest";
import {
  type CustomRequestBrief,
  customOffersEmail,
  customRequestEmail,
  customRequestsSummaryEmail,
  customTripBookedEmail,
} from "./custom-trip-templates";

// Spec 0033 AC-22, AC-23, AC-26: agencies read English and Arabic in one email, travelers their request's
// language; names are escaped (rule 11), and what a traveler typed is only counted (rule 3).

const url = { en: "https://leal.test/portal/custom-trips/r1", ar: "https://leal.test/ar/portal/x" };
const request: CustomRequestBrief = {
  tripDate: "2027-02-01",
  flexible: true,
  nights: 2,
  groupType: "family",
  adults: 2,
  childAges: [7, 4],
  places: [{ en: "Dahab <b>", ar: "دهب" }],
  activities: [{ en: "Snorkeling", ar: "سنوركلينج" }],
  ownCount: 2,
  closesAt: "2027-01-06T10:00:00Z",
  url,
};

describe("emails to agencies", () => {
  it("carry both languages, Arabic right to left, with a link each", () => {
    const { subject, html, text } = customRequestEmail(request);
    expect(subject).toContain(" | ");
    expect(html).toContain('lang="ar" dir="rtl"');
    expect(html).toContain("Dahab &lt;b&gt;");
    expect(html).not.toContain("Dahab <b>");
    for (const part of [url.en, url.ar, "Snorkeling", "سنوركلينج", "دهب"])
      expect(text).toContain(part);
  });

  it("say when the traveler is open to suggestions", () => {
    const { text } = customRequestEmail({ ...request, places: [], activities: [], ownCount: 0 });
    expect(text).toMatch(/^Places: \S+/m);
    expect(text).not.toMatch(/undefined|null|\{/);
  });

  it("list every waiting request once per language in the summary", () => {
    const { html, text } = customRequestsSummaryEmail({
      requests: [
        request,
        { ...request, url: { en: "https://leal.test/2", ar: "https://leal.test/ar/2" } },
      ],
      portalUrl: { en: "https://leal.test/portal", ar: "https://leal.test/ar/portal" },
    });
    for (const link of [url.en, url.ar, "https://leal.test/2", "https://leal.test/ar/2"])
      expect(text.split(`${link}\n`)).toHaveLength(2);
    expect(html).toContain("&lt;b&gt;");
  });

  it("tell a booking by its reference and price", () => {
    const { subject, html, text } = customTripBookedEmail({
      reference: "BK-7KQ2MX",
      tripTitle: { en: "Reef & canyon", ar: "رحلة" },
      departsAt: "2027-02-01T05:00:00Z",
      adults: 2,
      children: 1,
      totalPiasters: 1_500_000,
      url,
    });
    expect(subject).toContain("BK-7KQ2MX");
    expect(html).toContain("Reef &amp; canyon");
    expect(text).toMatch(/EGP\s15,000/);
  });
});

describe("the traveler's offers email", () => {
  const offers = [
    { agencyName: "Nile <i>", changed: false, totalPiasters: 1_500_000, date: "2027-02-01" },
    { agencyName: "Reef", changed: true, totalPiasters: 900_000, date: "2027-02-03" },
  ];

  it("names each agency with its price, escaped", () => {
    const { html, text } = customOffersEmail({ locale: "en", offers, url: "https://leal.test/c" });
    expect(html).toContain("Nile &lt;i&gt;");
    expect(html).not.toContain("Nile <i>");
    expect(text).toMatch(/Reef \(.+\): .*EGP\s9,000/);
    expect(text).toContain("https://leal.test/c");
  });

  it("is in Arabic for an Arabic request, and has its own subject when offers only changed", () => {
    const arabic = customOffersEmail({ locale: "ar", offers, url: "https://leal.test/ar/c" });
    expect(arabic.html).toContain('dir="rtl"');
    expect(arabic.subject).toMatch(/[\u0600-\u06ff]/);
    const one = [offers[1]!];
    const changed = customOffersEmail({ locale: "en", offers: one, url: "u" });
    const fresh = customOffersEmail({
      locale: "en",
      offers: [{ ...one[0]!, changed: false }],
      url: "u",
    });
    expect(changed.subject).not.toBe(fresh.subject);
  });
});
