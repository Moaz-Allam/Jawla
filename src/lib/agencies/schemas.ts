import { z } from "zod";
import { platform } from "@/config/platform";
import { cairoToday } from "@/lib/departures/time";
import { CAPTION_MAX, MEDIA_RULES, type MediaKind } from "@/lib/trips/schemas";
import { containsContact } from "./contact";

// Agency profile and media inputs (spec 0006 AC-7, AC-8). Each issue message is the action's result
// code. The database enforces the same rules (check constraints and the guards), and the contact rule
// (`contact_in_text`) in both places.

export const ABOUT_MAX = 2000;
export const OFFICE_AREA_MAX = 120;
export const FOUNDED_YEAR_MIN = 1900;

/** AC-7: the latest founding year is the current year in Cairo (as trips), never a future one. */
export function foundedYearMax(now: Date = new Date()): number {
  return Number(cairoToday(now).slice(0, 4));
}

/** Plain text: line endings normalized and trimmed; blank clears the field. */
function optionalText(max: number, code: string) {
  return z
    .string()
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().max(max, { error: code, abort: true }));
}

/** AC-7: About, the title, and captions refuse contact details. */
function withoutContacts<T extends z.ZodType<string>>(schema: T) {
  return schema
    .refine((value) => !containsContact(value), "contact_in_text")
    .transform((value) => (value === "" ? null : value));
}

const aboutSchema = withoutContacts(optionalText(ABOUT_MAX, "invalid_about"));

const officeAreaSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(OFFICE_AREA_MAX, { error: "invalid_office_area", abort: true }))
  // Q27 (owner, 2026-11-19): shown on every card and trip page, so no contact details either.
  .refine((value) => !containsContact(value), "contact_in_text")
  .transform((value) => (value === "" ? null : value));

function foundedYearSchema(max: number) {
  return z.string().transform((raw, context) => {
    const value = raw.trim();
    if (value === "") return null;
    const year = /^\d{4}$/.test(value) ? Number(value) : Number.NaN;
    if (!(year >= FOUNDED_YEAR_MIN && year <= max)) {
      context.addIssue({ code: "custom", message: "invalid_founded_year" });
      return z.NEVER;
    }
    return year;
  });
}

/** AC-7: the public profile form (logo and media have their own actions). */
export function agencyProfileSchema(now: Date = new Date()) {
  return z.object({
    id: z.uuid("not_found"),
    about: aboutSchema,
    officeArea: officeAreaSchema,
    foundedYear: foundedYearSchema(foundedYearMax(now)),
  });
}

// ------------------------------------------------------------------------------ logo (AC-7)

export const LOGO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type LogoContentType = (typeof LOGO_CONTENT_TYPES)[number];

/** The stored file's limit, the one the agency guard enforces (1 MiB). */
export const LOGO_MAX_BYTES = 1024 * 1024;

export const LOGO_EXTENSIONS: Record<LogoContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** A pattern is never built from an id that is not a plain uuid (security review 08a). */
const UUID_ONLY = new RegExp("^" + UUID_PART + "$");

/** The logo path rule, the same as the `agencies_logo_path_folder` check. */
export function isLogoPath(agencyId: string, path: string): boolean {
  if (!UUID_ONLY.test(agencyId)) return false;
  return new RegExp(`^agencies/${agencyId}/logo-${UUID_PART}\\.(jpg|png|webp)$`).test(path);
}

export const prepareLogoUploadSchema = z.object({
  agencyId: z.uuid("not_found"),
  contentType: z.enum(LOGO_CONTENT_TYPES, { message: "invalid_type" }),
  byteSize: z
    .number("too_large")
    .int("too_large")
    .min(1, "too_large")
    .max(LOGO_MAX_BYTES, "too_large"),
});

export const setLogoSchema = z
  .object({ agencyId: z.uuid("not_found"), path: z.string().nullable() })
  .refine((value) => value.path === null || isLogoPath(value.agencyId, value.path), {
    message: "upload_missing",
  });

// ------------------------------------------------------------------------------ media (AC-8)

/** Per agency limits, also enforced by the database (media_limit). */
export const AGENCY_MEDIA_LIMITS = {
  photo: platform.agencyMediaPhotosMax,
  video: platform.agencyMediaVideosMax,
} as const;

/** The storage path rule for an agency's media, the same as the `agency_media_paths` check. */
export function isAgencyMediaPath(
  agencyId: string,
  path: string,
  kind: MediaKind | "poster",
): boolean {
  const ending = kind === "photo" ? "\\.jpg" : kind === "video" ? "\\.mp4" : "-poster\\.jpg";
  if (!UUID_ONLY.test(agencyId)) return false;
  return new RegExp(`^agencies/${agencyId}/${UUID_PART}${ending}$`).test(path);
}

export const prepareAgencyMediaSchema = z
  .object({
    agencyId: z.uuid("not_found"),
    kind: z.enum(["photo", "video"], { message: "invalid_type" }),
    contentType: z.string("invalid_type"),
    byteSize: z.number("too_large").int("too_large").min(1, "too_large"),
  })
  .superRefine((value, context) => {
    const rule = MEDIA_RULES[value.kind];
    if (value.contentType !== rule.contentType) {
      context.addIssue({ code: "custom", message: "invalid_type" });
    } else if (value.byteSize > rule.maxBytes) {
      context.addIssue({ code: "custom", message: "too_large" });
    }
  });

const dimension = z
  .number("invalid_input")
  .int("invalid_input")
  .min(1, "invalid_input")
  .max(10000, "invalid_input");

export const addAgencyMediaSchema = z
  .object({
    agencyId: z.uuid("not_found"),
    kind: z.enum(["photo", "video"], { message: "invalid_type" }),
    path: z.string("upload_missing"),
    posterPath: z.string().nullable().optional(),
    width: dimension,
    height: dimension,
  })
  .transform((value, context) => {
    const posterPath = value.kind === "video" ? (value.posterPath ?? null) : null;
    if (
      !isAgencyMediaPath(value.agencyId, value.path, value.kind) ||
      (value.kind === "video" &&
        (posterPath === null || !isAgencyMediaPath(value.agencyId, posterPath, "poster")))
    ) {
      context.addIssue({ code: "custom", message: "upload_missing" });
      return z.NEVER;
    }
    return { ...value, posterPath };
  });

export const agencyMediaCaptionSchema = z.object({
  mediaId: z.uuid("not_found"),
  caption: withoutContacts(optionalText(CAPTION_MAX, "invalid_caption")),
});

export const agencyMediaIdSchema = z.uuid("not_found");

export const moveAgencyMediaSchema = z.object({
  mediaId: agencyMediaIdSchema,
  direction: z.enum(["up", "down"], { message: "invalid_input" }),
});
