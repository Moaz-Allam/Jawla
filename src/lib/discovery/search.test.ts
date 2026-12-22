import { describe, expect, it } from "vitest";
import { type ListingTrip, matchesSearch } from "./listing";
import { searchWords } from "./params";
import { foldSearchText } from "./search-text";
import { buildSuggestIndex, suggest } from "./suggestions";

// Owner 2026-12-21: Arabic search, and suggestions as the visitor types ("daha" offers Dahab).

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
      nameAr: "وكالة واحد",
      logoPath: null,
      tagline: null,
      officeArea: null,
      verifiedAt: null,
    },
    destination: {
      id: "d1",
      slug: "dahab",
      name: "Dahab",
      nameAr: "دهب",
      imagePath: null,
      imageCredit: null,
    },
    cover: null,
    ...overrides,
  };
}

const hurghada = {
  id: "d2",
  slug: "hurghada",
  name: "Hurghada",
  nameAr: "الغردقة",
  imagePath: null,
  imageCredit: null,
};

describe("search text folding", () => {
  it("folds case, accents, harakat, the tatweel, and Arabic letter forms", () => {
    expect(foldSearchText("DAHAB")).toBe("dahab");
    expect(foldSearchText("Café")).toBe("cafe");
    expect(foldSearchText("الغردقة")).toBe(foldSearchText("الغردقه"));
    expect(foldSearchText("أسوان")).toBe(foldSearchText("اسوان"));
    expect(foldSearchText("إسكندرية")).toBe("اسكندريه");
    expect(foldSearchText("آثار")).toBe("اثار");
    expect(foldSearchText("مَرْسَى")).toBe("مرسي");
    expect(foldSearchText("رحـــلة")).toBe("رحله");
    expect(searchWords("رحلات  الغردقة")).toEqual(["رحلات", "الغردقه"]);
  });

  it("finds trips by their Arabic title, summary, and destination name", () => {
    const sample = trip({
      title: "Desert Safari",
      titleAr: "رحلة سفاري الصحراء",
      summaryAr: "دراجات رباعية وقت الغروب",
      destination: hurghada,
    });
    expect(matchesSearch(sample, searchWords("الغردقة"))).toBe(true);
    expect(matchesSearch(sample, searchWords("غردقه"))).toBe(true);
    expect(matchesSearch(sample, searchWords("سفاري"))).toBe(true);
    expect(matchesSearch(sample, searchWords("الغروب"))).toBe(true);
    expect(matchesSearch(sample, searchWords("سفاري الغردقة"))).toBe(true);
    expect(matchesSearch(sample, searchWords("سفاري الأقصر"))).toBe(false);
    expect(matchesSearch(sample, searchWords("hurghada safari"))).toBe(true);
  });
});

describe("search suggestions", () => {
  const trips = [
    trip({ slug: "blue-hole", title: "Blue Hole snorkeling", titleAr: "سنوركل البلو هول" }),
    trip({ slug: "canyon", title: "Colored Canyon", titleAr: null }),
    trip({ slug: "safari", title: "Desert Safari", destination: hurghada }),
  ];
  const index = buildSuggestIndex(trips);

  it("builds one entry per destination and agency, with trip counts", () => {
    expect(index.destinations).toEqual([
      { slug: "dahab", name: "Dahab", nameAr: "دهب", tripCount: 2 },
      { slug: "hurghada", name: "Hurghada", nameAr: "الغردقة", tripCount: 1 },
    ]);
    expect(index.agencies).toHaveLength(1);
    expect(index.trips).toHaveLength(3);
  });

  it("offers the destination first, then its trips, for a partial name", () => {
    const results = suggest(index, "daha", "en");
    expect(results.map((s) => [s.kind, s.href])).toEqual([
      ["destination", "/destinations/dahab"],
      ["trip", "/trips/blue-hole"],
      ["trip", "/trips/canyon"],
    ]);
    expect(results[0]).toMatchObject({ label: "Dahab", lang: "en", detail: { count: 2 } });
    expect(results[1]?.detail).toEqual({ text: "Dahab", lang: "en" });
  });

  it("matches Arabic names and shows Arabic labels on Arabic pages", () => {
    const results = suggest(index, "دهب", "ar");
    expect(results[0]).toMatchObject({ kind: "destination", label: "دهب", lang: "ar" });
    expect(results.find((s) => s.href === "/trips/blue-hole")?.label).toBe("سنوركل البلو هول");
    // No Arabic title: the English one, marked English.
    expect(results.find((s) => s.href === "/trips/canyon")).toMatchObject({
      label: "Colored Canyon",
      lang: "en",
    });
    expect(suggest(index, "الغردقه", "ar")[0]?.href).toBe("/destinations/hurghada");
  });

  it("ranks names that start with the text before names that only contain it", () => {
    const results = suggest(index, "can", "en");
    expect(results.map((s) => s.href)).toEqual(["/trips/canyon"]);
    expect(suggest(index, "safari", "en").map((s) => s.href)).toEqual(["/trips/safari"]);
    expect(suggest(index, "agency", "en")).toEqual([
      {
        kind: "agency",
        href: "/agencies/agency-one",
        label: "Agency One",
        lang: "en",
        detail: null,
      },
    ]);
  });

  it("offers nothing under two characters or without a match, and at most eight", () => {
    expect(suggest(index, "d", "en")).toEqual([]);
    expect(suggest(index, "  ", "en")).toEqual([]);
    expect(suggest(index, "luxor", "en")).toEqual([]);
    const many = buildSuggestIndex(
      Array.from({ length: 12 }, (_, i) => trip({ slug: `t${i}`, title: `Dahab day ${i}` })),
    );
    const results = suggest(many, "dahab", "en");
    expect(results.filter((s) => s.kind === "trip")).toHaveLength(5);
    expect(results.length).toBeLessThanOrEqual(8);
  });
});
