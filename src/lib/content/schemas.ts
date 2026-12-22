import { z } from "zod";
import { hasVisibleLetters } from "@/lib/trips/schemas";
import { slugSchema } from "@/lib/admin/schemas";

// Admin content inputs (spec 0005 AC-13): destinations and the home hero image. Each issue message
// is the action's result code; the database enforces the same rules (check constraints and guards).

export const DESTINATION_NAME_MAX = 80;
/** Stored images are JPEG of at most 5 MiB after browser shrinking; the guards check the same. */
export const CONTENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** The long edge after browser shrinking, in pixels. */
export const CONTENT_IMAGE_EDGE = { hero: 2000, destination: 1600 } as const;

const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The database's folder rule for a destination image. */
export function isDestinationImagePath(destinationId: string, path: string): boolean {
  return new RegExp(`^destinations/${destinationId}/${UUID_PART}\\.jpg$`).test(path);
}

/** The database's name rule for the hero image. */
export function isHeroImagePath(path: string): boolean {
  return new RegExp(`^site/hero-${UUID_PART}\\.jpg$`).test(path);
}

const destinationName = z
  .string()
  .trim()
  .min(1, "invalid_name")
  .max(DESTINATION_NAME_MAX, "invalid_name");

/**
 * Spec 0018 AC-10, AC-11: the optional Arabic name for Arabic pages; blank clears it. When set it
 * holds a letter and no direction override characters (`hasVisibleLetters`).
 */
const destinationNameAr = z
  .string()
  .trim()
  .max(DESTINATION_NAME_MAX, "invalid_name_ar")
  .refine((value) => value === "" || hasVisibleLetters(value), "invalid_name_ar")
  .transform((value) => (value === "" ? null : value));

export const createDestinationSchema = z.object({
  name: destinationName,
  nameAr: destinationNameAr,
  slug: slugSchema,
});

export const renameDestinationSchema = z.object({
  id: z.uuid("not_found"),
  name: destinationName,
  nameAr: destinationNameAr,
});

/** Spec 0026: the database's limits for a photo credit and its source link. */
export const IMAGE_CREDIT_MAX = 160;
export const IMAGE_CREDIT_URL_MAX = 500;

/**
 * Spec 0026: a destination photo's credit (one line of plain text, blank clears it) and an
 * optional https link to the photo's source page; a link needs a credit. The database checks the
 * same (the guard also clears a credit when its image changes).
 */
export const setDestinationImageCreditSchema = z
  .object({
    id: z.uuid("not_found"),
    credit: z
      .string()
      .trim()
      .max(IMAGE_CREDIT_MAX, "invalid_image_credit")
      .refine((value) => !/\p{Cc}/u.test(value), "invalid_image_credit")
      .transform((value) => (value === "" ? null : value)),
    creditUrl: z
      .string()
      .trim()
      .max(IMAGE_CREDIT_URL_MAX, "invalid_image_credit_url")
      .refine(
        (value) => value === "" || /^https:\/\/[^\s\p{Cc}<>"]+$/u.test(value),
        "invalid_image_credit_url",
      )
      .transform((value) => (value === "" ? null : value)),
  })
  .refine((value) => value.creditUrl === null || value.credit !== null, {
    message: "invalid_image_credit",
  });

export const setDestinationImageSchema = z
  .object({ id: z.uuid("not_found"), path: z.string("upload_missing").nullable() })
  .refine((value) => value.path === null || isDestinationImagePath(value.id, value.path), {
    message: "upload_missing",
  });

export const setHeroImageSchema = z
  .object({ path: z.string("upload_missing").nullable() })
  .refine((value) => value.path === null || isHeroImagePath(value.path), {
    message: "upload_missing",
  });

export const prepareContentImageSchema = z
  .object({
    target: z.enum(["destination", "hero"], { message: "invalid_input" }),
    id: z.uuid("not_found").optional(),
    contentType: z.string("invalid_type"),
    byteSize: z.number("too_large").int("too_large").min(1, "too_large"),
  })
  .superRefine((value, context) => {
    if (value.target === "destination" && !value.id) {
      context.addIssue({ code: "custom", message: "not_found" });
    }
    if (value.contentType !== "image/jpeg") {
      context.addIssue({ code: "custom", message: "invalid_type" });
    } else if (value.byteSize > CONTENT_IMAGE_MAX_BYTES) {
      context.addIssue({ code: "custom", message: "too_large" });
    }
  });

export type ContentImageTarget = z.infer<typeof prepareContentImageSchema>["target"];
