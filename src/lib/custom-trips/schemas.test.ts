import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import { fieldErrors } from "@/lib/bookings/schemas";
import { CITIES, STAYS } from "@/lib/trips/standard/lists";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { GROUP_TYPES } from "./groups";
import { customRequestSchema, customTripsSwitchSchema } from "./schemas";

// Spec 0033 AC-2, AC-3, AC-25: what the form accepts, and that the app and the database hold the same
// numbers and lists.

const PLACE = "d0000000-0000-4000-8000-000000000001";
const good = {
  tripDate: "2027-02-01",
  flexible: false,
  city: "cairo",
  nights: "2",
  destinationIds: [PLACE],
  groupType: "family",
  adults: "2",
  childAges: ["4", "11"],
  activities: ["snorkel"],
  ownActivities: [],
  stay: "hotel4",
  budget: "",
  budgetCurrency: "EGP",
  locale: "en",
};

function errors(change: Partial<Record<keyof typeof good, unknown>>) {
  const parsed = customRequestSchema.safeParse({ ...good, ...change });
  return parsed.success ? null : fieldErrors(parsed.error);
}

describe("a custom trip request", () => {
  it("is read as numbers, with an empty budget as none", () => {
    expect(customRequestSchema.parse(good)).toMatchObject({
      nights: 2,
      adults: 2,
      childAges: [4, 11],
      stay: "hotel4",
      budget: null,
    });
  });

  it("reads Arabic digits and separators in the budget", () => {
    expect(customRequestSchema.parse({ ...good, budget: "١٢٬٥٠٠" }).budget).toBe(12500);
    expect(customRequestSchema.parse({ ...good, budget: "12,500" }).budget).toBe(12500);
    expect(customRequestSchema.parse({ ...good, budget: " 1 250 000 " }).budget).toBe(1250000);
  });

  it("tidies own activities: spaces, empty boxes, and repeats", () => {
    expect(
      customRequestSchema.parse({
        ...good,
        ownActivities: ["  Birthday \n dinner ", "", "Birthday dinner"],
      }).ownActivities,
    ).toEqual(["Birthday dinner"]);
  });

  it("drops direction marks pasted along with an own activity", () => {
    const pasted = `${String.fromCodePoint(0x2067)}عشاء على البحر${String.fromCodePoint(0x2069)}`;
    expect(customRequestSchema.parse({ ...good, ownActivities: [pasted] }).ownActivities).toEqual([
      "عشاء على البحر",
    ]);
  });

  it("drops the place to sleep on a day trip", () => {
    expect(customRequestSchema.parse({ ...good, nights: "0" }).stay).toBeNull();
  });

  it.each([
    ["no date", { tripDate: "" }, { tripDate: "date_needed" }],
    ["no city", { city: "" }, { city: "city_needed" }],
    ["no length", { nights: "" }, { nights: "nights_needed" }],
    ["15 nights", { nights: "15" }, { nights: "nights_needed" }],
    ["no group", { groupType: "" }, { groupType: "group_needed" }],
    ["no adult", { adults: "0" }, { adults: "invalid_people" }],
    ["11 people", { adults: "9" }, { adults: "invalid_people" }],
    ["a couple with children", { groupType: "couple" }, { adults: "invalid_people" }],
    ["solo with 2", { groupType: "solo", childAges: [] }, { adults: "invalid_people" }],
    ["friends with children", { groupType: "friends" }, { adults: "invalid_people" }],
    ["an age not chosen", { childAges: ["4", ""] }, { "childAges.1": "child_age_needed" }],
    ["a child of 18", { childAges: ["18"] }, { "childAges.0": "child_age_needed" }],
    ["nothing to do", { activities: [] }, { activities: "activity_needed" }],
    [
      "an own activity of 1 character",
      { ownActivities: ["a"] },
      { "ownActivities.0": "own_activity_length" },
    ],
    [
      "a phone number",
      { ownActivities: ["", "call 010 1234 5678"] },
      { "ownActivities.1": "contact_in_text" },
    ],
    [
      "a phone number split over two ideas",
      { ownActivities: ["call 010 1234", "567 8901 please"] },
      { ownActivities: "contact_in_text" },
    ],
    [
      "digits of another script",
      { ownActivities: ["०१०१२३४५६७८"] },
      { "ownActivities.0": "contact_in_text" },
    ],
    [
      "an idea nobody can see",
      { ownActivities: [String.fromCodePoint(0x200b).repeat(3)] },
      { "ownActivities.0": "own_activity_length" },
    ],
    ["an unknown place to sleep", { stay: "palace" }, { stay: "invalid_input" }],
    [
      "everything at once",
      { tripDate: "", activities: [], adults: "9" },
      { tripDate: "date_needed", activities: "activity_needed", adults: "invalid_people" },
    ],
    ["a budget in words", { budget: "a lot" }, { budget: "invalid_budget" }],
    ["a decimal comma in the budget", { budget: "99,50" }, { budget: "invalid_budget" }],
    ["one emoji", { ownActivities: ["🐪"] }, { "ownActivities.0": "own_activity_length" }],
    [
      "an own activity of 61 characters",
      { ownActivities: ["x".repeat(61)] },
      { "ownActivities.0": "own_activity_length" },
    ],
    ["a budget of 0", { budget: "0" }, { budget: "invalid_budget" }],
    ["an unknown currency", { budgetCurrency: "XXX" }, { budgetCurrency: "invalid_budget" }],
  ])("refuses %s", (_name, change, expected) => {
    expect(errors(change)).toEqual(expected);
  });

  it("has a message in both languages for every refusal", () => {
    const codes = [
      "check_fields",
      "date_needed",
      "date_out_of_range",
      "city_needed",
      "nights_needed",
      "group_needed",
      "invalid_people",
      "child_age_needed",
      "activity_needed",
      "too_many_activities",
      "own_activity_length",
      "contact_in_text",
      "invalid_budget",
      "invalid_input",
      "request_open",
      "too_many_requests",
      "no_agency",
      "feature_off",
      "not_allowed",
      "not_found",
      "already_extended",
      "extend_not_possible",
      "unavailable",
      // Booking an offer, and stopping a request while its offer is being paid (AC-14, AC-15).
      "offer_changed",
      "offer_gone",
      "request_closed",
      "departure_closed",
      "payment_open",
    ].sort();
    expect(Object.keys(en.customTrips.errors).sort()).toEqual(codes);
    expect(Object.keys(ar.customTrips.errors).sort()).toEqual(codes);
  });
});

describe("the app and the database agree", () => {
  const sql = readFileSync("supabase/migrations/20261231100000_custom_trip_requests.sql", "utf8");
  const listAfter = (start: string) =>
    [
      ...sql
        .slice(sql.indexOf(start))
        .split("))")[0]!
        .matchAll(/'([a-z0-9_]+)'/g),
    ].map((m) => m[1]);
  const limits = platform.customTrips;

  it("on the cities, places to sleep, and groups", () => {
    expect(listAfter("custom_requests_city check").sort()).toEqual([...CITIES].sort());
    expect(listAfter("custom_requests_stay check").sort()).toEqual([...STAYS].sort());
    expect(listAfter("custom_requests_group_type check").sort()).toEqual([...GROUP_TYPES].sort());
  });

  it("on the numbers", () => {
    for (const text of [
      `nights between 0 and ${limits.maxNights}`,
      `adults between 1 and ${limits.maxPeople} and adults + cardinality(child_ages) <= ${limits.maxPeople}`,
      `cardinality(activities) <= ${limits.maxActivities}`,
      `not between ${limits.ownActivities.minLength} and ${limits.ownActivities.maxLength}`,
      `cardinality(p_texts) <= ${limits.ownActivities.max}`,
      `budget_amount between 1 and ${limits.budgetMax}`,
      `0 <= all (p_ages) and ${limits.maxChildAge} >= all (p_ages)`,
      `p_trip_date < v_today + ${limits.leadDays} or p_trip_date > v_today + ${limits.maxDaysAhead} then`,
      `(p_trip_date - ${limits.closingDays})::timestamp`,
      `interval '${limits.openDays} days'`,
      `limit ${limits.portalPageSize} offset`,
      `interval '24 hours') >= ${limits.requestsPerDay}\n`,
      `${limits.requestsPerDay}, 86400) > 0 then`,
    ]) {
      expect(sql).toContain(text);
    }
  });
});

describe("the switch", () => {
  it("needs an agency only for a test", () => {
    const agency = PLACE;
    expect(customTripsSwitchSchema.safeParse({ mode: "on", testAgencyId: "" }).success).toBe(true);
    expect(customTripsSwitchSchema.safeParse({ mode: "test", testAgencyId: agency }).success).toBe(
      true,
    );
    const refused = customTripsSwitchSchema.safeParse({ mode: "test", testAgencyId: "" });
    expect(refused.error?.issues[0]?.message).toBe("custom_trips_agency_needed");
    expect(customTripsSwitchSchema.safeParse({ mode: "maybe", testAgencyId: "" }).success).toBe(
      false,
    );
  });
});
