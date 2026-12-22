import { describe, expect, it } from "vitest";
import { dateLine, formatCardDate, type NextDeparture, nextByTrip } from "./cards";
import {
  agencyDisplayName,
  agencySpotlights,
  destinationsWithTrips,
  featuredRow,
  homeDestinations,
  homeNumbers,
  initials,
} from "./home";
import {
  durationBucket,
  egpBounds,
  filterTrips,
  type ListingTrip,
  matchesSearch,
  pageOf,
  photoCredit,
  priceRange,
  priceUnit,
  sortTrips,
} from "./listing";
import {
  DEFAULT_LINK,
  hasFilters,
  isFaceted,
  languageSwitchQuery,
  listingQuery,
  normalizeQuery,
  PAGE_MAX,
  parseListingParams,
  parsePriceBound,
  searchWords,
  withChanges,
} from "./params";
import { listingIndexable, pageMetadata, publicPath, robotsRules, sitemapEntries } from "./seo";

// Spec 0005 slice 06a: the pure pieces behind the listing, the cards, the home rows, and SEO.

let sequence = 0;
function trip(overrides: Partial<ListingTrip> = {}): ListingTrip {
  sequence += 1;
  const id = `c0000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
  return {
    id,
    slug: `trip-${sequence}`,
    title: `Trip ${sequence}`,
    titleAr: null,
    summary: null,
    summaryAr: null,
    pricePiasters: 150000,
    childPricePiasters: null,
    durationHours: 8,
    durationDays: null,
    durationNights: null,
    hasMandatoryFees: false,
    isFeatured: false,
    firstPublishedAt: "2026-10-01T10:00:00+00:00",
    updatedAt: "2026-10-01T10:00:00+00:00",
    agency: {
      id: "a1",
      slug: "agency-one",
      name: "Agency One",
      nameAr: null,
      logoPath: null,
      tagline: null,
      officeArea: null,
      verifiedAt: null,
    },
    destination: {
      id: "d1",
      slug: "dahab",
      name: "Dahab",
      nameAr: null,
      imagePath: null,
      imageCredit: null,
    },
    cover: { path: `trips/${id}/cover.jpg`, caption: null },
    ...overrides,
  };
}

describe("listing parameters (AC-4, AC-5, AC-7)", () => {
  it("normalizes search text: trims, collapses spaces, cuts to 80 characters", () => {
    expect(normalizeQuery("  desert   safari \n ")).toBe("desert safari");
    expect(normalizeQuery(undefined)).toBe("");
    expect(Array.from(normalizeQuery("x".repeat(5000)))).toHaveLength(80);
    // A character outside the basic plane is never cut in half.
    expect(normalizeQuery("🐪".repeat(100))).toBe("🐪".repeat(80));
  });

  it("splits at most 6 lowercased words", () => {
    expect(searchWords("Desert SAFARI")).toEqual(["desert", "safari"]);
    expect(searchWords("a b c d e f g h")).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(searchWords("")).toEqual([]);
  });

  it("accepts Arabic Indic digits, spaces, and commas in a price, and drops anything else", () => {
    expect(parsePriceBound("1500")).toBe(1500);
    expect(parsePriceBound("1,500")).toBe(1500);
    expect(parsePriceBound(" 1 500 ")).toBe(1500);
    expect(parsePriceBound("١٥٠٠")).toBe(1500);
    expect(parsePriceBound("۱۵۰۰")).toBe(1500);
    expect(parsePriceBound("١٬٥٠٠")).toBe(1500);
    expect(parsePriceBound("0")).toBe(0);
    expect(parsePriceBound("1000000")).toBe(1000000);
    expect(parsePriceBound("1000001")).toBeNull();
    expect(parsePriceBound("15.5")).toBeNull();
    expect(parsePriceBound("-5")).toBeNull();
    expect(parsePriceBound("EGP 300")).toBeNull();
    expect(parsePriceBound("")).toBeNull();
    expect(parsePriceBound(undefined)).toBeNull();
  });

  it("treats a form sent without JavaScript (every field, empty) as no filter at all", () => {
    const state = parseListingParams({ q: "", min: "", max: "", sort: "newest", page: "" });
    expect(state).toEqual({ ...DEFAULT_LINK, words: [] });
    expect(isFaceted(state)).toBe(false);
  });

  it("swaps a minimum above the maximum and drops only an invalid bound", () => {
    expect(parseListingParams({ min: "900", max: "100" })).toMatchObject({ min: 100, max: 900 });
    expect(parseListingParams({ min: "abc", max: "900" })).toMatchObject({ min: null, max: 900 });
  });

  it("reads durations from repeated keys and comma lists, in a fixed order, unknown ones dropped", () => {
    expect(parseListingParams({ dur: ["multi", "under4"] }).dur).toEqual(["under4", "multi"]);
    expect(parseListingParams({ dur: "full,half,weekend" }).dur).toEqual(["half", "full"]);
    expect(parseListingParams({ dur: ["half", "half"] }).dur).toEqual(["half"]);
  });

  it("falls back to newest and page 1 for anything invalid, and caps huge pages past the end", () => {
    expect(parseListingParams({ sort: "best" }).sort).toBe("newest");
    expect(parseListingParams({ sort: ["price_desc", "price_asc"] }).sort).toBe("price_desc");
    for (const page of ["abc", "0", "-3", "1.5", ""]) {
      expect(parseListingParams({ page }).page).toBe(1);
    }
    expect(parseListingParams({ page: "3" }).page).toBe(3);
    expect(parseListingParams({ page: "999999999" }).page).toBe(PAGE_MAX + 1);
  });

  it("counts a sort or a price or a duration as a filter, and search text as faceted only", () => {
    expect(hasFilters({ ...DEFAULT_LINK, sort: "price_asc" })).toBe(true);
    expect(hasFilters({ ...DEFAULT_LINK, min: 0 })).toBe(true);
    expect(hasFilters({ ...DEFAULT_LINK, q: "safari" })).toBe(false);
    expect(isFaceted({ ...DEFAULT_LINK, q: "safari" })).toBe(true);
    expect(isFaceted({ ...DEFAULT_LINK, page: 4 })).toBe(false);
  });

  it("writes links without defaults and with repeated duration keys", () => {
    expect(listingQuery(DEFAULT_LINK)).toBe("");
    expect(
      listingQuery({
        dest: null,
        q: "desert safari",
        min: 100,
        max: 900,
        cur: null,
        dur: ["under4", "multi"],
        sort: "price_asc",
        page: 2,
      }),
    ).toBe("?q=desert+safari&min=100&max=900&dur=under4&dur=multi&sort=price_asc&page=2");
  });

  it("reads a destination chip in its slug shape only, and writes it first (spec 0013 AC-22)", () => {
    expect(parseListingParams({ dest: "dahab" }).dest).toBe("dahab");
    expect(parseListingParams({ dest: " Sharm-El-Sheikh " }).dest).toBe("sharm-el-sheikh");
    for (const dest of ["", "../admin", "a b", "-dahab", "dahab-", "x".repeat(81)]) {
      expect(parseListingParams({ dest }).dest).toBeNull();
    }
    expect(listingQuery({ ...DEFAULT_LINK, dest: "dahab", q: "boat" })).toBe("?dest=dahab&q=boat");
    expect(hasFilters({ ...DEFAULT_LINK, dest: "dahab" })).toBe(true);
    expect(withChanges({ ...DEFAULT_LINK, dest: "dahab", page: 3 }, { dest: null }).page).toBe(1);
  });

  it("resets the page when anything else changes", () => {
    const state = { ...DEFAULT_LINK, q: "nile", page: 3 };
    expect(withChanges(state, { sort: "price_desc" }).page).toBe(1);
    expect(withChanges(state, { page: 4 }).page).toBe(4);
  });
});

describe("filtering, sorting, paging (AC-1, AC-4 to AC-6)", () => {
  it("buckets durations on their boundaries", () => {
    const at = (hours: number | null, days: number | null = null) =>
      durationBucket({ durationHours: hours, durationDays: days });
    expect(at(3.5)).toBe("under4");
    expect(at(4)).toBe("half");
    expect(at(8)).toBe("half");
    expect(at(8.5)).toBe("full");
    expect(at(24)).toBe("full");
    expect(at(null, 2)).toBe("multi");
    expect(at(null)).toBeNull();
  });

  it("matches every word against title, summary, destination, and either agency name", () => {
    const sample = trip({
      title: "Desert Safari",
      summary: "Quad bikes at sunset",
      destination: {
        id: "d2",
        slug: "hurghada",
        name: "Hurghada",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
      agency: {
        id: "a2",
        slug: "red-sea-tours",
        name: "Red Sea Tours",
        nameAr: "رحلات البحر",
        logoPath: null,
        tagline: null,
        officeArea: null,
        verifiedAt: null,
      },
    });
    expect(matchesSearch(sample, ["hurghada", "safari"])).toBe(true);
    expect(matchesSearch(sample, ["SUNSET".toLowerCase()])).toBe(true);
    expect(matchesSearch(sample, ["red", "sea"])).toBe(true);
    expect(matchesSearch(sample, ["البحر"])).toBe(true);
    expect(matchesSearch(sample, ["safari", "luxor"])).toBe(false);
    expect(matchesSearch(sample, [])).toBe(true);
  });

  it("applies destination, inclusive price bounds, and durations together", () => {
    const cheap = trip({ pricePiasters: 30000, durationHours: 3 });
    const middle = trip({ pricePiasters: 90000, durationHours: 6 });
    const multi = trip({
      pricePiasters: 450000,
      durationHours: null,
      durationDays: 2,
      durationNights: 1,
    });
    const elsewhere = trip({
      pricePiasters: 90000,
      destination: {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
    });
    const all = [cheap, middle, multi, elsewhere];
    const none = { words: [], dur: [] };

    expect(filterTrips(all, none, egpBounds({ min: 300, max: 900 }))).toEqual([
      cheap,
      middle,
      elsewhere,
    ]);
    expect(filterTrips(all, none, egpBounds({ min: 301, max: null }))).toEqual([
      middle,
      multi,
      elsewhere,
    ]);
    expect(
      filterTrips(
        all,
        { words: [], dur: ["under4", "multi"] },
        egpBounds({ min: null, max: null }),
      ),
    ).toEqual([cheap, multi]);
    expect(filterTrips(all, none, egpBounds({ min: null, max: null }), "siwa")).toEqual([
      elsewhere,
    ]);
    expect(
      filterTrips(all, { words: [], dur: ["half"] }, egpBounds({ min: 0, max: 900 }), "dahab"),
    ).toEqual([middle]);
  });

  it("sorts newest first, or by price with newest then id breaking ties", () => {
    const old = trip({ firstPublishedAt: "2026-09-01T10:00:00+00:00", pricePiasters: 100000 });
    const fresh = trip({ firstPublishedAt: "2026-10-05T10:00:00+00:00", pricePiasters: 100000 });
    const pricey = trip({ firstPublishedAt: "2026-09-15T10:00:00+00:00", pricePiasters: 500000 });
    expect(sortTrips([old, fresh, pricey], "newest")).toEqual([fresh, pricey, old]);
    expect(sortTrips([old, pricey, fresh], "price_asc")).toEqual([fresh, old, pricey]);
    expect(sortTrips([old, pricey, fresh], "price_desc")).toEqual([pricey, fresh, old]);

    const twinA = trip({ firstPublishedAt: "2026-10-05T10:00:00+00:00" });
    const twinB = trip({ firstPublishedAt: "2026-10-05T10:00:00+00:00" });
    expect(sortTrips([twinA, twinB], "newest")).toEqual(sortTrips([twinB, twinA], "newest"));
  });

  it("never repeats or skips a trip across pages, even with equal prices", () => {
    const many = Array.from({ length: 30 }, () => trip({ pricePiasters: 100000 }));
    const sorted = sortTrips(many, "price_asc");
    const seen = [1, 2, 3].flatMap((page) => pageOf(sorted, page, 12).items.map((item) => item.id));
    expect(new Set(seen).size).toBe(30);
  });

  it("keeps an empty list on page 1 and marks pages past the end", () => {
    expect(pageOf([], 1, 12)).toMatchObject({
      total: 0,
      lastPage: 1,
      outOfRange: false,
      items: [],
    });
    const thirteen = Array.from({ length: 13 }, () => trip());
    expect(pageOf(thirteen, 2, 12)).toMatchObject({ lastPage: 2, outOfRange: false });
    expect(pageOf(thirteen, 2, 12).items).toHaveLength(1);
    expect(pageOf(thirteen, 3, 12)).toMatchObject({ lastPage: 2, outOfRange: true, items: [] });
  });

  it("gives the price range of the trips in scope and the price unit", () => {
    expect(priceRange([])).toBeNull();
    expect(priceRange([trip({ pricePiasters: 30000 }), trip({ pricePiasters: 450000 })])).toEqual({
      min: 30000,
      max: 450000,
    });
    expect(priceUnit({ childPricePiasters: null })).toBe("perPerson");
    expect(priceUnit({ childPricePiasters: 50000 })).toBe("perAdult");
  });
});

describe("card date line (AC-3)", () => {
  const next = (overrides: Partial<NextDeparture>): NextDeparture => ({
    tripId: "t",
    hasOpenDates: true,
    departureId: "d",
    departsAt: "2026-10-18T05:00:00+00:00",
    availableSeats: 10,
    ...overrides,
  });

  it("shows no dates, sold out, few seats, or seats available", () => {
    expect(dateLine(undefined)).toEqual({ kind: "none" });
    expect(
      dateLine(
        next({ hasOpenDates: false, departureId: null, departsAt: null, availableSeats: null }),
      ),
    ).toEqual({ kind: "none" });
    expect(dateLine(next({ departureId: null, departsAt: null, availableSeats: null }))).toEqual({
      kind: "soldOut",
    });
    // Spec 0019 AC-4: the next date only, never a seat count.
    expect(dateLine(next({ availableSeats: 2 }))).toEqual({
      kind: "next",
      departsAt: next({}).departsAt,
    });
  });

  it("formats the day in Egypt time, with the year only when it differs", () => {
    const now = new Date("2026-10-12T09:00:00Z");
    // 22:30 UTC on the 17th is already the 18th in Cairo (UTC+3 in October 2026).
    const late = formatCardDate("2026-10-17T22:30:00Z", "en", now);
    expect(late).toMatch(/18/);
    expect(late).not.toMatch(/2026/);
    expect(formatCardDate("2027-01-05T08:00:00Z", "en", now)).toMatch(/2027/);
    expect(formatCardDate("2026-10-18T08:00:00Z", "ar", now)).toMatch(/18/);
  });

  it("indexes rows by trip", () => {
    const rows = [next({ tripId: "a" }), next({ tripId: "b" })];
    expect(nextByTrip(rows).get("b")?.tripId).toBe("b");
  });
});

describe("home rows (AC-10 to AC-12)", () => {
  it("puts flagged trips first, newest first, then fills with the newest others", () => {
    const flaggedOld = trip({ isFeatured: true, firstPublishedAt: "2026-09-01T10:00:00+00:00" });
    const flaggedNew = trip({ isFeatured: true, firstPublishedAt: "2026-10-01T10:00:00+00:00" });
    const others = Array.from({ length: 6 }, (_, index) =>
      trip({ firstPublishedAt: `2026-08-${String(index + 10)}T10:00:00+00:00` }),
    );
    const row = featuredRow([...others, flaggedOld, flaggedNew], 6);
    expect(row).toHaveLength(6);
    expect(row.slice(0, 2)).toEqual([flaggedNew, flaggedOld]);
    expect(row[2]).toBe(others[5]);
    expect(featuredRow(others.slice(0, 2), 6)).toHaveLength(2);
  });

  it("lists destinations with trips alphabetically, own image first, else the newest cover", () => {
    const siwaOld = trip({
      firstPublishedAt: "2026-09-01T10:00:00+00:00",
      destination: {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
      cover: { path: "trips/old/cover.jpg", caption: null },
    });
    const siwaNew = trip({
      firstPublishedAt: "2026-10-01T10:00:00+00:00",
      destination: {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
      cover: { path: "trips/new/cover.jpg", caption: null },
    });
    const dahab = trip({
      destination: {
        id: "d1",
        slug: "dahab",
        name: "Dahab",
        nameAr: null,
        imagePath: "destinations/d1/own.jpg",
        imageCredit: { text: "Jane Doe, CC BY-SA 4.0", url: null },
      },
    });
    expect(destinationsWithTrips([siwaOld, dahab, siwaNew])).toEqual([
      {
        id: "d1",
        slug: "dahab",
        name: "Dahab",
        nameAr: null,
        tripCount: 1,
        imagePath: "destinations/d1/own.jpg",
        imageCredit: { text: "Jane Doe, CC BY-SA 4.0", url: null },
      },
      {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        tripCount: 2,
        imagePath: "trips/new/cover.jpg",
        imageCredit: null,
      },
    ]);
    expect(destinationsWithTrips([])).toEqual([]);
  });

  it("lists every destination on the home page, those with trips first (owner 2026-12-22)", () => {
    const giza = trip({
      destination: {
        id: "d2",
        slug: "giza",
        name: "Giza",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
      cover: { path: "trips/g/cover.jpg", caption: null },
    });
    const record = (id: string, name: string, imagePath: string | null) => ({
      id,
      slug: name.toLowerCase(),
      name,
      nameAr: null,
      imagePath,
      imageCredit: imagePath ? { text: "Credit", url: null } : null,
    });
    const records = [
      record("d3", "Siwa", null),
      record("d1", "Aswan", "destinations/d1/own.jpg"),
      record("d2", "Giza", null),
    ];
    expect(homeDestinations(records, [giza])).toEqual([
      {
        id: "d2",
        slug: "giza",
        name: "Giza",
        nameAr: null,
        tripCount: 1,
        imagePath: "trips/g/cover.jpg",
        imageCredit: null,
      },
      {
        id: "d1",
        slug: "aswan",
        name: "Aswan",
        nameAr: null,
        tripCount: 0,
        imagePath: "destinations/d1/own.jpg",
        imageCredit: { text: "Credit", url: null },
      },
      {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        tripCount: 0,
        imagePath: null,
        imageCredit: null,
      },
    ]);
    expect(homeDestinations([], [])).toEqual([]);
  });

  it("spotlights each agency once, by trip count, with the name shown on the page", () => {
    const zed = {
      id: "a1",
      slug: "zed-tours",
      officeArea: null,
      verifiedAt: null,
      name: "Zed Tours",
      nameAr: "أ رحلات",
      logoPath: null,
      tagline: "Nile cruises",
    };
    const alpha = {
      id: "a2",
      slug: "alpha-trips",
      officeArea: null,
      verifiedAt: null,
      name: "Alpha Trips",
      nameAr: null,
      logoPath: "agencies/a2/logo.png",
      tagline: null,
    };
    const trips = [trip({ agency: zed }), trip({ agency: alpha }), trip({ agency: zed })];
    expect(agencySpotlights(trips, "en", 6).map((agency) => agency.name)).toEqual([
      "Zed Tours",
      "Alpha Trips",
    ]);
    expect(agencySpotlights(trips, "en", 1)).toHaveLength(1);
    expect(agencySpotlights(trips, "ar", 6).map((agency) => agency.name)).toContain("أ رحلات");
    expect(agencyDisplayName(alpha, "ar")).toBe("Alpha Trips");
  });

  it("makes initials from up to two words", () => {
    expect(initials("Nile Cruises Egypt")).toBe("NC");
    expect(initials("  solo ")).toBe("S");
    expect(initials("رحلات البحر")).toBe("را");
  });
});

describe("search engine metadata (AC-15)", () => {
  it("prefixes Arabic paths, with the home page as /ar", () => {
    expect(publicPath("en", "/")).toBe("/");
    expect(publicPath("ar", "/")).toBe("/ar");
    expect(publicPath("ar", "/trips")).toBe("/ar/trips");
    expect(publicPath("en", "/destinations/dahab")).toBe("/destinations/dahab");
  });

  it("indexes plain lists and their later pages, never searched, filtered, sorted, or empty ones", () => {
    expect(listingIndexable(DEFAULT_LINK)).toBe(true);
    expect(listingIndexable({ ...DEFAULT_LINK, page: 2 })).toBe(true);
    expect(listingIndexable({ ...DEFAULT_LINK, q: "nile" })).toBe(false);
    expect(listingIndexable({ ...DEFAULT_LINK, sort: "price_desc" })).toBe(false);
    expect(listingIndexable({ ...DEFAULT_LINK, dur: ["multi"] })).toBe(false);
    expect(listingIndexable({ ...DEFAULT_LINK, dest: "dahab" })).toBe(false);
    expect(listingIndexable(DEFAULT_LINK, true)).toBe(false);
  });

  it("points the canonical at the page itself with alternates in both languages", () => {
    const metadata = pageMetadata({
      locale: "ar",
      brandName: "Leal",
      title: "Dahab trips | Leal",
      description: "Trips in Dahab",
      path: "/destinations/dahab",
      search: "?page=2",
      indexable: true,
      ogImage: null,
    });
    expect(metadata.alternates).toEqual({
      canonical: "/ar/destinations/dahab?page=2",
      languages: {
        en: "/destinations/dahab?page=2",
        ar: "/ar/destinations/dahab?page=2",
        "x-default": "/destinations/dahab?page=2",
      },
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it("shares the branded preview image unless the page has its own photo (spec 0018 follow up)", () => {
    const input = {
      locale: "en" as const,
      brandName: "Leal",
      title: "About Leal",
      description: "About",
      path: "/about",
      search: "",
      indexable: true,
    };
    const fallback = pageMetadata({ ...input, ogImage: null });
    expect(fallback.openGraph?.images).toEqual([
      { url: "/share-image.png", width: 1200, height: 630, alt: "Leal" },
    ]);
    expect(fallback.twitter).toEqual({ card: "summary_large_image", images: ["/share-image.png"] });
    const own = pageMetadata({ ...input, ogImage: { url: "https://cdn.example/hero.jpg" } });
    expect(own.openGraph?.images).toEqual([{ url: "https://cdn.example/hero.jpg" }]);
    expect(own.twitter).toEqual({
      card: "summary_large_image",
      images: ["https://cdn.example/hero.jpg"],
    });
  });

  it("lists home, the listings, the destinations index, about, contact, destinations and agencies with trips, trips, and the legal pages in both languages", () => {
    const base = new URL("https://leal.world");
    const a = trip({ slug: "nile-felucca", updatedAt: "2026-10-03T10:00:00+00:00" });
    const b = trip({
      slug: "siwa-oasis",
      updatedAt: "2026-10-09T10:00:00+00:00",
      destination: {
        id: "d3",
        slug: "siwa",
        name: "Siwa",
        nameAr: null,
        imagePath: null,
        imageCredit: null,
      },
    });
    const entries = sitemapEntries([a, b], base);
    const urls = entries.map((entry) => entry.url);
    expect(urls).toEqual([
      "https://leal.world/",
      "https://leal.world/ar",
      "https://leal.world/trips",
      "https://leal.world/ar/trips",
      "https://leal.world/agencies",
      "https://leal.world/ar/agencies",
      "https://leal.world/destinations",
      "https://leal.world/ar/destinations",
      "https://leal.world/about",
      "https://leal.world/ar/about",
      "https://leal.world/contact",
      "https://leal.world/ar/contact",
      "https://leal.world/destinations/dahab",
      "https://leal.world/ar/destinations/dahab",
      "https://leal.world/destinations/siwa",
      "https://leal.world/ar/destinations/siwa",
      "https://leal.world/agencies/agency-one",
      "https://leal.world/ar/agencies/agency-one",
      "https://leal.world/trips/nile-felucca",
      "https://leal.world/ar/trips/nile-felucca",
      "https://leal.world/trips/siwa-oasis",
      "https://leal.world/ar/trips/siwa-oasis",
      "https://leal.world/terms",
      "https://leal.world/ar/terms",
      "https://leal.world/privacy",
      "https://leal.world/ar/privacy",
      "https://leal.world/cancellation-policy",
      "https://leal.world/ar/cancellation-policy",
    ]);
    expect(entries.find((entry) => entry.url.endsWith("/ar/privacy"))?.lastModified).toBe(
      "2026-11-06",
    );
    expect(entries[0]?.lastModified).toBe("2026-10-09T10:00:00+00:00");
    expect(entries.find((entry) => entry.url.endsWith("/destinations/dahab"))?.lastModified).toBe(
      "2026-10-03T10:00:00+00:00",
    );
    // Spec 0006 AC-12: an agency is dated by its newest visible trip, the list by the newest of all.
    expect(entries.find((entry) => entry.url.endsWith("/agencies/agency-one"))?.lastModified).toBe(
      "2026-10-09T10:00:00+00:00",
    );
    expect(entries.find((entry) => entry.url.endsWith("/ar/agencies"))?.lastModified).toBe(
      "2026-10-09T10:00:00+00:00",
    );
    expect(entries[3]?.alternates).toEqual({
      languages: { en: "https://leal.world/trips", ar: "https://leal.world/ar/trips" },
    });
  });

  it("keeps staff, checkout, booking, and API paths out of crawlers in both languages", () => {
    const robots = robotsRules(new URL("https://leal.world"));
    const rule = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
    expect(rule?.disallow).toEqual(
      expect.arrayContaining(["/admin", "/ar/admin", "/checkout", "/ar/bookings", "/api"]),
    );
    expect(rule?.allow).toBe("/");
    expect(robots.sitemap).toBe("https://leal.world/sitemap.xml");
  });
});

// AC-1: anything that is not a whole number above 0 is page 1; `Number()` alone would read these.
describe("page number strictness (AC-1)", () => {
  it("counts only plain digits", () => {
    for (const raw of ["1e3", "0x10", " 5 ", "+5", "-2", "1.5", "5.0", "", "abc"]) {
      expect(parseListingParams({ page: raw }).page, raw).toBe(1);
    }
    expect(parseListingParams({ page: "7" }).page).toBe(7);
    expect(parseListingParams({ page: "007" }).page).toBe(7);
    expect(parseListingParams({ page: "0" }).page).toBe(1);
    expect(parseListingParams({ page: "99999" }).page).toBe(PAGE_MAX + 1);
  });
});

// AC-19, rule 9: the language switch is an allowlist, so a token never crosses to the other language.
describe("languageSwitchQuery (AC-19)", () => {
  it("keeps the listing parameters, repeated keys included", () => {
    expect(
      languageSwitchQuery("?q=safari&dur=half&dur=multi&min=100&max=900&sort=price_asc&page=2"),
    ).toEqual({
      q: "safari",
      dur: ["half", "multi"],
      min: "100",
      max: "900",
      sort: "price_asc",
      page: "2",
    });
    expect(languageSwitchQuery("cur=USD")).toEqual({ cur: "USD" });
  });

  it("drops tokens, signed values, contact details, and anything unknown", () => {
    expect(
      languageSwitchQuery("?q=anna&token=secret&ct=signed&email=a%40b.c&phone=0100&code=1&x=1"),
    ).toEqual({ q: "anna" });
    expect(languageSwitchQuery("?token=secret")).toEqual({});
  });

  it("keeps the trip list on /compare only (spec 0008 AC-8)", () => {
    expect(languageSwitchQuery("?trips=a,b&cur=USD&q=x&token=t", "/compare")).toEqual({
      trips: "a,b",
      cur: "USD",
    });
    expect(languageSwitchQuery("?trips=a,b&q=x", "/trips")).toEqual({ q: "x" });
    expect(languageSwitchQuery("")).toEqual({});
  });
});

describe("home numbers and spotlights (spec 0013)", () => {
  const verified = {
    ...trip().agency,
    id: "a2",
    slug: "agency-two",
    verifiedAt: "2026-11-20T10:00:00Z",
  };
  const luxor = {
    id: "d2",
    slug: "luxor",
    name: "Luxor",
    nameAr: null,
    imagePath: null,
    imageCredit: null,
  };

  it("counts only what the visible trips show", () => {
    expect(homeNumbers([])).toEqual({
      trips: 0,
      agencies: 0,
      destinations: 0,
      verifiedAgencies: 0,
    });
    const trips = [
      trip(),
      trip({ agency: verified }),
      trip({ agency: verified, destination: luxor }),
    ];
    expect(homeNumbers(trips)).toEqual({
      trips: 3,
      agencies: 2,
      destinations: 2,
      verifiedAgencies: 1,
    });
  });
});

describe("agency spotlight (spec 0013)", () => {
  it("puts verified agencies first, then by trips, with the newest cover", () => {
    const plain = { ...trip().agency, id: "p", slug: "plain", name: "Plain" };
    const checked = {
      ...trip().agency,
      id: "v",
      slug: "checked",
      name: "Checked",
      verifiedAt: "2026-11-20T10:00:00Z",
    };
    const older = trip({ agency: plain, firstPublishedAt: "2026-09-01T10:00:00+00:00" });
    const newer = trip({ agency: plain, firstPublishedAt: "2026-11-01T10:00:00+00:00" });
    const spots = agencySpotlights([older, newer, trip({ agency: checked })], "en", 5);
    expect(spots.map((s) => [s.slug, s.tripCount])).toEqual([
      ["checked", 1],
      ["plain", 2],
    ]);
    expect(spots[1]!.coverPath).toBe(newer.cover!.path);
    expect(agencySpotlights([older], "en", 0)).toEqual([]);
  });
});

describe("photoCredit (spec 0026)", () => {
  it("is null without a credit text, and keeps the link with one", () => {
    expect(photoCredit(null, null)).toBeNull();
    expect(photoCredit("", "https://example.com/a")).toBeNull();
    expect(photoCredit("Jane Doe, CC0", null)).toEqual({ text: "Jane Doe, CC0", url: null });
  });
});
