import { z } from "zod";
import { platform } from "@/config/platform";
import { contactRuleText, containsContact } from "@/lib/agencies/contact";
import { HIDDEN_TEXT } from "@/lib/bookings/schemas";
import { plainDigits } from "@/lib/digits";
import { GROUP_RULES, GROUP_TYPES, type GroupType, REMOVE_REASON_MAX } from "./groups";
import { CITIES, STAYS } from "@/lib/trips/standard/lists";

// What a customer may ask for (spec 0033 AC-2, AC-3). `api.create_custom_request` refuses the same
// things again; the date limits are checked there only, by the database's own clock. Issue messages are
// the codes of `customTrips.errors`.

const limits = platform.customTrips;

export const BUDGET_CURRENCIES = [platform.currency, ...platform.displayCurrencies] as const;

/**
 * A whole number as typed, Arabic digits included; "" when left empty. A comma or space goes only between
 * thousands, so "99,50" stays wrong and is asked again, never read as 9950.
 */
const typedNumber = z.string().transform((value) => {
  const typed = plainDigits(value).trim();
  return /^\d{1,3}(?:[\s,\u066c]\d{3})+$/.test(typed) ? typed.replace(/\D/g, "") : typed;
});

function whole(min: number, max: number, code: string) {
  return typedNumber.pipe(z.string().regex(/^\d{1,9}$/, code)).transform((value, context) => {
    const number = Number(value);
    if (number >= min && number <= max) return number;
    context.addIssue({ code: "custom", message: code });
    return z.NEVER;
  });
}

/** Digits of scripts nobody here types (Indic, Thai) only serve to get a phone number past the rule. */
const OTHER_DIGITS = /[^\P{Nd}0-9\u0660-\u0669\u06F0-\u06F9]/u;

function hasContact(value: string): boolean {
  return containsContact(value) || OTHER_DIGITS.test(contactRuleText(value));
}

/** Counted as the database counts: an emoji is one character. */
function ownLengthFits(value: string): boolean {
  const { minLength, maxLength } = limits.ownActivities;
  const length = [...value].length;
  return length === 0 || (length >= minLength && length <= maxLength);
}

// Direction marks come along with pasted Arabic; the database refuses them, so they are dropped here.
const ownActivity = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").split(HIDDEN_TEXT).join("").trim())
  .pipe(
    z
      .string()
      .refine(ownLengthFits, "own_activity_length")
      .refine(
        (value) => value === "" || contactRuleText(value).trim() !== "",
        "own_activity_length",
      )
      .refine((value) => !hasContact(value), "contact_in_text"),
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
    ownActivities: z
      .array(ownActivity)
      .max(limits.ownActivities.max, "invalid_input")
      // Read together too: a number split over two ideas is still a number. One bad idea is marked itself.
      .refine(
        (values) => values.some(hasContact) || !hasContact(values.filter(Boolean).join(" ")),
        "contact_in_text",
      ),
    stay: z.string().transform(optional).pipe(z.enum(STAYS, "invalid_input").nullable()),
    budget: typedNumber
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

export const REQUEST_STATUSES = ["OPEN", "BOOKED", "CANCELLED", "EXPIRED"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** AC-24: an admin removes a request or an offer. */
export const removalSchema = z.object({
  id: z.uuid("not_found"),
  reason: z
    .string("invalid_reason")
    .trim()
    .min(1, "invalid_reason")
    .max(REMOVE_REASON_MAX, "invalid_reason")
    .refine((value) => !HIDDEN_TEXT.test(value), "invalid_reason"),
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
