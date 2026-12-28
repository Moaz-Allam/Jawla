import { z } from "zod";
import { slugSchema } from "@/lib/admin/schemas";
import { platform } from "@/config/platform";
import { PHOTO_BOXES } from "./standard/lists";
import {
  AUDIENCE_VALUES,
  childrenAllowed,
  isMapUrl,
  MIN_AGE_HIGHEST,
  MIN_AGE_LOWEST,
} from "./audience";

// Trip inputs (spec 0003 AC-2, AC-3, AC-5, AC-6). Each issue message is the action's result code.
// The database enforces the same rules (check constraints, guard triggers); element shapes inside
// `itinerary` and `extra_costs` are checked only here, on every write.

export const TITLE_MAX = 120;
export const SUMMARY_MAX = 160;
export const DESCRIPTION_MAX = 5000;
export const PRICE_EGP_MAX = 1_000_000;
export const OTHER_ITEMS_MAX = 10;
export const OTHER_ITEM_MAX = 100;
export const ITINERARY_MAX = 30;
export const STEP_TITLE_MAX = 100;
export const STEP_DETAILS_MAX = 500;
/** Spec 0025: highlighted notes on the trip page. */
export const NOTES_MAX = 5;
export const NOTE_MAX = 200;
export const EXTRA_COSTS_MAX = 15;
export const EXTRA_COST_LABEL_MAX = 100;
export const PICKUP_AREA_MAX = 120;
export const PICKUP_INSTRUCTIONS_MAX = 1000;
export const DEPARTURE_LOCATION_MAX = 120;
export const TRANSPORT_TEXT_MAX = 500;
export const DURATION_DAYS_MAX = 30;
export const CAPTION_MAX = 160;
export const CHILD_AGE_MAX = 17;

export const INCLUSION_KEYS = [
  "transport",
  "guide",
  "meals",
  "accommodation",
  "equipment",
  "entry_tickets",
] as const;
export type InclusionKey = (typeof INCLUSION_KEYS)[number];
export type InclusionValue = "included" | "not_included" | null;

export type ItineraryStep = {
  day?: number;
  time?: string;
  title: string;
  details?: string;
  /** Spec 0025: an optional activity, paid to the agency on the day (never online). */
  optional?: true;
  /** Spec 0025: its price per person in piasters, only on an optional step. */
  amount_piasters?: number;
};
export type ExtraCost = {
  label: string;
  /** Spec 0031: a standard trip's costs are named in both languages. */
  label_ar?: string;
  mandatory: boolean;
  per: "person" | "booking";
  amount_piasters?: number;
};

/** Whole EGP → integer piasters (code-standards: money is integer piasters). */
export function egpToPiasters(egp: number): number {
  return egp * 100;
}

/** Line endings normalized, outer whitespace trimmed; empty → null. */
function optionalText(max: number, code: string) {
  return z
    .string()
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().max(max, code))
    .transform((value) => (value === "" ? null : value));
}

/**
 * Spec 0018: an optional Arabic field. As `optionalText`, and when set it holds at least one letter
 * and no direction override or isolate characters (U+202A to U+202E, U+2066 to U+2069), so it can
 * never show as an empty title or reorder the text around it (security review 0018).
 */
export function hasVisibleLetters(value: string): boolean {
  return /\p{L}/u.test(value) && !/[\u202A-\u202E\u2066-\u2069]/u.test(value);
}

function optionalArabicText(max: number, code: string) {
  return optionalText(max, code).refine(
    (value) => value === null || hasVisibleLetters(value),
    code,
  );
}

function requiredText(max: number, code: string) {
  return z
    .string()
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1, code).max(max, code));
}

const uuid = (code: string) => z.uuid(code);

/** Whole EGP from 1 to 1,000,000, typed as text (commas allowed) or a number; empty → null. */
export function optionalWholeEgp(code: string) {
  return z
    .union([z.string(), z.number(), z.null()], { message: code })
    .optional()
    .transform((value, context) => {
      if (value === null || value === undefined) return null;
      const text = typeof value === "string" ? value.trim().replaceAll(",", "") : null;
      if (text === "") return null;
      const egp = text === null ? (value as number) : Number(text);
      if (!Number.isInteger(egp) || egp < 1 || egp > PRICE_EGP_MAX) {
        context.addIssue({ code: "custom", message: code });
        return z.NEVER;
      }
      return egp;
    });
}

/** The oldest age that counts as a child (spec 0004 AC-8): a whole number 1 to 17; empty → null. */
const optionalChildAge = z
  .union([z.string(), z.number(), z.null()], { message: "invalid_child_age" })
  .optional()
  .transform((value, context) => {
    if (value === null || value === undefined) return null;
    const text = typeof value === "string" ? value.trim() : null;
    if (text === "") return null;
    const age = text === null ? (value as number) : Number(text);
    if (!Number.isInteger(age) || age < 1 || age > CHILD_AGE_MAX) {
      context.addIssue({ code: "custom", message: "invalid_child_age" });
      return z.NEVER;
    }
    return age;
  });

/** Owner 2026-12-21: the youngest age allowed, a whole number 1 to 99; empty → null. */
const optionalMinAge = z
  .union([z.string(), z.number(), z.null()], { message: "invalid_min_age" })
  .optional()
  .transform((value, context) => {
    if (value === null || value === undefined) return null;
    const text = typeof value === "string" ? value.trim() : null;
    if (text === "") return null;
    const age = text === null ? (value as number) : Number(text);
    if (!Number.isInteger(age) || age < MIN_AGE_LOWEST || age > MIN_AGE_HIGHEST) {
      context.addIssue({ code: "custom", message: "invalid_min_age" });
      return z.NEVER;
    }
    return age;
  });

/** Owner 2026-12-21: a Google Maps link for the meeting point; empty → null. */
const optionalMapUrl = z
  .string("invalid_map_url")
  .transform((value) => value.trim())
  .refine((value) => value === "" || isMapUrl(value), "invalid_map_url")
  .transform((value) => (value === "" ? null : value));

/** Owner 2026-12-21: who the trip suits, each value once, in the fixed order. */
const audienceSchema = z
  .array(z.enum(AUDIENCE_VALUES, { message: "invalid_audience" }), "invalid_audience")
  .transform((values) => AUDIENCE_VALUES.filter((value) => values.includes(value)));

export const tripTitleSchema = requiredText(TITLE_MAX, "invalid_title");

// ------------------------------------------------------------------------------ duration

export const durationSchema = z
  .object({
    mode: z.enum(["none", "hours", "days"], { message: "invalid_duration" }),
    hours: z.union([z.string(), z.number(), z.null()]).optional(),
    days: z.union([z.string(), z.number(), z.null()]).optional(),
    nights: z.union([z.string(), z.number(), z.null()]).optional(),
  })
  .transform((value, context) => {
    const none = { duration_hours: null, duration_days: null, duration_nights: null };
    if (value.mode === "none") return none;
    if (value.mode === "hours") {
      const hours = Number(value.hours);
      if (!Number.isFinite(hours) || hours < 0.5 || hours > 24 || (hours * 2) % 1 !== 0) {
        context.addIssue({ code: "custom", message: "invalid_duration" });
        return z.NEVER;
      }
      return { ...none, duration_hours: hours };
    }
    const days = Number(value.days);
    const nights = Number(value.nights);
    const valid =
      Number.isInteger(days) &&
      Number.isInteger(nights) &&
      days >= 1 &&
      days <= DURATION_DAYS_MAX &&
      (nights === days || nights === days - 1) &&
      !(days === 1 && nights === 0);
    if (!valid) {
      context.addIssue({ code: "custom", message: "invalid_duration" });
      return z.NEVER;
    }
    return { ...none, duration_days: days, duration_nights: nights };
  });

export type DurationInput = z.input<typeof durationSchema>;

// ------------------------------------------------------------------------------ lists

const inclusionSchema = z
  .union([z.enum(["included", "not_included"]), z.literal(""), z.null()], {
    message: "invalid_inclusion",
  })
  .transform((value): InclusionValue => (value === "" ? null : value));

const otherItemsSchema = (code: string) =>
  z
    .array(z.string(code), code)
    .transform((items) => items.map((item) => item.trim()).filter((item) => item !== ""))
    .pipe(z.array(z.string().max(OTHER_ITEM_MAX, code)).max(OTHER_ITEMS_MAX, code));

const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const itineraryStepSchema = z
  .object({
    day: z.union([z.null(), z.undefined(), z.literal(""), z.number(), z.string()]),
    time: z.union([z.null(), z.undefined(), z.string()]),
    title: z.string("invalid_itinerary"),
    details: z.union([z.null(), z.undefined(), z.string()]),
    optional: z.boolean("invalid_itinerary").optional(),
    amountEgp: optionalWholeEgp("invalid_step_amount"),
  })
  .transform((step, context): ItineraryStep => {
    const title = step.title.trim();
    const details = (step.details ?? "").replace(/\r\n?/g, "\n").trim();
    const time = (step.time ?? "").trim();
    const day =
      step.day === null || step.day === undefined || step.day === "" ? null : Number(step.day);
    if (
      title === "" ||
      title.length > STEP_TITLE_MAX ||
      details.length > STEP_DETAILS_MAX ||
      (time !== "" && !TIME_PATTERN.test(time)) ||
      (day !== null && (!Number.isInteger(day) || day < 1 || day > DURATION_DAYS_MAX))
    ) {
      context.addIssue({ code: "custom", message: "invalid_itinerary" });
      return z.NEVER;
    }
    // Spec 0025: only an optional step has a price (a price on any other step would be a cost the
    // trip price leaves out).
    if (step.amountEgp !== null && step.optional !== true) {
      context.addIssue({ code: "custom", message: "invalid_step_amount" });
      return z.NEVER;
    }
    return {
      ...(day !== null ? { day } : {}),
      ...(time !== "" ? { time } : {}),
      title,
      ...(details !== "" ? { details } : {}),
      ...(step.optional === true ? { optional: true as const } : {}),
      ...(step.amountEgp !== null ? { amount_piasters: egpToPiasters(step.amountEgp) } : {}),
    };
  });

const extraCostSchema = z
  .object({
    label: z.string("invalid_extra_costs"),
    mandatory: z.boolean("invalid_extra_costs"),
    per: z.enum(["person", "booking"], { message: "invalid_extra_costs" }),
    amountEgp: optionalWholeEgp("invalid_extra_cost_amount"),
  })
  .transform((cost, context): ExtraCost => {
    const label = cost.label.trim();
    if (label === "" || label.length > EXTRA_COST_LABEL_MAX) {
      context.addIssue({ code: "custom", message: "invalid_extra_costs" });
      return z.NEVER;
    }
    // Rule 2: a mandatory cost always shows its amount.
    if (cost.mandatory && cost.amountEgp === null) {
      context.addIssue({ code: "custom", message: "extra_cost_amount_required" });
      return z.NEVER;
    }
    return {
      label,
      mandatory: cost.mandatory,
      per: cost.per,
      ...(cost.amountEgp !== null ? { amount_piasters: egpToPiasters(cost.amountEgp) } : {}),
    };
  });

// ------------------------------------------------------------------------------ the editor

/** Every field of the trip editor (AC-3). Parses to the database row update. */
export const updateTripSchema = z
  .object({
    id: uuid("not_found"),
    title: tripTitleSchema,
    slug: slugSchema,
    destinationId: uuid("invalid_destination"),
    summary: optionalText(SUMMARY_MAX, "invalid_summary"),
    description: optionalText(DESCRIPTION_MAX, "invalid_description"),
    // Spec 0018 AC-10, AC-11: optional Arabic forms for Arabic pages, the English limits; never
    // needed to publish (English stays the fallback).
    titleAr: optionalArabicText(TITLE_MAX, "invalid_title_ar"),
    summaryAr: optionalArabicText(SUMMARY_MAX, "invalid_summary_ar"),
    descriptionAr: optionalArabicText(DESCRIPTION_MAX, "invalid_description_ar"),
    pricePerPersonEgp: optionalWholeEgp("invalid_price"),
    childPriceEgp: optionalWholeEgp("invalid_child_price"),
    childMaxAge: optionalChildAge,
    duration: durationSchema,
    inclusions: z.object(
      Object.fromEntries(INCLUSION_KEYS.map((key) => [key, inclusionSchema])) as Record<
        InclusionKey,
        typeof inclusionSchema
      >,
      { message: "invalid_inclusion" },
    ),
    includedOther: otherItemsSchema("invalid_included_items"),
    notIncludedOther: otherItemsSchema("invalid_not_included_items"),
    // Spec 0025: up to 5 highlighted notes of up to 200 characters (empty rows are dropped).
    notes: z
      .array(z.string("invalid_trip_notes"), "invalid_trip_notes")
      .transform((items) => items.map((item) => item.trim()).filter((item) => item !== ""))
      .pipe(
        z
          .array(z.string().max(NOTE_MAX, "invalid_trip_notes"))
          .max(NOTES_MAX, "invalid_trip_notes"),
      ),
    itinerary: z
      .array(itineraryStepSchema, "invalid_itinerary")
      .max(ITINERARY_MAX, "invalid_itinerary"),
    extraCosts: z
      .array(extraCostSchema, "invalid_extra_costs")
      .max(EXTRA_COSTS_MAX, "invalid_extra_costs"),
    pickupArea: optionalText(PICKUP_AREA_MAX, "invalid_pickup_area"),
    pickupInstructions: optionalText(PICKUP_INSTRUCTIONS_MAX, "invalid_pickup_instructions"),
    // Owner 2026-12-21: transport details, the meeting point's map link, and who the trip suits.
    departureLocation: optionalText(DEPARTURE_LOCATION_MAX, "invalid_departure_location"),
    transportToDestination: optionalText(TRANSPORT_TEXT_MAX, "invalid_transport_to_destination"),
    transportAtDestination: optionalText(TRANSPORT_TEXT_MAX, "invalid_transport_at_destination"),
    meetingPointMapUrl: optionalMapUrl,
    audience: audienceSchema,
    minAge: optionalMinAge,
    // Spec 0005 AC-10: featured on the home page; changes order and the card mark only.
    isFeatured: z.boolean("invalid_input"),
    // Owner 2026-12-11: no seat cap on any departure of this trip (seats sold are still counted).
    unlimitedSeats: z.boolean("invalid_input"),
  })
  .superRefine((input, context) => {
    // AC-8: the child price and the child age come together, and children never pay more.
    if ((input.childPriceEgp === null) !== (input.childMaxAge === null)) {
      context.addIssue({ code: "custom", message: "child_price_incomplete" });
    } else if (
      input.childPriceEgp !== null &&
      input.pricePerPersonEgp !== null &&
      input.childPriceEgp > input.pricePerPersonEgp
    ) {
      context.addIssue({ code: "custom", message: "child_price_above_adult" });
    }
    // Owner 2026-12-21: a child price no child could ever pay is a mistake, not a choice.
    if (input.childMaxAge !== null && !childrenAllowed(input.minAge, input.childMaxAge)) {
      context.addIssue({ code: "custom", message: "min_age_above_child_age" });
    }
  })
  .transform((input) => ({
    id: input.id,
    row: {
      title: input.title,
      slug: input.slug,
      destination_id: input.destinationId,
      summary: input.summary,
      description: input.description,
      title_ar: input.titleAr,
      summary_ar: input.summaryAr,
      description_ar: input.descriptionAr,
      price_per_person_piasters:
        input.pricePerPersonEgp === null ? null : egpToPiasters(input.pricePerPersonEgp),
      child_price_per_person_piasters:
        input.childPriceEgp === null ? null : egpToPiasters(input.childPriceEgp),
      child_max_age: input.childMaxAge,
      ...input.duration,
      incl_transport: input.inclusions.transport,
      incl_guide: input.inclusions.guide,
      incl_meals: input.inclusions.meals,
      incl_accommodation: input.inclusions.accommodation,
      incl_equipment: input.inclusions.equipment,
      incl_entry_tickets: input.inclusions.entry_tickets,
      included_other: input.includedOther,
      not_included_other: input.notIncludedOther,
      notes: input.notes,
      itinerary: input.itinerary,
      extra_costs: input.extraCosts,
      pickup_area: input.pickupArea,
      pickup_instructions: input.pickupInstructions,
      departure_location: input.departureLocation,
      transport_to_destination: input.transportToDestination,
      transport_at_destination: input.transportAtDestination,
      meeting_point_map_url: input.meetingPointMapUrl,
      audience: input.audience,
      min_age: input.minAge,
      is_featured: input.isFeatured,
      unlimited_seats: input.unlimitedSeats,
    },
  }));

export type UpdateTripInput = z.input<typeof updateTripSchema>;
export type TripRowUpdate = z.output<typeof updateTripSchema>["row"];

// ------------------------------------------------------------------------------ status, media

export const tripIdSchema = uuid("not_found");
export const mediaIdSchema = uuid("not_found");

export const setTripStatusSchema = z.object({
  id: tripIdSchema,
  status: z.enum(["published", "unpublished"], { message: "invalid_transition" }),
});

/** After browser shrinking every photo is JPEG; videos are MP4 (AC-5). */
export const MEDIA_RULES = {
  photo: { contentType: "image/jpeg", extension: "jpg", maxBytes: 5 * 1024 * 1024 },
  video: { contentType: "video/mp4", extension: "mp4", maxBytes: 25 * 1024 * 1024 },
  poster: { contentType: "image/jpeg", maxBytes: 1024 * 1024 },
} as const;

/** Per trip limits, also enforced by the database (`private.media_limit`), whichever storage is used. */
export const MEDIA_LIMITS = {
  photo: platform.tripMediaPhotosMax,
  video: platform.tripMediaVideosMax,
} as const;

export type MediaKind = "photo" | "video";

/** The type and size checks for one prepared photo or video upload (and a video's poster). */
export function checkUploadSize(
  value: { kind: MediaKind; contentType: string; byteSize: number; posterBytes?: number },
  context: z.RefinementCtx,
): void {
  const rule = MEDIA_RULES[value.kind];
  if (value.contentType !== rule.contentType) {
    context.addIssue({ code: "custom", message: "invalid_type" });
  } else if (value.byteSize > rule.maxBytes) {
    context.addIssue({ code: "custom", message: "too_large" });
  } else if (value.kind === "video" && value.posterBytes === undefined) {
    context.addIssue({ code: "custom", message: "invalid_input" });
  } else if ((value.posterBytes ?? 0) > MEDIA_RULES.poster.maxBytes) {
    context.addIssue({ code: "custom", message: "too_large" });
  }
}

export const prepareMediaUploadSchema = z
  .object({
    target: z.literal("trip", "invalid_input"),
    id: tripIdSchema,
    kind: z.enum(["photo", "video"], { message: "invalid_type" }),
    contentType: z.string("invalid_type"),
    byteSize: z.number("too_large").int("too_large").min(1, "too_large"),
    /** A video's poster (spec 0027: each upload is signed for its exact size). */
    posterBytes: z.number("too_large").int("too_large").min(1, "too_large").optional(),
    /** Spec 0031: photos for the form's boxes are counted apart from an old trip's photos. */
    boxed: z.boolean().default(false),
  })
  .superRefine(checkUploadSize);

const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The storage path rule for a trip's media, the same as the database check. */
export function isTripMediaPath(tripId: string, path: string, kind: MediaKind | "poster"): boolean {
  const ending = kind === "photo" ? "\\.jpg" : kind === "video" ? "\\.mp4" : "-poster\\.jpg";
  return new RegExp(`^trips/${tripId}/${UUID_PART}${ending}$`).test(path);
}

export const addTripMediaSchema = z
  .object({
    tripId: tripIdSchema,
    kind: z.enum(["photo", "video"], { message: "invalid_type" }),
    path: z.string("upload_missing"),
    posterPath: z.string().nullable().optional(),
    width: z
      .number("invalid_input")
      .int("invalid_input")
      .min(1, "invalid_input")
      .max(10000, "invalid_input"),
    height: z
      .number("invalid_input")
      .int("invalid_input")
      .min(1, "invalid_input")
      .max(10000, "invalid_input"),
    /** Spec 0031: the photo box of the standard form this picture fills. */
    slot: z.enum(PHOTO_BOXES, { message: "invalid_input" }).nullable().default(null),
  })
  .transform((value, context) => {
    const posterPath = value.kind === "video" ? (value.posterPath ?? null) : null;
    if (
      !isTripMediaPath(value.tripId, value.path, value.kind) ||
      (value.kind === "video" &&
        (posterPath === null || !isTripMediaPath(value.tripId, posterPath, "poster")))
    ) {
      context.addIssue({ code: "custom", message: "upload_missing" });
      return z.NEVER;
    }
    return { ...value, posterPath, slot: value.kind === "photo" ? value.slot : null };
  });

export const updateMediaCaptionSchema = z.object({
  mediaId: mediaIdSchema,
  caption: optionalText(CAPTION_MAX, "invalid_caption"),
});

export const moveTripMediaSchema = z.object({
  mediaId: mediaIdSchema,
  direction: z.enum(["up", "down"], { message: "invalid_input" }),
});
