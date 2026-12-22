import { describe, expect, it } from "vitest";
import { agencyTaglineSchema, createAgencySchema, updateAgencySchema } from "@/lib/admin/schemas";
import type { ListingTrip } from "@/lib/discovery/listing";
import { listingQuery } from "@/lib/discovery/params";
import { containsContact } from "./contact";
import {
  agenciesFromTrips,
  type AgencySummary,
  agencyList,
  matchesAgencySearch,
  sortAgencies,
} from "./listing";
import { agencyListLink, parseAgencyListParams } from "./params";
import {
  type AgencyMediaItem,
  agencyListIndexable,
  agencyOgImage,
  descriptionFromAbout,
  profileIndexable,
} from "./profile";
import {
  addAgencyMediaSchema,
  agencyMediaCaptionSchema,
  agencyProfileSchema,
  foundedYearMax,
  isAgencyMediaPath,
  isLogoPath,
  prepareAgencyMediaSchema,
  prepareLogoUploadSchema,
  setLogoSchema,
} from "./schemas";

// Spec 0006 slice 08a: the pure pieces behind the agency list, the profile, and the admin forms.

const AGENCY = "a0000000-0000-4000-8000-000000000801";
const OTHER = "a0000000-0000-4000-8000-000000000802";
const UUID = "e0000000-0000-4000-8000-000000000001";

function issue(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? null : (result.error?.issues[0]?.message ?? null);
}

let sequence = 0;
function trip(agency: Partial<ListingTrip["agency"]> = {}, overrides: Partial<ListingTrip> = {}) {
  sequence += 1;
  const id = `c0000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
  const value: ListingTrip = {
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
      ...agency,
    },
    destination: {
      id: "d1",
      slug: "dahab",
      name: "Dahab",
      nameAr: null,
      imagePath: null,
      imageCredit: null,
    },
    cover: null,
    ...overrides,
  };
  return value;
}

describe("contact details in public agency text (AC-7)", () => {
  it.each([
    ["an email address", "Write to bookings@agency-one.test any time."],
    ["a scheme", "See https://agency.test/trips"],
    ["www", "Find us at www.agency-one.test"],
    ["a bare .com name", "Book on agency-one.com today."],
    ["an Egyptian suffix", "nile-tours.eg"],
    ["a social page", "facebook.com/nile.tours"],
    ["a phone with spaces", "Call +20 100 123 4567."],
    ["a phone with brackets and dashes", "Office: (010) 0123-4567"],
    ["a phone with dots", "0100.123.4567"],
    ["nine digits in a row", "Permit 123456789"],
    ["Arabic digits", "اتصل ٠١٠٠١٢٣٤٥٦٧"],
    // Hardening (security review 08a, finding 2); the same list is in pgTAP 080.
    ["zero width spaces in a phone", "Call 0100\u200B123\u200B4567"],
    ["a word joiner in a web address", "niletours\u2060.com"],
    ["a soft hyphen in a web address", "nile\u00ADtours.com"],
    ["a bidi override", "\u202Emoc.sruotelin\u202C"],
    ["a phone with slashes", "0100/123/4567"],
    ["a phone with underscores", "0100_123_4567"],
    ["a phone with en dashes", "0100\u2013123\u20134567"],
    ["a phone with spaced slashes", "0100 / 123 / 4567"],
    ["fullwidth digits", "０１００１２３４５６７"],
    ["a fullwidth dot", "niletours．com"],
    ["a link page", "linktr.ee/niletours"],
    ["a social handle", "Instagram @niletours"],
    ["a spelled out address", "bookings [at] niletours [dot] com"],
    ["a phone split by long space runs", "Call 0100     123     4567"],
    ["a phone split by tabs", "0100\t\t\t\t123\t\t\t\t4567"],
    ["a phone split by spaced dashes", "0100 - - - 123 - - - 4567"],
    [
      "keycap digits",
      "0\uFE0F\u20E31\uFE0F\u20E30\uFE0F\u20E30\uFE0F\u20E31\uFE0F\u20E32\uFE0F\u20E33\uFE0F\u20E34\uFE0F\u20E35\uFE0F\u20E36\uFE0F\u20E37\uFE0F\u20E3",
    ],
    ["variation selectors in a phone", "0100\uFE0F123\uFE0F4567"],
    ["a direction mark beside the dot", "\u200Fcom\u200F.\u200Fniletours"],
    ["a bracketed dot", "niletours[.]com"],
    ["dot com spelled out", "bookings at niletours dot com"],
    ["a space before the dot", "niletours .com"],
    ["a handle after a colon", "IG:@niletours"],
    ["an ideographic full stop", "niletours\u3002com"],
    ["a phone with tatweel", "٠١٠٠ـ١٢٣ـ٤٥٦٧"],
  ])("refuses %s", (_label, text) => {
    expect(containsContact(text)).toBe(true);
  });

  it.each([
    ["ordinary text with numbers", "Since 1998: 25 guides, 3 boats, and reef permit 12345678."],
    ["years separated by commas", "Founded 1998, renewed 2005, 2010, and 2015."],
    ["prices", "From 1,500 EGP per person, 2,000 EGP on weekends."],
    ["an abbreviation", "Gear included, e.g. fins and masks."],
    ["a missing space before a travel word", "Two boats.Tours leave at 8."],
    ["a company suffix", "Nile Tours Co. runs desert trips."],
    ["an at sign alone", "Meet us @ the marina"],
    ["a list of times", "Departures at 08:00, 09:30, 11:00, and 14:00."],
    ["a list of numbers", "Boats leave at 8, 9, 10, 11, and 12."],
    ["Arabic wrapped in an embedding", "\u202Bرحلات دهب\u202C"],
    ["Arabic in an isolate", "Trips in \u2068دهب\u2069 and Siwa"],
    ["Arabic with harakat", "رحلاتٌ إلى دَهَب"],
    ["a sentence ending before a suffix word", "We visit Siwa. Info is at the desk."],
    ["Arabic text with direction marks", "رحلات \u200Fدهب \u200Eand Siwa"],
    ["nothing", ""],
  ])("allows %s", (_label, text) => {
    expect(containsContact(text)).toBe(false);
  });

  it("stays fast on long text without an address (security review 08a)", () => {
    const started = performance.now();
    expect(containsContact(`a@${"b".repeat(40_000)}`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("treats a missing value as clean", () => {
    expect(containsContact(null)).toBe(false);
    expect(containsContact(undefined)).toBe(false);
  });

  it("guards the agency title too", () => {
    const parse = (tagline: string) => agencyTaglineSchema.safeParse({ id: AGENCY, tagline });
    expect(issue(parse("Call 01001234567"))).toBe("contact_in_text");
    expect(parse("Nile cruise operator").data?.tagline).toBe("Nile cruise operator");
  });
});

describe("the profile form (AC-7)", () => {
  const now = new Date("2026-11-19T10:00:00Z");
  const parse = (fields: Partial<Record<"about" | "officeArea" | "foundedYear", string>>) =>
    agencyProfileSchema(now).safeParse({
      id: AGENCY,
      about: "",
      officeArea: "",
      foundedYear: "",
      ...fields,
    });

  it("trims text, keeps paragraphs, and clears blank fields", () => {
    const result = parse({
      about: "  First line.\r\n\r\nSecond.  ",
      officeArea: "  Dahab,   South Sinai ",
    });
    expect(result.data).toEqual({
      id: AGENCY,
      about: "First line.\n\nSecond.",
      officeArea: "Dahab, South Sinai",
      foundedYear: null,
    });
    expect(parse({}).data).toEqual({
      id: AGENCY,
      about: null,
      officeArea: null,
      foundedYear: null,
    });
  });

  it("caps About at 2000 characters and the area at 120", () => {
    expect(parse({ about: "x".repeat(2000) }).success).toBe(true);
    expect(issue(parse({ about: "x".repeat(2001) }))).toBe("invalid_about");
    expect(parse({ officeArea: "x".repeat(120) }).success).toBe(true);
    expect(issue(parse({ officeArea: "x".repeat(121) }))).toBe("invalid_office_area");
  });

  it("refuses contact details in About and the office area (Q27)", () => {
    expect(issue(parse({ about: "Mail us at hello@agency.test" }))).toBe("contact_in_text");
    expect(issue(parse({ officeArea: "Dahab, WhatsApp 0100 123 4567" }))).toBe("contact_in_text");
  });

  it("refuses contact details in either name (Q27)", () => {
    const rename = (name: string, nameAr = "") =>
      updateAgencySchema.safeParse({ id: AGENCY, name, nameAr });
    expect(issue(rename("NileTours.com"))).toBe("contact_in_text");
    expect(issue(rename("Nile Tours", "نايل info@niletours.test"))).toBe("contact_in_text");
    expect(rename("Nile Tours", "رحلات النيل").success).toBe(true);
    expect(
      issue(createAgencySchema.safeParse({ slug: "call", name: "Call 0100 123 4567", nameAr: "" })),
    ).toBe("contact_in_text");
  });

  it("takes a founding year from 1900 to the current year in Cairo", () => {
    expect(parse({ foundedYear: "1900" }).data?.foundedYear).toBe(1900);
    expect(parse({ foundedYear: " 2026 " }).data?.foundedYear).toBe(2026);
    for (const bad of ["1899", "2027", "19a8", "98", "2026.0", "-1990"]) {
      expect(issue(parse({ foundedYear: bad })), bad).toBe("invalid_founded_year");
    }
  });

  it("uses the Cairo calendar for the current year", () => {
    // 22:30 UTC on 31 December is already 1 January in Cairo.
    expect(foundedYearMax(new Date("2026-12-31T22:30:00Z"))).toBe(2027);
    expect(foundedYearMax(new Date("2026-12-31T21:30:00Z"))).toBe(2026);
  });

  it("refuses an id that is not a uuid", () => {
    expect(
      issue(
        agencyProfileSchema(now).safeParse({ id: "x", about: "", officeArea: "", foundedYear: "" }),
      ),
    ).toBe("not_found");
  });
});

describe("logo and media inputs (AC-7, AC-8)", () => {
  it("prepares a logo for JPEG, PNG, or WebP files of at most 1 MiB", () => {
    const parse = (contentType: string, byteSize: number) =>
      prepareLogoUploadSchema.safeParse({ agencyId: AGENCY, contentType, byteSize });
    expect(parse("image/png", 1024 * 1024).success).toBe(true);
    expect(issue(parse("image/png", 1024 * 1024 + 1))).toBe("too_large");
    expect(issue(parse("image/svg+xml", 1000))).toBe("invalid_type");
    expect(issue(parse("image/heic", 1000))).toBe("invalid_type");
  });

  it("saves only a logo path in the agency's own folder, or none", () => {
    expect(isLogoPath(AGENCY, `agencies/${AGENCY}/logo-${UUID}.webp`)).toBe(true);
    expect(isLogoPath(AGENCY, `agencies/${OTHER}/logo-${UUID}.webp`)).toBe(false);
    expect(isLogoPath(AGENCY, `agencies/${AGENCY}/${UUID}.jpg`)).toBe(false);
    // A malformed id never becomes part of a pattern (it used to throw on "(").
    expect(isLogoPath("(", "agencies/(/logo-x.png")).toBe(false);
    expect(issue(setLogoSchema.safeParse({ agencyId: "(", path: "x" }))).toBe("not_found");
    expect(setLogoSchema.safeParse({ agencyId: AGENCY, path: null }).success).toBe(true);
    expect(
      issue(
        setLogoSchema.safeParse({ agencyId: AGENCY, path: `agencies/${OTHER}/logo-${UUID}.png` }),
      ),
    ).toBe("upload_missing");
  });

  it("prepares media with the trip rules: JPEG photos up to 5 MB, MP4 videos up to 25 MB", () => {
    const parse = (kind: string, contentType: string, byteSize: number, posterBytes?: number) =>
      prepareAgencyMediaSchema.safeParse({
        agencyId: AGENCY,
        kind,
        contentType,
        byteSize,
        posterBytes,
      });
    expect(parse("photo", "image/jpeg", 5 * 1024 * 1024).success).toBe(true);
    expect(issue(parse("photo", "image/jpeg", 5 * 1024 * 1024 + 1))).toBe("too_large");
    expect(issue(parse("photo", "image/png", 1000))).toBe("invalid_type");
    expect(parse("video", "video/mp4", 25 * 1024 * 1024, 1024 * 1024).success).toBe(true);
    expect(issue(parse("video", "video/quicktime", 1000, 10))).toBe("invalid_type");
    // Spec 0027: a video's poster is signed for its size too, and stays within 1 MB.
    expect(issue(parse("video", "video/mp4", 1000))).toBe("invalid_input");
    expect(issue(parse("video", "video/mp4", 1000, 1024 * 1024 + 1))).toBe("too_large");
  });

  it("registers only files in the agency's own folder, videos with their poster", () => {
    const photo = `agencies/${AGENCY}/${UUID}.jpg`;
    expect(isAgencyMediaPath(AGENCY, photo, "photo")).toBe(true);
    expect(isAgencyMediaPath(AGENCY, `agencies/${AGENCY}/logo-${UUID}.jpg`, "photo")).toBe(false);
    const parse = (fields: Record<string, unknown>) =>
      addAgencyMediaSchema.safeParse({ agencyId: AGENCY, width: 800, height: 600, ...fields });
    expect(
      parse({ kind: "photo", path: photo, posterPath: "ignored" }).data?.posterPath,
    ).toBeNull();
    expect(issue(parse({ kind: "photo", path: `agencies/${OTHER}/${UUID}.jpg` }))).toBe(
      "upload_missing",
    );
    const video = `agencies/${AGENCY}/${UUID}.mp4`;
    const poster = `agencies/${AGENCY}/${UUID}-poster.jpg`;
    expect(parse({ kind: "video", path: video, posterPath: poster }).success).toBe(true);
    expect(issue(parse({ kind: "video", path: video }))).toBe("upload_missing");
  });

  it("checks captions for length and contact details", () => {
    const parse = (caption: string) =>
      agencyMediaCaptionSchema.safeParse({ mediaId: UUID, caption });
    expect(parse("  Our office  ").data?.caption).toBe("Our office");
    expect(parse("   ").data?.caption).toBeNull();
    expect(issue(parse("x".repeat(161)))).toBe("invalid_caption");
    expect(issue(parse("See www.agency.test"))).toBe("contact_in_text");
  });
});

describe("the agency list (AC-1 to AC-3)", () => {
  const nile = { id: "a1", slug: "nile-cruises", name: "Nile Cruises", officeArea: "Luxor" };
  const alpha = { id: "a2", slug: "alpha-trips", name: "Alpha Trips", nameAr: "ي رحلات" };
  const zed = { id: "a3", slug: "zed-tours", name: "Zed Tours", tagline: "Desert safari" };

  it("lists each agency with a visible trip once, with its trip count and newest update", () => {
    const trips = [
      trip(nile, { updatedAt: "2026-10-02T10:00:00+00:00" }),
      trip(alpha),
      trip(nile, { updatedAt: "2026-10-05T10:00:00+00:00" }),
    ];
    const agencies = agenciesFromTrips(trips);
    expect(agencies.map((agency) => [agency.slug, agency.tripCount, agency.lastModified])).toEqual([
      ["nile-cruises", 2, "2026-10-05T10:00:00+00:00"],
      ["alpha-trips", 1, "2026-10-01T10:00:00+00:00"],
    ]);
    expect(agencies[0]?.officeArea).toBe("Luxor");
    expect(agenciesFromTrips([])).toEqual([]);
  });

  it("gives each agency the cover of its newest trip that has one, else none", () => {
    const cover = (path: string) => ({ path, caption: null });
    const trips = [
      trip(nile, { firstPublishedAt: "2026-10-01T10:00:00+00:00", cover: cover("old.jpg") }),
      trip(nile, { firstPublishedAt: "2026-10-09T10:00:00+00:00", cover: cover("new.jpg") }),
      trip(nile, { firstPublishedAt: "2026-10-20T10:00:00+00:00", cover: null }),
      trip(alpha),
    ];
    expect(agenciesFromTrips(trips).map((agency) => [agency.slug, agency.coverPath])).toEqual([
      ["nile-cruises", "new.jpg"],
      ["alpha-trips", null],
    ]);
  });

  it("sorts by the name shown on the page, in that language, with ties by slug", () => {
    const agencies = agenciesFromTrips([trip(zed), trip(nile), trip(alpha)]);
    expect(sortAgencies(agencies, "en").map((agency) => agency.slug)).toEqual([
      "alpha-trips",
      "nile-cruises",
      "zed-tours",
    ]);
    // On Arabic pages Alpha shows its Arabic name ("ي رحلات"), and the Arabic collator puts Arabic
    // script before Latin, whatever the letter.
    expect(sortAgencies(agencies, "ar").map((agency) => agency.slug)).toEqual([
      "alpha-trips",
      "nile-cruises",
      "zed-tours",
    ]);
    expect(sortAgencies(agencies, "ar")[0]?.nameAr).toBe("ي رحلات");
    const twins = agenciesFromTrips([
      trip({ id: "b2", slug: "same-b", name: "Same" }),
      trip({ id: "b1", slug: "same-a", name: "Same" }),
    ]);
    expect(sortAgencies(twins, "en").map((agency) => agency.slug)).toEqual(["same-a", "same-b"]);
  });

  it("matches every word against the name, Arabic name, title, or office area", () => {
    const [agency] = agenciesFromTrips([
      trip({
        id: "a9",
        slug: "red-sea",
        name: "Red Sea Divers",
        nameAr: "غواصو البحر",
        tagline: "Dive centre",
        officeArea: "Hurghada Marina",
      }),
    ]);
    const summary = agency as AgencySummary;
    expect(matchesAgencySearch(summary, ["red", "marina"])).toBe(true);
    expect(matchesAgencySearch(summary, ["centre"])).toBe(true);
    expect(matchesAgencySearch(summary, ["البحر"])).toBe(true);
    expect(matchesAgencySearch(summary, ["red", "luxor"])).toBe(false);
    expect(matchesAgencySearch(summary, [])).toBe(true);
  });

  it("filters and sorts in one step", () => {
    const trips = [trip(zed), trip(nile), trip(alpha)];
    expect(agencyList(trips, ["desert"], "en").map((agency) => agency.slug)).toEqual(["zed-tours"]);
    expect(agencyList(trips, [], "en")).toHaveLength(3);
  });

  it("reads only the search text and the page from the address", () => {
    expect(parseAgencyListParams({ q: "  Red   Sea ", page: "2", sort: "price_asc" })).toEqual({
      q: "Red Sea",
      words: ["red", "sea"],
      dest: null,
      verified: false,
      page: 2,
    });
    expect(parseAgencyListParams({ q: ["nile", "other"], page: "1e3" })).toEqual({
      q: "nile",
      words: ["nile"],
      dest: null,
      verified: false,
      page: 1,
    });
    expect(listingQuery(agencyListLink({ q: "red sea", page: 3 }))).toBe("?q=red+sea&page=3");
    expect(listingQuery(agencyListLink({ q: "", page: 1 }))).toBe("");
  });

  it("reads the destination and verified filters and keeps them in links", () => {
    const state = parseAgencyListParams({ dest: " Dahab ", verified: "1", page: "2" });
    expect(state).toMatchObject({ dest: "dahab", verified: true, page: 2 });
    expect(parseAgencyListParams({ dest: "../x", verified: "yes" })).toMatchObject({
      dest: null,
      verified: false,
    });
    expect(listingQuery(agencyListLink(state))).toBe("?dest=dahab&verified=1&page=2");
  });

  it("filters by destination and by the Verified Provider mark", () => {
    const luxor = {
      id: "d2",
      slug: "luxor",
      name: "Luxor",
      nameAr: null,
      imagePath: null,
      imageCredit: null,
    };
    const trips = [
      trip(zed),
      trip(nile, { destination: luxor }),
      trip(nile),
      trip({ ...alpha, verifiedAt: "2026-11-20T00:00:00Z" }),
    ];
    const slugs = (filters: Parameters<typeof agencyList>[3]) =>
      agencyList(trips, [], "en", filters).map((agency) => agency.slug);
    expect(slugs({ dest: "luxor" })).toEqual(["nile-cruises"]);
    expect(agencyList(trips, [], "en", { dest: "luxor" })[0]?.tripCount).toBe(2);
    expect(slugs({ verified: true })).toEqual(["alpha-trips"]);
    expect(slugs({ dest: "luxor", verified: true })).toEqual([]);
    expect(slugs({})).toHaveLength(3);
  });
});

describe("the profile's search engine decisions (AC-12)", () => {
  it("cuts About at a word boundary within 150 characters, with no ellipsis", () => {
    expect(descriptionFromAbout(null)).toBeNull();
    expect(descriptionFromAbout("  \n ")).toBeNull();
    expect(descriptionFromAbout("Short   text.\n\nTwo lines.")).toBe("Short text. Two lines.");
    const words = "word ".repeat(40).trim(); // 199 characters
    const cut = descriptionFromAbout(words) ?? "";
    expect(cut.length).toBeLessThanOrEqual(150);
    expect(cut.endsWith("word")).toBe(true);
    // A cut that lands right before a space keeps all 150 characters.
    const exact = `${"x".repeat(150)} tail`;
    expect(descriptionFromAbout(exact)).toBe("x".repeat(150));
    // One long word cannot be cut at a boundary: hard cut.
    expect(descriptionFromAbout("y".repeat(200))).toBe("y".repeat(150));
  });

  it("uses the first photo for the share image, else the logo, else nothing", () => {
    const video: AgencyMediaItem = {
      id: "m1",
      kind: "video",
      storagePath: "agencies/a/v.mp4",
      posterPath: "agencies/a/v-poster.jpg",
      width: 1280,
      height: 720,
      caption: null,
    };
    const photo: AgencyMediaItem = {
      ...video,
      id: "m2",
      kind: "photo",
      storagePath: "agencies/a/p.jpg",
      posterPath: null,
    };
    expect(agencyOgImage([video, photo], "agencies/a/logo.png")).toEqual({
      path: "agencies/a/p.jpg",
      width: 1280,
      height: 720,
    });
    expect(agencyOgImage([video], "agencies/a/logo.png")).toEqual({ path: "agencies/a/logo.png" });
    expect(agencyOgImage([], null)).toBeNull();
  });

  it("indexes plain profiles with trips, never searched, filtered, sorted, or empty ones", () => {
    const plain = agencyListLink({ q: "", page: 1 });
    expect(profileIndexable(plain, true)).toBe(true);
    expect(profileIndexable({ ...plain, page: 2 }, true)).toBe(true);
    expect(profileIndexable({ ...plain, q: "safari" }, true)).toBe(false);
    expect(profileIndexable({ ...plain, sort: "price_asc" }, true)).toBe(false);
    expect(profileIndexable(plain, false)).toBe(false);
    expect(agencyListIndexable({ q: "" })).toBe(true);
    expect(agencyListIndexable({ q: "nile" })).toBe(false);
    expect(agencyListIndexable({ q: "", dest: "dahab" })).toBe(false);
    expect(agencyListIndexable({ q: "", verified: true })).toBe(false);
  });
});
