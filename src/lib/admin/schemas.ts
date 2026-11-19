import { z } from "zod";
import { containsContact } from "@/lib/agencies/contact";
import { displayNameSchema, phoneSchema } from "@/lib/auth/schemas";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";

// Admin form inputs (spec 0002 AC-5 to AC-10). Each issue message is the action's result code.
// The database enforces the same rules (check constraints, guard triggers).

export { SLUG_MAX, SLUG_PATTERN };

/** Suggests a slug from an agency name (the admin can edit it before creating). */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
}

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(SLUG_MAX, "invalid_slug")
  .regex(SLUG_PATTERN, "invalid_slug");

// Spec 0006 AC-7 (Q27, owner 2026-11-19): names are public on every agency surface, so they refuse
// contact details too (the agency guard does the same in the database).
const agencyName = z
  .string()
  .trim()
  .min(1, "invalid_name")
  .max(120, { error: "invalid_name", abort: true })
  .refine((value) => !containsContact(value), "contact_in_text");
const optionalArabicName = z
  .string()
  .trim()
  .max(120, { error: "invalid_name", abort: true })
  .refine((value) => !containsContact(value), "contact_in_text")
  .transform((value) => (value === "" ? null : value));

export const createAgencySchema = z.object({
  slug: slugSchema,
  name: agencyName,
  nameAr: optionalArabicName,
});

export const updateAgencySchema = z.object({
  id: z.uuid("not_found"),
  name: agencyName,
  nameAr: optionalArabicName,
});

/**
 * Spec 0005 AC-13: a short public title, one line, at most 80 characters; blank clears it. Spec 0006
 * AC-7: never contact details (the database refuses them too).
 */
export const AGENCY_TAGLINE_MAX = 80;
export const agencyTaglineSchema = z.object({
  id: z.uuid("not_found"),
  tagline: z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(AGENCY_TAGLINE_MAX, { error: "tagline_too_long", abort: true }))
    .refine((value) => !containsContact(value), "contact_in_text")
    .transform((value) => (value === "" ? null : value)),
});

/** The state an admin asks for: "true" disables, "false" enables. */
export const disabledFlagSchema = z.enum(["true", "false"]).transform((value) => value === "true");

/** Disable needs a reason and an explicit confirmation; enable needs neither (AC-9, AC-10). */
export const setDisabledSchema = z
  .object({
    disabled: z.enum(["true", "false"]).transform((value) => value === "true"),
    reason: z.string().trim().max(500, "reason_required"),
    confirm: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (!value.disabled) return;
    if (value.reason === "") context.addIssue({ code: "custom", message: "reason_required" });
    else if (value.confirm !== "yes")
      context.addIssue({ code: "custom", message: "confirm_required" });
  });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "invalid_email")
  .pipe(z.email("invalid_email"));

export const createStaffSchema = z
  .object({
    role: z.enum(["admin", "agency"], { message: "invalid_input" }),
    email: emailSchema,
    displayName: displayNameSchema,
    phone: phoneSchema,
    agencyId: z.string().trim(),
  })
  .transform((value, context) => {
    if (value.role === "admin") return { ...value, agencyId: null };
    const agencyId = z.uuid().safeParse(value.agencyId);
    if (!agencyId.success) {
      context.addIssue({ code: "custom", message: "agency_required" });
      return z.NEVER;
    }
    return { ...value, agencyId: agencyId.data };
  });

export const userIdSchema = z.uuid("not_found");
export const agencyIdSchema = z.uuid("not_found");
