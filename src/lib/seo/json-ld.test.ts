import { describe, expect, it } from "vitest";
import type { MediaRow } from "@/lib/media/types";
import {
  agencyJsonLd,
  breadcrumbJsonLd,
  homeJsonLd,
  jsonLdGraph,
  serializeJsonLd,
  type TripJsonLdInput,
  tripJsonLd,
} from "./json-ld";

// Spec 0018 AC-1 to AC-8: the JSON-LD builders. Every value comes from the caller's server read
// (the same objects the page renders); `leal.world` is the only host; nothing invented.

const base = new URL("https://leal.world");
const toUrl = (path: string) => `https://media.example/${path}`;

function media(overrides: Partial<MediaRow>): MediaRow {
  return {
    id: "m1",
    kind: "photo",
    storage_path: "trips/t1/photo-1.jpg",
    poster_path: null,
    position: 0,
    width: 1600,
    height: 1200,
    caption: null,
    created_at: "2026-11-20T10:00:00.000+00:00",
    ...overrides,
  } as MediaRow;
}

function tripInput(overrides: Partial<TripJsonLdInput["trip"]> = {}): TripJsonLdInput {
  return {
    base,
    locale: "en",
    brandName: "Leal",
    toUrl,
    departures: [
      { available: 0, adultPiasters: 185000 },
      { available: 4, adultPiasters: 185000 },
    ],
    trip: {
      slug: "luxor-day-trip",
      title: "Luxor day trip from Hurghada",
      title_ar: "رحلة يوم إلى الأقصر من الغردقة",
      summary: "Karnak, the Valley of the Kings, and lunch by the Nile.",
      summary_ar: null,
      price_per_person_piasters: 185000,
      extra_costs: [],
      media: [
        media({ id: "p2", storage_path: "trips/t1/photo-2.jpg", position: 1 }),
        media({ id: "p1", storage_path: "trips/t1/photo-1.jpg", position: 0 }),
        media({
          id: "v1",
          kind: "video",
          storage_path: "trips/t1/video-1.mp4",
          poster_path: "trips/t1/poster-1.jpg",
          position: 2,
          caption: "Sunrise over Karnak",
        }),
        media({ id: "v2", kind: "video", storage_path: "trips/t1/video-2.mp4", position: 3 }),
      ],
      agency: { slug: "nile-tours", name: "Nile Tours", name_ar: "رحلات النيل" },
      ...overrides,
    },
  };
}

function keysDeep(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => keysDeep(item, into));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      keysDeep(child, into);
    }
  }
  return into;
}

describe("serializeJsonLd (AC-8, rule 11)", () => {
  it("escapes every < so text cannot close the script element", () => {
    const data = { name: "</script><script>alert(1)</script>", note: "<!-- x" };
    const out = serializeJsonLd(data);
    expect(out).not.toContain("<");
    expect(out).toContain("\\u003c/script>");
    expect(JSON.parse(out)).toEqual(data);
  });
});

describe("homeJsonLd (AC-1)", () => {
  it("describes Leal and its site on leal.world, with no sameAs while the list is empty", () => {
    const graph = jsonLdGraph(homeJsonLd({ base, locale: "ar", brandName: "Leal", sameAs: [] }));
    expect(graph).toEqual({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          "@id": "https://leal.world/#organization",
          name: "Leal",
          url: "https://leal.world/",
          logo: "https://leal.world/apple-icon.png",
        },
        {
          "@type": "WebSite",
          "@id": "https://leal.world/#website",
          name: "Leal",
          url: "https://leal.world/",
          inLanguage: "ar",
          publisher: { "@id": "https://leal.world/#organization" },
        },
      ],
    });
  });

  it("lists social profiles only when there are some", () => {
    const [organization] = homeJsonLd({
      base,
      locale: "en",
      brandName: "Leal",
      sameAs: ["https://www.instagram.com/leal"],
    });
    expect(organization).toMatchObject({ sameAs: ["https://www.instagram.com/leal"] });
  });
});

describe("breadcrumbJsonLd (AC-5)", () => {
  it("numbers the items from 1 with full leal.world URLs", () => {
    expect(
      breadcrumbJsonLd(base, [
        { name: "الرئيسية", path: "/ar" },
        { name: "الأقصر", path: "/ar/destinations/luxor" },
      ]),
    ).toEqual({
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: "https://leal.world/ar" },
        {
          "@type": "ListItem",
          position: 2,
          name: "الأقصر",
          item: "https://leal.world/ar/destinations/luxor",
        },
      ],
    });
  });
});

describe("tripJsonLd (AC-2 to AC-4, AC-7)", () => {
  it("is a Product and TouristTrip with an offer at exactly the trip's per person price", () => {
    const [trip] = tripJsonLd(tripInput());
    expect(trip).toEqual({
      "@type": ["Product", "TouristTrip"],
      "@id": "https://leal.world/trips/luxor-day-trip#trip",
      name: "Luxor day trip from Hurghada",
      description: "Karnak, the Valley of the Kings, and lunch by the Nile.",
      url: "https://leal.world/trips/luxor-day-trip",
      image: [
        "https://media.example/trips/t1/photo-1.jpg",
        "https://media.example/trips/t1/photo-2.jpg",
      ],
      provider: {
        "@type": "Organization",
        name: "Nile Tours",
        url: "https://leal.world/agencies/nile-tours",
      },
      offers: {
        "@type": "Offer",
        price: "1850.00",
        priceCurrency: "EGP",
        availability: "https://schema.org/InStock",
        url: "https://leal.world/trips/luxor-day-trip",
        seller: { "@id": "https://leal.world/#organization" },
      },
    });
  });

  it("uses the Arabic title and agency name on Arabic pages, and the English summary as fallback", () => {
    const [trip] = tripJsonLd({ ...tripInput(), locale: "ar" });
    expect(trip).toMatchObject({
      name: "رحلة يوم إلى الأقصر من الغردقة",
      description: "Karnak, the Valley of the Kings, and lunch by the Nile.",
      url: "https://leal.world/ar/trips/luxor-day-trip",
      provider: { name: "رحلات النيل", url: "https://leal.world/ar/agencies/nile-tours" },
    });
  });

  it("defines the seller it points at: Leal's organization, only when there is an offer", () => {
    const organizations = (nodes: ReturnType<typeof tripJsonLd>) =>
      nodes.filter((node) => node["@type"] === "Organization");
    expect(organizations(tripJsonLd(tripInput()))).toEqual([
      {
        "@type": "Organization",
        "@id": "https://leal.world/#organization",
        name: "Leal",
        url: "https://leal.world/",
      },
    ]);
    expect(organizations(tripJsonLd(tripInput({ price_per_person_piasters: null })))).toEqual([]);
  });

  it("gives an AggregateOffer over open dates when their prices differ (spec 0024 AC-9)", () => {
    const [trip] = tripJsonLd({
      ...tripInput(),
      departures: [
        { available: 0, adultPiasters: 90000 },
        { available: 3, adultPiasters: 160000 },
        { available: 1, adultPiasters: 200000 },
      ],
    });
    expect(trip).toMatchObject({
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "1600.00",
        highPrice: "2000.00",
        priceCurrency: "EGP",
        availability: "https://schema.org/InStock",
      },
    });
    const [same] = tripJsonLd({
      ...tripInput(),
      departures: [{ available: 3, adultPiasters: 160000 }],
    });
    expect(same).toMatchObject({ offers: { "@type": "Offer", price: "1600.00" } });
  });

  it("puts the activities every traveler pays for in the offer's price (spec 0035 gap 3)", () => {
    const page = {
      en: {
        addOns: [
          { key: "1:typed_1", text: "Entry ticket", egp: 100, foreignEgp: 500, required: true },
          { key: "2:camel", text: "Camel ride", egp: 900, foreignEgp: 900, required: false },
        ],
      },
    };
    const [trip] = tripJsonLd({
      ...tripInput({ page }),
      departures: [{ available: 3, adultPiasters: 150000 }],
    });
    expect(trip).toMatchObject({
      offers: { "@type": "AggregateOffer", lowPrice: "1600.00", highPrice: "2000.00" },
    });
    const [same] = tripJsonLd({
      ...tripInput({
        page: { en: { addOns: [{ ...page.en.addOns[0], foreignEgp: 100 }] } },
      }),
      departures: [{ available: 3, adultPiasters: 150000 }],
    });
    expect(same).toMatchObject({ offers: { "@type": "Offer", price: "1600.00" } });
  });

  it("dates the offer to the last open date in Cairo and counts the open dates (SEO plan §5)", () => {
    const [range] = tripJsonLd({
      ...tripInput(),
      departures: [
        { available: 2, adultPiasters: 160000, departsAt: "2027-01-10T05:00:00Z" },
        // 23:30 UTC is already the next day in Cairo.
        { available: 1, adultPiasters: 200000, departsAt: "2027-02-14T23:30:00Z" },
        { available: 0, adultPiasters: 150000, departsAt: "2027-03-01T05:00:00Z" },
      ],
    });
    expect(range).toMatchObject({
      offers: { "@type": "AggregateOffer", offerCount: 2, priceValidUntil: "2027-02-15" },
    });
    const [one] = tripJsonLd({
      ...tripInput(),
      departures: [{ available: 4, adultPiasters: 160000, departsAt: "2027-01-10T05:00:00Z" }],
    });
    expect(one).toMatchObject({ offers: { "@type": "Offer", priceValidUntil: "2027-01-10" } });
    expect((one as unknown as { offers: object }).offers).not.toHaveProperty("offerCount");
    const [none] = tripJsonLd({ ...tripInput(), departures: [] });
    expect((none as unknown as { offers: object }).offers).not.toHaveProperty("priceValidUntil");
  });

  it("says OutOfStock when no bookable departure has a seat, or there is none", () => {
    const full = tripJsonLd({
      ...tripInput(),
      departures: [{ available: 0, adultPiasters: 185000 }],
    })[0];
    const none = tripJsonLd({ ...tripInput(), departures: [] })[0];
    expect(full).toMatchObject({ offers: { availability: "https://schema.org/OutOfStock" } });
    expect(none).toMatchObject({ offers: { availability: "https://schema.org/OutOfStock" } });
  });

  it("has no offer and no Product type when a mandatory extra cost exists (rule 2)", () => {
    const [trip] = tripJsonLd(
      tripInput({
        extra_costs: [
          { label: "Entry tickets", mandatory: true, per: "person", amount_piasters: 60000 },
        ],
      }),
    );
    expect(trip?.["@type"]).toBe("TouristTrip");
    expect(trip).not.toHaveProperty("offers");
    expect(JSON.stringify(trip)).not.toContain("1850");
  });

  it("keeps the offer when the only extra cost is optional", () => {
    const [trip] = tripJsonLd(
      tripInput({
        extra_costs: [
          { label: "Photos", mandatory: false, per: "booking", amount_piasters: 20000 },
        ],
      }),
    );
    expect(trip).toHaveProperty("offers");
  });

  it("has no offer when the trip has no price", () => {
    const [trip] = tripJsonLd(tripInput({ price_per_person_piasters: null }));
    expect(trip?.["@type"]).toBe("TouristTrip");
    expect(trip).not.toHaveProperty("offers");
  });

  it("adds a VideoObject only for a video with a poster", () => {
    const nodes = tripJsonLd(tripInput());
    const videos = nodes.filter((node) => node["@type"] === "VideoObject");
    expect(videos).toEqual([
      {
        "@type": "VideoObject",
        "@id": "https://leal.world/trips/luxor-day-trip#video-v1",
        name: "Sunrise over Karnak",
        description: "Karnak, the Valley of the Kings, and lunch by the Nile.",
        thumbnailUrl: "https://media.example/trips/t1/poster-1.jpg",
        contentUrl: "https://media.example/trips/t1/video-1.mp4",
        uploadDate: "2026-11-20T10:00:00.000+00:00",
      },
    ]);
  });

  it("names an uncaptioned video after the trip, and falls back to the title for its description", () => {
    const nodes = tripJsonLd(
      tripInput({
        summary: null,
        media: [
          media({ id: "p1" }),
          media({ id: "v3", kind: "video", poster_path: "trips/t1/poster-3.jpg" }),
        ],
      }),
    );
    expect(nodes.find((node) => node["@type"] === "VideoObject")).toMatchObject({
      name: "Luxor day trip from Hurghada",
      description: "Luxor day trip from Hurghada",
    });
    expect(nodes[0]).not.toHaveProperty("description");
  });

  it("carries no rating or review without published reviews", () => {
    for (const rating of [undefined, null, { average: 0, count: 0 }]) {
      const keys = keysDeep(tripJsonLd({ ...tripInput(), rating }));
      expect(keys.has("aggregateRating")).toBe(false);
      expect(keys.has("review")).toBe(false);
    }
  });

  it("carries the page's average and count on a trip with an offer (spec 0022 AC-9)", () => {
    const nodes = tripJsonLd({ ...tripInput(), rating: { average: 4.7, count: 3 } });
    expect(nodes[0]).toMatchObject({
      "@type": ["Product", "TouristTrip"],
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: 4.7,
        reviewCount: 3,
        bestRating: 5,
        worstRating: 1,
      },
    });
    const keys = keysDeep(nodes);
    expect(keys.has("review")).toBe(false);
    // Only the trip node: never the provider agency or Leal's organization.
    expect(nodes.filter((node) => "aggregateRating" in node)).toHaveLength(1);
  });

  it("carries no rating on a trip without an offer", () => {
    const keys = keysDeep(
      tripJsonLd({
        ...tripInput({ price_per_person_piasters: null }),
        rating: { average: 4.7, count: 3 },
      }),
    );
    expect(keys.has("aggregateRating")).toBe(false);
  });
});

describe("agencyJsonLd (AC-6, rule 3)", () => {
  const agency = {
    slug: "nile-tours",
    name: "Nile Tours",
    nameAr: "رحلات النيل",
    logoPath: "agencies/a1/logo.png",
    foundedYear: 2009,
  };

  it("has exactly the public organization fields, no address or contact", () => {
    const node = agencyJsonLd({
      base,
      locale: "en",
      toUrl,
      agency,
      description: "Day trips on the Nile since 2009.",
    });
    expect(node).toEqual({
      "@type": "Organization",
      "@id": "https://leal.world/agencies/nile-tours#organization",
      name: "Nile Tours",
      alternateName: "رحلات النيل",
      url: "https://leal.world/agencies/nile-tours",
      logo: "https://media.example/agencies/a1/logo.png",
      description: "Day trips on the Nile since 2009.",
      foundingDate: "2009",
    });
  });

  it("uses the Arabic name on Arabic pages with the English one as the alternate", () => {
    const node = agencyJsonLd({ base, locale: "ar", toUrl, agency, description: "x" });
    expect(node).toMatchObject({
      name: "رحلات النيل",
      alternateName: "Nile Tours",
      url: "https://leal.world/ar/agencies/nile-tours",
    });
  });

  it("leaves out the logo, founding year, and alternate name when they are not set", () => {
    const node = agencyJsonLd({
      base,
      locale: "ar",
      toUrl,
      agency: { ...agency, nameAr: null, logoPath: null, foundedYear: null },
      description: "x",
    });
    expect(Object.keys(node).sort()).toEqual(["@id", "@type", "description", "name", "url"]);
    expect(node).toMatchObject({ name: "Nile Tours" });
  });

  it("ignores any extra field a caller passes", () => {
    const leaky = { ...agency, phone: "+20 100 000 0000", email: "owner@example.com" };
    const node = agencyJsonLd({ base, locale: "en", toUrl, agency: leaky, description: "x" });
    const text = JSON.stringify(node);
    expect(text).not.toContain("+20");
    expect(text).not.toContain("owner@example.com");
  });
});
