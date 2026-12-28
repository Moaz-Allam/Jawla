import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import en from "../../../messages/en.json";
import exampleFile from "../../../scripts/trip-grader/trips/example-complete.json";
import { extraCostMessage, priceView } from "@/lib/trips/display";
import { answersSchema } from "@/lib/trips/standard/answers";
import { compose } from "@/lib/trips/standard/compose";
import type { TripOptions } from "@/lib/trips/standard/lists";
import optionsFixture from "@/lib/trips/standard/options.fixture.json";
import { tripWords } from "@/lib/trips/standard/words";
import { compareHref, parseCompareSlugs } from "./params";
import { buildCompareRows, type CompareCell, type CompareTrip, type Translate } from "./rows";

// Spec 0008: what the comparison page shows is decided here (tests first on the logic, build plan 2).

/** Intl puts a no-break space after the currency code; the tests read it as a plain space. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value).replace(/\s/g, " ")) as T;

/** Echoes the key and values, and fails on a key messages/en.json does not have. */
const t: Translate = (key, values) => {
  const found = key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined,
      en,
    );
  if (typeof found !== "string") throw new Error(`Missing message: ${key}`);
  return plain(values ? `${key} ${JSON.stringify(values)}` : key);
};

function trip(overrides: Partial<CompareTrip> = {}): CompareTrip {
  return {
    id: "t1",
    slug: "reef-day",
    title: "Reef day",
    title_ar: null,
    price_per_person_piasters: 150000,
    child_price_per_person_piasters: null,
    child_max_age: null,
    duration_hours: 8,
    duration_days: null,
    duration_nights: null,
    incl_transport: "included",
    incl_guide: "included",
    incl_meals: "not_included",
    incl_accommodation: null,
    incl_equipment: null,
    incl_entry_tickets: null,
    included_other: [],
    itinerary: [],
    extra_costs: [],
    pickup_area: "Dahab Lighthouse",
    departure_location: null,
    transport_to_destination: null,
    transport_at_destination: null,
    audience: [],
    min_age: null,
    page: null,
    agency: { slug: "nile", name: "Nile Tours", name_ar: "نايل" },
    destination: { slug: "dahab", name: "Dahab", name_ar: null },
    media: [],
    ...overrides,
  };
}

const departure = (id: string, available: number, day = 1, adultPiasters = 150000) => ({
  id,
  departsAt: `2026-12-0${day}T05:00:00Z`,
  available,
  adultPiasters,
  childPiasters: adultPiasters,
});

function lines(cell: CompareCell | undefined): string[] {
  if (!cell || cell.type !== "lines") throw new Error(`not a lines cell: ${JSON.stringify(cell)}`);
  return cell.lines.map((line) => plain(line.text));
}

function row(rows: ReturnType<typeof buildCompareRows>, id: string) {
  const found = rows.find((r) => r.id === id);
  if (!found) throw new Error(id);
  return found;
}

describe("parseCompareSlugs (AC-4)", () => {
  it("trims, lowercases, deduplicates, drops bad shapes, keeps the first 3 in order", () => {
    expect(parseCompareSlugs(" Reef-Day ,siwa,,reef-day,bad slug,-x,desert,extra")).toEqual([
      "reef-day",
      "siwa",
      "desert",
    ]);
  });

  it("uses only the first repeated parameter and handles nothing", () => {
    expect(parseCompareSlugs(["siwa,desert", "reef"])).toEqual(["siwa", "desert"]);
    expect(parseCompareSlugs(undefined)).toEqual([]);
    expect(parseCompareSlugs("")).toEqual([]);
    expect(parseCompareSlugs("a".repeat(61))).toEqual([]);
  });

  it("builds the address in pick order", () => {
    expect(compareHref(["b", "a"])).toBe("/compare?trips=b,a");
    expect(compareHref([])).toBe("/compare");
    expect(platform.compareMax).toBe(3);
  });
});

describe("shared trip wording (build plan 1)", () => {
  it("shows the lowest open date's price, From when dates differ (spec 0024 AC-8)", () => {
    const rows = buildCompareRows(
      [trip(), trip({ id: "t2", slug: "t2" }), trip({ id: "t3", slug: "t3" })],
      [
        {
          failed: false,
          rows: [
            departure("a", 0, 1, 90000),
            departure("b", 2, 2, 120000),
            departure("c", 1, 3, 160000),
          ],
        },
        { failed: false, rows: [departure("x", 2, 1, 170000)] },
        { failed: true },
      ],
      "en",
      t,
    );
    const cells = row(rows, "price").cells;
    expect(lines(cells[0])).toEqual(["trip.price.from EGP 1,200 trip.price.perPerson"]);
    expect(lines(cells[1])).toEqual(["EGP 1,700 trip.price.perPerson"]);
    expect(lines(cells[2])).toEqual(["EGP 1,500 trip.price.perPerson"]);
  });

  it("says per adult and the child line only with a child price", () => {
    expect(plain(priceView(trip(), "en"))).toEqual({
      price: "EGP 1,500",
      perUnitKey: "price.perPerson",
      child: null,
    });
    expect(
      plain(priceView(trip({ child_price_per_person_piasters: 90000, child_max_age: 11 }), "en")),
    ).toEqual({
      price: "EGP 1,500",
      perUnitKey: "price.perAdult",
      child: { price: "EGP 900", age: "11" },
    });
    expect(priceView(trip({ price_per_person_piasters: null }), "en").price).toBeNull();
  });

  it("words an extra cost per person, per booking, or as varying", () => {
    expect(
      plain(
        extraCostMessage(
          { label: "Park fee", mandatory: true, per: "person", amount_piasters: 20000 },
          "en",
        ),
      ),
    ).toEqual({
      key: "extraCosts.perPerson",
      values: { amount: "EGP 200" },
    });
    expect(extraCostMessage({ label: "Tips", mandatory: false, per: "booking" }, "en")).toEqual({
      key: "extraCosts.varies",
    });
  });
});

describe("the rating row (spec 0022 AC-8)", () => {
  const twoTrips = [trip(), trip({ id: "t2", slug: "siwa", title: "Siwa" })];
  const noDates = [
    { failed: false, rows: [] },
    { failed: false, rows: [] },
  ];

  it("is left out while reviews are off", () => {
    const rows = buildCompareRows(twoTrips, noDates, "en", t, [], null);
    expect(rows.some((r) => r.id === "rating")).toBe(false);
  });

  it("writes every trip's average and count the same way after the destination, never ranked", () => {
    const rows = buildCompareRows(
      twoTrips,
      noDates,
      "en",
      t,
      [],
      new Map([["t2", { average: 4.666, count: 3 }]]),
    );
    expect(rows.map((r) => r.id).slice(2, 5)).toEqual(["destination", "rating", "price"]);
    expect(row(rows, "rating").cells.map(lines)).toEqual([
      ["reviews.noneShort"],
      [`reviews.summary ${JSON.stringify({ average: "4.7", count: 3, number: "3" })}`],
    ]);
  });
});

describe("buildCompareRows (AC-5, AC-6)", () => {
  it("has every row in the spec's order, one cell per trip in the given order", () => {
    const rows = buildCompareRows(
      [trip(), trip({ id: "t2", slug: "siwa", title: "Siwa" })],
      [
        { failed: false, rows: [] },
        { failed: false, rows: [] },
      ],
      "en",
      t,
    );
    expect(rows.map((r) => r.id)).toEqual([
      "trip",
      "agency",
      "destination",
      "price",
      "fees",
      "duration",
      "departure",
      "transport",
      "meals",
      "accommodation",
      "activities",
      "pickup",
      "audience",
      "inclusions",
      "cancellation",
      "dates",
    ]);
    expect(row(rows, "trip").cells.map((c) => (c.type === "trip" ? c.title : ""))).toEqual([
      "Reef day",
      "Siwa",
    ]);
  });

  it("fills the facts with trip page wording", () => {
    const rows = buildCompareRows(
      [
        trip({
          child_price_per_person_piasters: 90000,
          child_max_age: 11,
          extra_costs: [
            { label: "Park fee", mandatory: true, per: "person", amount_piasters: 20000 },
            { label: "Snacks", mandatory: false, per: "person", amount_piasters: 5000 },
            { label: "Boat fee", mandatory: true, per: "booking" },
          ],
          itinerary: [
            { day: 2, title: "Canyon walk" },
            { title: "Meet at the lighthouse" },
            { day: 1, title: "Reef swim" },
          ],
          included_other: ["Snorkel gear"],
          media: [
            {
              id: "m1",
              kind: "video",
              storage_path: "v.mp4",
              position: 0,
              caption: null,
              created_at: "a",
              slot: null,
            },
            {
              id: "m2",
              kind: "photo",
              storage_path: "p.jpg",
              position: 1,
              caption: null,
              created_at: "b",
              slot: null,
            },
          ],
        }),
      ],
      [{ failed: false, rows: [] }],
      "en",
      t,
    );
    const cover = row(rows, "trip").cells[0];
    expect(cover).toMatchObject({ href: "/trips/reef-day", cover: { path: "p.jpg" } });
    expect(row(rows, "agency").cells[0]).toEqual({
      type: "link",
      text: "Nile Tours",
      href: "/agencies/nile",
      content: true,
    });
    expect(lines(row(rows, "price").cells[0])).toEqual([
      "EGP 1,500 trip.price.perAdult",
      'trip.price.childLine {"price":"EGP 900","age":"11"}',
    ]);
    expect(lines(row(rows, "fees").cells[0])).toEqual([
      "Park fee",
      'trip.extraCosts.perPerson {"amount":"EGP 200"}',
      "Boat fee",
      "trip.extraCosts.varies",
    ]);
    expect(lines(row(rows, "duration").cells[0])[0]).toMatch(/^trip\.duration\.hours/);
    expect(lines(row(rows, "transport").cells[0])).toEqual(["compare.included"]);
    expect(lines(row(rows, "meals").cells[0])).toEqual(["compare.notIncluded"]);
    expect(lines(row(rows, "accommodation").cells[0])).toEqual(["compare.notStated"]);
    expect(lines(row(rows, "activities").cells[0])).toEqual([
      "Meet at the lighthouse",
      "Reef swim",
      "Canyon walk",
    ]);
    expect(lines(row(rows, "pickup").cells[0])).toEqual(["Dahab Lighthouse"]);
    expect(lines(row(rows, "inclusions").cells[0])).toEqual([
      "trip.inclusion.transport",
      "trip.inclusion.guide",
      "Snorkel gear",
    ]);
    expect(lines(row(rows, "cancellation").cells[0])).toEqual([
      'trip.cancellation.free {"hours":24}',
      'trip.cancellation.late {"hours":24}',
    ]);
    expect(row(rows, "destination").cells[0]).toEqual({
      type: "lines",
      lines: [{ text: "Dahab", content: true }],
    });
  });

  it("adds the display currency estimate under the adult price when there is one", () => {
    const rows = buildCompareRows(
      [trip(), trip({ slug: "b" })],
      [
        { failed: false, rows: [] },
        { failed: false, rows: [] },
      ],
      "en",
      t,
      ["about USD 31", null],
    );
    expect(lines(row(rows, "price").cells[0])).toEqual([
      "EGP 1,500 trip.price.perPerson",
      "about USD 31",
    ]);
    expect(lines(row(rows, "price").cells[1])).toEqual(["EGP 1,500 trip.price.perPerson"]);
  });

  it("uses the Arabic agency name on Arabic pages and marks English content", () => {
    const rows = buildCompareRows([trip()], [{ failed: false, rows: [] }], "ar", t);
    expect(row(rows, "agency").cells[0]).toMatchObject({ text: "نايل", content: false });
  });

  it("shows departure, the transport details, and who the trip suits (owner 2026-12-21)", () => {
    const rows = buildCompareRows(
      [
        trip({
          departure_location: "Cairo",
          transport_to_destination: "Bus from Cairo",
          transport_at_destination: "4x4 cars",
          audience: ["groups", "adults", "solo"],
          min_age: 18,
        }),
        trip({ id: "t2", slug: "kids", min_age: 6, audience: ["families"] }),
      ],
      [
        { failed: false, rows: [] },
        { failed: false, rows: [] },
      ],
      "en",
      t,
    );
    expect(row(rows, "departure").cells[0]).toMatchObject({
      lines: [{ text: "Cairo", content: true }],
    });
    expect(lines(row(rows, "transport").cells[0])).toEqual([
      "compare.included",
      'trip.pickup.transportFrom {"place":"Cairo"}',
      "Bus from Cairo",
      'trip.pickup.transportAt {"place":"Dahab"}',
      "4x4 cars",
    ]);
    expect(lines(row(rows, "transport").cells[1])).toEqual(["compare.included"]);
    expect(lines(row(rows, "audience").cells[0])).toEqual([
      "trip.audience.adults",
      "trip.audience.solo",
      "trip.audience.groups",
      'trip.audience.adultsOnly {"age":18}',
    ]);
    expect(lines(row(rows, "audience").cells[1])).toEqual([
      "trip.audience.families",
      'trip.audience.minAge {"age":6}',
    ]);
  });

  it("names a standard trip's meals, and its costs in the page's language (spec 0031)", () => {
    const page = {
      from: null,
      transport: null,
      returns: null,
      plan: [],
      included: [],
      notIncluded: [],
    };
    const standard = trip({
      incl_meals: "included",
      page: {
        en: { ...page, meals: "Breakfast and dinner" },
        ar: { ...page, meals: "الفطار والعشاء" },
      } as unknown as CompareTrip["page"],
      extra_costs: [
        {
          label: "Entry ticket for Blue Hole",
          label_ar: "تذكرة دخول البلو هول",
          amount_piasters: 10000,
          mandatory: true,
          per: "person",
        },
      ],
    });
    // Written before the page kept its meals.
    const older = trip({
      incl_meals: "included",
      page: { en: page, ar: page } as unknown as CompareTrip["page"],
    });
    const none = [
      { failed: false, rows: [] },
      { failed: false, rows: [] },
    ];
    const ar = buildCompareRows([standard, older], none, "ar", t);
    expect(lines(row(ar, "meals").cells[0])).toEqual(["الفطار والعشاء"]);
    expect(lines(row(ar, "fees").cells[0])[0]).toBe("تذكرة دخول البلو هول");
    const en = buildCompareRows([standard, older], none, "en", t);
    expect(lines(row(en, "meals").cells[0])).toEqual(["Breakfast and dinner"]);
    expect(lines(row(en, "meals").cells[1])).toEqual(lines(row(ar, "meals").cells[1]));
    expect(lines(row(en, "fees").cells[0])[0]).toBe("Entry ticket for Blue Hole");
  });

  it("says Not stated, None, and the missing price when empty", () => {
    const rows = buildCompareRows(
      [
        trip({
          price_per_person_piasters: null,
          duration_hours: null,
          pickup_area: null,
          incl_transport: null,
          incl_guide: null,
          incl_meals: null,
        }),
      ],
      [{ failed: false, rows: [] }],
      "en",
      t,
    );
    expect(lines(row(rows, "price").cells[0])).toEqual(["trip.price.missing"]);
    expect(lines(row(rows, "fees").cells[0])).toEqual(["compare.none"]);
    for (const id of ["duration", "departure", "activities", "pickup", "audience", "inclusions"]) {
      expect(lines(row(rows, id).cells[0])).toEqual(["compare.notStated"]);
    }
  });

  it("caps activities at 5 and inclusions at 8 with a +N more link", () => {
    const rows = buildCompareRows(
      [
        trip({
          itinerary: Array.from({ length: 7 }, (_v, i) => ({ title: `Step ${i + 1}` })),
          included_other: Array.from({ length: 9 }, (_v, i) => `Item ${i + 1}`),
        }),
      ],
      [{ failed: false, rows: [] }],
      "en",
      t,
    );
    expect(lines(row(rows, "activities").cells[0])).toHaveLength(5);
    const inclusions = row(rows, "inclusions").cells[0];
    expect(lines(inclusions)).toHaveLength(8);
    expect(inclusions).toMatchObject({
      more: { text: 'compare.more {"count":3,"countText":"3"}', href: "/trips/reef-day" },
    });
  });

  it("shows the first 3 dates with a free seat (never a seat count), sold out, none, or failed (spec 0019 AC-6)", () => {
    const rows = buildCompareRows(
      [trip(), trip({ slug: "b" }), trip({ slug: "c" }), trip({ slug: "d" })],
      [
        {
          failed: false,
          rows: [
            departure("a", 0, 1),
            departure("b", 2, 2),
            departure("c", 30, 3),
            departure("d", 9, 4),
            departure("e", 9, 5),
          ],
        },
        { failed: false, rows: [departure("x", 0)] },
        { failed: false, rows: [] },
        { failed: true },
      ],
      "en",
      t,
    );
    const dates = row(rows, "dates");
    expect(dates.note).toBe("trip.dates.egyptTime");
    const first = dates.cells[0];
    if (first?.type !== "dates") throw new Error("dates");
    expect(first.items.map((item) => item.iso)).toEqual([
      "2026-12-02T05:00:00Z",
      "2026-12-03T05:00:00Z",
      "2026-12-04T05:00:00Z",
    ]);
    expect(Object.keys(first.items[0]!).sort()).toEqual(["day", "iso", "time"]);
    expect(JSON.stringify(rows)).not.toMatch(/seats/i);
    expect(rows.some((r) => r.id === "availability")).toBe(false);
    expect(lines(dates.cells[1])).toEqual(["discovery.card.soldOut"]);
    expect(lines(dates.cells[2])).toEqual(["discovery.card.noDates"]);
    expect(lines(dates.cells[3])).toEqual(["compare.datesUnavailable"]);
  });

  it("words a trip from the standard form as its page does, with its group size (spec 0031)", async () => {
    const answers = answersSchema.parse(exampleFile.answers);
    const write = async (locale: "en" | "ar") =>
      compose(answers, optionsFixture as TripOptions, locale, await tripWords(locale));
    const page = { en: await write("en"), ar: await write("ar") };
    const none = { failed: false, rows: [] };
    const compareRows = (trips: CompareTrip[]) =>
      buildCompareRows(
        trips,
        trips.map(() => none),
        "en",
        t,
      );
    const rows = compareRows([trip({ page }), trip({ id: "t2", slug: "older" })]);
    expect(lines(row(rows, "group").cells[0])).toEqual([page.en.people]);
    expect(lines(row(rows, "inclusions").cells[0])[0]).toBe(page.en.included[0]);
    // The stops, without leaving and coming back; a day trip has no bed.
    expect(lines(row(rows, "activities").cells[0])).toEqual(
      page.en.plan
        .slice(1, -1)
        .slice(0, platform.compareActivitiesShown)
        .map((step) => step.title),
    );
    expect(lines(row(rows, "accommodation").cells[0])).toEqual(["compare.none"]);
    // Two trips from before the form have no group size to show, so the row is left out.
    expect(compareRows([trip(), trip()]).map((item) => item.id)).not.toContain("group");
  });

  it("never reorders trips: the cheaper trip stays where the address put it (rule 2)", () => {
    const rows = buildCompareRows(
      [
        trip({ price_per_person_piasters: 900000 }),
        trip({ slug: "cheap", price_per_person_piasters: 1000 }),
      ],
      [
        { failed: false, rows: [] },
        { failed: false, rows: [] },
      ],
      "en",
      t,
    );
    expect(lines(row(rows, "price").cells[0])[0]).toContain("EGP 9,000");
    expect(lines(row(rows, "price").cells[1])[0]).toContain("EGP 10");
  });
});
