import { z } from "zod";
import { BRING, CITIES } from "./lists";

// What an admin may write into the lists (spec 0031). These words end up inside sentences on every
// page that uses them, so each one is a single short line, in both languages. Unit tested.

const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2, "invalid_option_text").max(max, "invalid_option_text"));
const optionalLine = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max, "invalid_option_text"))
    .transform((value) => (value === "" ? undefined : value))
    .optional();

/** The longest texts that still leave a title and a sentence within their own limits. */
export const OPTION_TEXT = {
  label: 45,
  line: 110,
  see: 70,
  verb: 60,
  noun: 50,
  headline: 30,
  gear: 40,
} as const;

const id = z.uuid("not_found").nullable();
const names = { id, label: line(OPTION_TEXT.label), labelAr: line(OPTION_TEXT.label) };

/** The same addresses the database accepts. */
const MAP_URL = /^https:\/\/((www\.)?google\.com\/maps|maps\.app\.goo\.gl\/|goo\.gl\/maps)[^\s]*$/;

/** A pair is written in both languages or in neither. */
const paired = (a: string | undefined, b: string | undefined) =>
  (a === undefined) === (b === undefined);

export const optionSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...names,
      kind: z.literal("place"),
      destinationId: z.uuid("invalid_destination"),
      line: line(OPTION_TEXT.line),
      lineAr: line(OPTION_TEXT.line),
      see: line(OPTION_TEXT.see),
      seeAr: line(OPTION_TEXT.see),
      do: z
        .array(z.string().regex(/^[a-z0-9_]{1,60}$/, "invalid_option_text"))
        .min(1, "invalid_option_text")
        .max(40, "invalid_option_text"),
    }),
    z.strictObject({
      ...names,
      kind: z.literal("activity"),
      verb: line(OPTION_TEXT.verb),
      noun: line(OPTION_TEXT.noun),
      nounAr: line(OPTION_TEXT.noun),
      headline: optionalLine(OPTION_TEXT.headline),
      headlineAr: optionalLine(OPTION_TEXT.headline),
      gear: optionalLine(OPTION_TEXT.gear),
      gearAr: optionalLine(OPTION_TEXT.gear),
      free: z.boolean(),
      bring: z.array(z.enum(BRING)).max(BRING.length),
    }),
    z.strictObject({
      ...names,
      kind: z.literal("meeting_point"),
      city: z.enum(CITIES, "invalid_option_text"),
      mapUrl: z.string().trim().max(500, "invalid_map_url").regex(MAP_URL, "invalid_map_url"),
    }),
  ])
  .superRefine((value, context) => {
    if (
      value.kind === "activity" &&
      !(paired(value.headline, value.headlineAr) && paired(value.gear, value.gearAr))
    ) {
      context.addIssue({ code: "custom", message: "invalid_option_text" });
    }
  });

export type OptionInput = z.output<typeof optionSchema>;

/** The database row of a list item, but for its code. */
export function optionRow(value: OptionInput) {
  const shared = { kind: value.kind, label: value.label, label_ar: value.labelAr };
  if (value.kind === "place") {
    return {
      ...shared,
      destination_id: value.destinationId,
      city: null,
      details: {
        line: value.line,
        line_ar: value.lineAr,
        see: value.see,
        see_ar: value.seeAr,
        do: value.do,
      },
    };
  }
  if (value.kind === "activity") {
    return {
      ...shared,
      destination_id: null,
      city: null,
      details: {
        verb: value.verb,
        noun: value.noun,
        noun_ar: value.nounAr,
        ...(value.headline ? { headline: value.headline, headline_ar: value.headlineAr } : {}),
        ...(value.gear ? { gear: value.gear, gear_ar: value.gearAr } : {}),
        ...(value.free ? { free: true } : {}),
        bring: [...value.bring],
      },
    };
  }
  return {
    ...shared,
    destination_id: null,
    city: value.city,
    details: { map_url: value.mapUrl },
  };
}
