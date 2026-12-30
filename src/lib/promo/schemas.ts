import { z } from "zod";
import { CODE_PATTERN, normalizeCode } from "./code";

// The admin promo code form (spec 0032 AC-1). Refusal codes map to admin.errors.* messages. The
// database checks every rule again (promo_codes constraints and its guard).

// A real calendar day: "2027-02-30" passes the shape but not the round trip.
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "invalid_promo_date")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "invalid_promo_date");
const optionalDay = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.union([z.literal(""), day]))
  .transform((value) => (value === "" ? null : value));
const ids = z.array(z.uuid()).max(200);

export const promoCodeSchema = z
  .object({
    id: z.uuid().nullable(),
    label: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.string().min(1, "invalid_promo_label").max(80, "invalid_promo_label")),
    code: z
      .string()
      .transform((value) => normalizeCode(value) ?? "")
      .pipe(z.string().regex(CODE_PATTERN, "invalid_promo_code")),
    percent: z.coerce
      .number("invalid_promo_percent")
      .int("invalid_promo_percent")
      .min(1, "invalid_promo_percent")
      .max(90, "invalid_promo_percent"),
    startsOn: day,
    endsOn: optionalDay,
    /** Whole EGP, empty for no cap. */
    maxDiscountEgp: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.union([z.literal(""), z.string().regex(/^\d{1,7}$/, "invalid_promo_cap")]))
      .transform((value) => (value === "" ? null : Number(value)))
      .refine((value) => value === null || (value >= 1 && value <= 1_000_000), "invalid_promo_cap"),
    firstBookingOnly: z.boolean(),
    scope: z.enum(["all", "agencies", "trips"], "invalid_promo_scope"),
    agencyIds: ids,
    tripIds: ids,
    status: z.enum(["active", "paused", "archived"], "invalid_promo_status"),
  })
  .refine((value) => value.endsOn === null || value.endsOn >= value.startsOn, {
    message: "invalid_promo_dates",
  })
  .refine(
    (value) =>
      (value.scope !== "agencies" || value.agencyIds.length > 0) &&
      (value.scope !== "trips" || value.tripIds.length > 0),
    { message: "promo_targets_required" },
  );

export type PromoCodeInput = z.input<typeof promoCodeSchema>;
export type PromoCodeForm = z.output<typeof promoCodeSchema>;
