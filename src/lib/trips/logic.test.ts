import { describe, expect, it } from "vitest";
import {
  galleryOrder,
  groupItinerary,
  hasMandatoryCosts,
  inclusionsWith,
  moveInOrder,
  paragraphs,
  sortExtraCosts,
} from "./content";
import { durationMessage, formatEgp, formatNumber, localeTag } from "./format";
import { firstSrcSetUrl, tripMetadata } from "./metadata";
import { publishReadiness, type ReadinessInput } from "./readiness";

// Spec 0003 AC-6, AC-11, AC-12, AC-13: the pure pieces behind the editor and the public page.

describe("publishReadiness (AC-6)", () => {
  const complete: ReadinessInput = {
    summary: "S",
    description: "D",
    price_per_person_piasters: 150000,
    duration_hours: 8,
    duration_days: null,
    pickup_area: "Center",
  };

  it("is empty for a complete trip with a photo", () => {
    expect(publishReadiness(complete, 1)).toEqual([]);
    expect(publishReadiness({ ...complete, duration_hours: null, duration_days: 2 }, 1)).toEqual(
      [],
    );
  });

  it("names every missing item in editor order", () => {
    expect(
      publishReadiness(
        {
          summary: null,
          description: null,
          price_per_person_piasters: null,
          duration_hours: null,
          duration_days: null,
          pickup_area: null,
        },
        0,
      ),
    ).toEqual(["summary", "description", "price", "duration", "pickupArea", "photo"]);
    expect(publishReadiness(complete, 0)).toEqual(["photo"]);
  });
});

describe("formatting (value sourcing)", () => {
  it("formats EGP per language with Western digits and no decimals", () => {
    expect(localeTag("ar")).toBe("ar-EG-u-nu-latn");
    expect(formatEgp(150000, "en")).toBe("EGP 1,500");
    const arabic = formatEgp(150000, "ar");
    expect(arabic).toMatch(/1,500/);
    expect(arabic).not.toMatch(/[٠-٩]/);
    expect(formatNumber(1.5, "ar")).toBe("1.5");
  });

  it("describes durations through message keys with preformatted numbers", () => {
    expect(
      durationMessage({ duration_hours: 1.5, duration_days: null, duration_nights: null }, "en"),
    ).toEqual({ key: "hours", values: { count: 1.5, hours: "1.5" } });
    expect(
      durationMessage({ duration_hours: null, duration_days: 3, duration_nights: 2 }, "ar"),
    ).toEqual({
      key: "daysNights",
      values: { dayCount: 3, days: "3", nightCount: 2, nights: "2" },
    });
    expect(
      durationMessage({ duration_hours: null, duration_days: null, duration_nights: null }, "en"),
    ).toBeNull();
  });
});

describe("paragraphs (AC-3 plain text)", () => {
  it("starts a new paragraph at a blank line and keeps single line breaks", () => {
    expect(paragraphs("One\nstill one\n\n  Two  \r\n \r\nThree")).toEqual([
      "One\nstill one",
      "Two",
      "Three",
    ]);
    expect(paragraphs(null)).toEqual([]);
    expect(paragraphs("<b>not html</b>")).toEqual(["<b>not html</b>"]);
  });
});

describe("groupItinerary (AC-11)", () => {
  it("puts steps without a day first, then one group per day, steps in entered order", () => {
    expect(
      groupItinerary([
        { day: 2, title: "Return" },
        { title: "Meet" },
        { day: 1, time: "07:00", title: "Drive" },
        { day: 1, title: "Camp" },
        { title: "Briefing" },
      ]),
    ).toEqual({
      undated: [{ title: "Meet" }, { title: "Briefing" }],
      days: [
        {
          day: 1,
          steps: [
            { day: 1, time: "07:00", title: "Drive" },
            { day: 1, title: "Camp" },
          ],
        },
        { day: 2, steps: [{ day: 2, title: "Return" }] },
      ],
    });
  });
});

describe("galleryOrder (AC-12)", () => {
  const item = (
    id: string,
    kind: "photo" | "video",
    position: number,
    created_at = "2026-10-08",
  ) => ({
    id,
    kind,
    position,
    created_at,
  });

  it("puts the first photo first as the cover, then everything else in order", () => {
    const ordered = galleryOrder([
      item("p2", "photo", 2),
      item("v1", "video", 0),
      item("p1", "photo", 1),
      item("v2", "video", 3),
    ]);
    expect(ordered.map((m) => m.id)).toEqual(["p1", "v1", "p2", "v2"]);
    expect(ordered.map((m) => m.photoNumber)).toEqual([1, null, 2, null]);
  });

  it("breaks position ties by upload time", () => {
    expect(
      galleryOrder([
        item("b", "photo", 0, "2026-10-08T10:00:01Z"),
        item("a", "photo", 0, "2026-10-08T10:00:00Z"),
      ]).map((m) => m.id),
    ).toEqual(["a", "b"]);
  });

  it("keeps order when there is no photo", () => {
    expect(galleryOrder([item("v1", "video", 0)]).map((m) => m.id)).toEqual(["v1"]);
  });
});

describe("inclusions and extra costs (AC-11)", () => {
  const trip = {
    incl_transport: "included",
    incl_guide: null,
    incl_meals: "not_included",
    incl_accommodation: "included",
    incl_equipment: null,
    incl_entry_tickets: "not_included",
  } as const;

  it("lists checklist items by state and leaves not stated items out", () => {
    expect(inclusionsWith(trip, "included")).toEqual(["transport", "accommodation"]);
    expect(inclusionsWith(trip, "not_included")).toEqual(["meals", "entry_tickets"]);
  });

  it("puts mandatory costs first", () => {
    const costs = [
      { label: "Snacks", mandatory: false, per: "person" as const },
      { label: "Park", mandatory: true, per: "person" as const, amount_piasters: 30000 },
    ];
    expect(sortExtraCosts(costs)).toEqual({ mandatory: [costs[1]], optional: [costs[0]] });
    expect(hasMandatoryCosts(costs)).toBe(true);
    expect(hasMandatoryCosts([costs[0]!])).toBe(false);
  });
});

describe("tripMetadata (AC-13)", () => {
  const input = {
    title: "Blue Hole snorkel",
    summary: "Snorkel the reef",
    slug: "blue-hole",
    brandName: "Leal",
    ogImage: { url: "/_next/image?url=x&w=1200&q=75", height: 800 },
  };

  it("builds the title, description, canonical, alternates, and Open Graph", () => {
    expect(tripMetadata({ ...input, locale: "en" })).toEqual({
      title: { absolute: "Blue Hole snorkel | Leal" },
      description: "Snorkel the reef",
      alternates: {
        canonical: "/trips/blue-hole",
        languages: {
          en: "/trips/blue-hole",
          ar: "/ar/trips/blue-hole",
          "x-default": "/trips/blue-hole",
        },
      },
      openGraph: {
        type: "website",
        url: "/trips/blue-hole",
        siteName: "Leal",
        title: "Blue Hole snorkel",
        description: "Snorkel the reef",
        locale: "en_US",
        images: [{ url: "/_next/image?url=x&w=1200&q=75", width: 1200, height: 800 }],
      },
      twitter: { card: "summary_large_image", images: ["/_next/image?url=x&w=1200&q=75"] },
      robots: { index: true, follow: true },
    });
  });

  it("shares the branded preview image when the trip has no photo (spec 0018 follow up)", () => {
    const metadata = tripMetadata({ ...input, locale: "en", ogImage: null });
    expect(metadata.openGraph?.images).toEqual([
      { url: "/share-image.png", width: 1200, height: 630, alt: "Leal" },
    ]);
    expect(metadata.twitter).toEqual({ card: "summary_large_image", images: ["/share-image.png"] });
  });

  it("points the Arabic page's canonical at itself", () => {
    const metadata = tripMetadata({ ...input, locale: "ar", brandName: "Leal" });
    expect(metadata.alternates?.canonical).toBe("/ar/trips/blue-hole");
    expect(metadata.title).toEqual({ absolute: "Blue Hole snorkel | Leal" });
  });

  it("takes the 1x candidate of a srcSet", () => {
    expect(
      firstSrcSetUrl("/_next/image?url=a&w=1200&q=75 1x, /_next/image?url=a&w=2048&q=75 2x"),
    ).toBe("/_next/image?url=a&w=1200&q=75");
    expect(firstSrcSetUrl(undefined)).toBeNull();
  });
});

describe("moveInOrder (AC-5 move up or down)", () => {
  it("swaps an item with its neighbour and ignores moves past either end", () => {
    expect(moveInOrder(["a", "b", "c"], "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveInOrder(["a", "b", "c"], "b", "down")).toEqual(["a", "c", "b"]);
    expect(moveInOrder(["a", "b", "c"], "a", "up")).toEqual(["a", "b", "c"]);
    expect(moveInOrder(["a", "b", "c"], "c", "down")).toEqual(["a", "b", "c"]);
    expect(moveInOrder(["a", "b"], "x", "up")).toEqual(["a", "b"]);
  });
});
