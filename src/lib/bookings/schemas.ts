import { z } from "zod";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { isCountryCode } from "./countries";

// Tourist input for checkout (spec 0004 AC-13, AC-15). The database checks everything again; these
// give specific messages per field. Issue messages are the result codes in messages/*.json.

export const REFERENCE_PATTERN = /^BK-[0-9A-HJKMNP-TV-Z]{6}$/;
export const NAME_MAX = 120;
const EMAIL_MAX = 254;
const PHONE_PATTERN = /^\+[1-9][0-9]{7,14}$/;
// Control characters (C0, DEL, C1) never belong in a name.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export const referenceSchema = z.string().regex(REFERENCE_PATTERN, "not_found");

// The anonymous PostHog id is optional; a malformed one is dropped, never an error.
// PostHog's anonymous ids are UUIDs; anything else is dropped (G1 review 2026-10-11). A caller can
// still name another visitor's id, which only skews analytics, never money or access.
export const analyticsIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/)
  .optional()
  .catch(undefined)
  .transform((value) => value || undefined);

/** Reserve Now: the chosen departure and travelers, the Turnstile token, and the page language. */
export const startCheckoutSchema = z.object({
  departureId: z.uuid("departure_closed"),
  adults: z
    .int("invalid_travelers")
    .min(1, "invalid_travelers")
    .max(platform.maxTravelersPerBooking, "invalid_travelers"),
  children: z
    .int("invalid_travelers")
    .min(0, "invalid_travelers")
    .max(platform.maxTravelersPerBooking, "invalid_travelers"),
  turnstileToken: z
    .string("bot_check_failed")
    .min(1, "bot_check_failed")
    .max(2048, "bot_check_failed"),
  locale: z.enum(routing.locales, "invalid_input"),
  analyticsId: analyticsIdSchema,
});

export type StartCheckoutInput = z.input<typeof startCheckoutSchema>;

/** A full name in any script: trimmed, 1 to 120 characters, no control characters. */
export const fullNameSchema = z
  .string("invalid_name")
  .trim()
  .min(1, "invalid_name")
  .max(NAME_MAX, "invalid_name")
  .refine((value) => !CONTROL.test(value), "invalid_name");

const emailSchema = z
  .string("invalid_email")
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX, "invalid_email")
  .pipe(z.email("invalid_email"));

/** `+` and the country code; spaces are ignored ("+20 100 123 4567" is fine). */
export const phoneSchema = z
  .string("invalid_phone")
  .transform((value) => value.replace(/\s+/g, ""))
  .pipe(z.string().regex(PHONE_PATTERN, "invalid_phone"));

export const nationalitySchema = z
  .string("invalid_nationality")
  .trim()
  .toUpperCase()
  .refine(isCountryCode, "invalid_nationality");

export const travelerSchema = z.object({
  fullName: fullNameSchema,
  type: z.enum(["adult", "child"], "invalid_travelers"),
  /**
   * Spec 0034: a traveler's own nationality prices their add-ons (owner 2026-12-30). Optional for the
   * others; the lead's is `nationality`. Blank means not given.
   */
  nationality: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    nationalitySchema.optional(),
  ),
});

/** The checkout form: the lead traveler's contact, then every traveler, lead first. */
export const checkoutDetailsSchema = z.object({
  reference: referenceSchema,
  email: emailSchema,
  phone: phoneSchema,
  nationality: nationalitySchema,
  travelers: z
    .array(travelerSchema, "invalid_travelers")
    .min(1, "invalid_travelers")
    .max(platform.maxTravelersPerBooking, "invalid_travelers"),
  /** Spec 0029: "Save this card"; counts only for a signed in tourist. Anything odd means no. */
  saveCard: z.boolean().optional().catch(false),
  /** Spec 0034: the add-ons ticked, by key. The database prices them and refuses any it does not sell. */
  addOns: z
    .array(z.string().regex(/^\d{1,2}:[a-z0-9_]{1,60}$/, "add_on_unknown"), "add_on_unknown")
    .max(40, "too_many_add_ons")
    .optional(),
  /** Spec 0035: on a trip that leaves from several cities, the one the travelers start from. */
  departureCity: z
    .string("city_choice_required")
    .regex(/^[a-z]+(_[a-z]+)*$/, "city_choice_required")
    .max(40, "city_choice_required")
    .optional(),
  /** Spec 0034: on a trip with both ways to join, which one; the hotel for a pickup. */
  joinsBy: z.enum(["meeting", "hotel"], "pickup_choice_required").optional(),
  hotelName: z
    .string("invalid_hotel_name")
    .transform((value) =>
      value
        .replace(/[\p{Cc}\p{Cf}]/gu, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .pipe(z.string().max(80, "invalid_hotel_name"))
    .optional(),
});

export type CheckoutDetailsInput = z.input<typeof checkoutDetailsSchema>;
export type CheckoutDetails = z.output<typeof checkoutDetailsSchema>;

/**
 * Field errors keyed by form field (`email`, `phone`, `nationality`, `travelers.0.fullName`, ...),
 * one code each, so the form marks every wrong field at once.
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

/** Spec 0019 AC-11: a signed in tourist's saved details (Settings), the checkout rules. */
export const touristDetailsSchema = z.object({
  fullName: fullNameSchema,
  phone: phoneSchema,
  nationality: nationalitySchema,
});

export type TouristDetails = z.output<typeof touristDetailsSchema>;

export const CANCELLATION_REASON_MAX = 500;
// A system code is never a reason (refund reasons use them; spec 0009).
const SYSTEM_REASONS = new Set([
  "seats_unavailable",
  "departure_unavailable",
  "amount_mismatch",
  "duplicate_payment",
  "booking_cancelled",
]);

const range = (from: number, to: number) =>
  `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`;
/**
 * Spec 0019 (security review 2026-12-10): what a request reason or decline note may not hold. Control
 * characters but the line break, and the bidi overrides and isolates (U+202A to U+202E, U+2066 to
 * U+2069) that could make the admin view read differently from what was sent. The same set as
 * `private.has_hidden_characters`; built from code points so no invisible character is in this file.
 */
export const HIDDEN_TEXT = new RegExp(
  `[${range(0x01, 0x09)}${range(0x0b, 0x1f)}${range(0x7f, 0x9f)}${range(0x202a, 0x202e)}${range(0x2066, 0x2069)}]`,
  "u",
);

/** Line breaks as a browser sends them (CRLF) become LF and tabs spaces, then the text is trimmed. */
export function plainText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim();
}

/** Spec 0019 AC-12, AC-13: a tourist's cancellation request from the booking page. */
export const cancellationRequestSchema = z.object({
  reference: referenceSchema,
  reason: z
    .string("invalid_reason")
    .transform(plainText)
    .pipe(
      z
        .string()
        .min(1, "invalid_reason")
        .max(CANCELLATION_REASON_MAX, "invalid_reason")
        .refine((value) => !HIDDEN_TEXT.test(value), "invalid_reason")
        .refine((value) => !SYSTEM_REASONS.has(value.toLowerCase()), "invalid_reason"),
    ),
});
