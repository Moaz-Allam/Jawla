import { z } from "zod";
import { platform } from "@/config/platform";
import { containsContact } from "@/lib/agencies/contact";
import { plainDigits } from "@/lib/digits";
import { GROUP_RULES, GROUP_TYPES, type GroupType } from "./groups";
import { CITIES, STAYS } from "@/lib/trips/standard/lists";

// What a customer may ask for (spec 0032 AC-2, AC-3). `api.create_custom_request` refuses the same
// things again; the date limits are checked there only, by the database's own clock. Issue messages are
// the codes of `customTrips.errors`.

const limits = platform.customTrips;

export const BUDGET_CURRENCIES = [platform.currency, ...platform.displayCurrencies] as const;

/** A whole number as typed, Arabic digits and separators included; "" when left empty. */
const typedNumber = z.string().transform((value) => plainDigits(value).replace(/[\s,\u066c]/g, ""));

function whole(min: number, max: number, code: string) {
  return typedNumber.pipe(z.string().regex(/^\d{1,9}$/, code)).transform((value, context) => {
    const number = Number(value);
    if (number >= min && number <= max) return number;
    context.addIssue({ code: "custom", message: code });
    return z.NEVER;
  });
}

const ownActivity = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(limits.ownActivities.maxLength, "own_activity_length")
      .refine(
        (value) => value === "" || value.length >= limits.ownActivities.minLength,
        "own_activity_length",
      )
      .refine((value) => !containsContact(value), "contact_in_text"),
  );

const optional = (value: string) => (value === "" ? null : value);

function listsOf(value: unknown, ...names: string[]): boolean {
  return names.every((name) => Array.isArray((value as Record<string, unknown> | null)?.[name]));
}

function peopleFit(request: { groupType: GroupType; adults: number; childAges: unknown[] }) {
  const rule = GROUP_RULES[request.groupType];
  return (
    request.adults + request.childAges.length <= limits.maxPeople &&
    (rule.adults === null || request.adults === rule.adults) &&
    (rule.children || request.childAges.length === 0)
  );
}

export const customRequestSchema = z
  .object({
    tripDate: z.iso.date("date_needed"),
    flexible: z.boolean(),
    city: z.enum(CITIES, "city_needed"),
    nights: whole(0, limits.maxNights, "nights_needed"),
    destinationIds: z.array(z.uuid("invalid_input")).max(50, "invalid_input"),
    groupType: z.enum(GROUP_TYPES, "group_needed"),
    adults: whole(1, limits.maxPeople, "invalid_people"),
    childAges: z.array(whole(0, limits.maxChildAge, "child_age_needed")).max(limits.maxPeople),
    activities: z.array(z.string().min(1).max(60)).max(limits.maxActivities, "too_many_activities"),
    ownActivities: z.array(ownActivity).max(limits.ownActivities.max, "invalid_input"),
    stay: z.string().transform(optional).pipe(z.enum(STAYS, "invalid_input").nullable()),
    budget: z
      .string()
      .transform((value) => plainDigits(value).replace(/[\s,\u066c]/g, ""))
      .pipe(z.string().regex(/^\d{0,9}$/, "invalid_budget"))
      .transform((value) => (value === "" ? null : Number(value)))
      .pipe(z.number().min(1, "invalid_budget").max(limits.budgetMax, "invalid_budget").nullable()),
    budgetCurrency: z.enum(BUDGET_CURRENCIES, "invalid_budget"),
    locale: z.enum(["en", "ar"]),
  })
  // Both run even when another answer is wrong, so one send names every problem.
  .refine(
    ({ activities, ownActivities }) => activities.length + ownActivities.filter(Boolean).length > 0,
    {
      message: "activity_needed",
      path: ["activities"],
      when: ({ value }) => listsOf(value, "activities", "ownActivities"),
    },
  )
  .refine(peopleFit, {
    message: "invalid_people",
    path: ["adults"],
    when: ({ value }) => {
      const { adults, groupType } = value as { adults?: unknown; groupType?: unknown };
      return (
        listsOf(value, "childAges") &&
        typeof adults === "number" &&
        (GROUP_TYPES as readonly unknown[]).includes(groupType)
      );
    },
  })
  .transform((request) => ({
    ...request,
    activities: [...new Set(request.activities)],
    ownActivities: [...new Set(request.ownActivities.filter(Boolean))],
    // A place to sleep means nothing on a day trip (AC-2): the form hides it, and what was picked
    // before the length changed is left out.
    stay: request.nights === 0 ? null : request.stay,
  }));

export type CustomRequestInput = z.output<typeof customRequestSchema>;

export const agencyPlacesSchema = z.object({
  destinationIds: z.array(z.uuid("invalid_input")).max(200, "invalid_input"),
});

export const CUSTOM_TRIPS_MODES = ["off", "test", "on"] as const;
export type CustomTripsMode = (typeof CUSTOM_TRIPS_MODES)[number];

/** AC-25: in test, requests reach one agency, so it has to be named. */
export const customTripsSwitchSchema = z
  .object({
    mode: z.enum(CUSTOM_TRIPS_MODES, "invalid_input"),
    testAgencyId: z.string().transform(optional).pipe(z.uuid("invalid_input").nullable()),
  })
  .refine((value) => value.mode !== "test" || value.testAgencyId !== null, {
    message: "custom_trips_agency_needed",
    path: ["testAgencyId"],
  });
