import { z } from "zod";
import { platform } from "@/config/platform";

// Agency verification inputs (spec 0006 slice 08b, AC-15 to AC-17). Each issue message is the
// action's result code. The database enforces the same limits (check constraints, the item guard,
// and the `verification` bucket); the requirement list is here and in
// `private.verification_requirements()`, which must stay equal (amended 2026-11-20).

export const VERIFICATION_STATUSES = [
  "pending",
  "under_review",
  "approved",
  "more_info_required",
  "rejected",
  "suspended",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export type Requirement = (typeof platform.verificationRequirements)[number];

export const NOTES_MAX = 2000;
export const VALUE_MAX = 300;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const agencyId = z.uuid("not_found");
const requirement = z.enum(platform.verificationRequirements, { error: "unknown_requirement" });
const tick = z
  .string()
  .optional()
  .transform((value) => value === "on" || value === "true");

/** Plain text: line endings normalized and trimmed; blank is none. */
function optionalText(max: number, code: string) {
  return z
    .string()
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().max(max, { error: code, abort: true }))
    .transform((value) => (value === "" ? null : value));
}

/** AC-15, AC-16: the record form (status and notes). */
export const saveVerificationSchema = z.object({
  agencyId,
  status: z.enum(VERIFICATION_STATUSES, { error: "invalid_input" }),
  notes: optionalText(NOTES_MAX, "invalid_notes"),
});

/** AC-15: one requirement's value and mark (the document has its own actions). */
export const saveItemSchema = z.object({
  agencyId,
  requirement,
  value: optionalText(VALUE_MAX, "invalid_value"),
  checked: tick,
});

// ------------------------------------------------------------------------------ documents (AC-17)

export const DOCUMENT_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type DocumentContentType = (typeof DOCUMENT_CONTENT_TYPES)[number];

export const DOCUMENT_EXTENSIONS: Record<DocumentContentType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const prepareDocumentSchema = z.object({
  agencyId,
  requirement,
  contentType: z.enum(DOCUMENT_CONTENT_TYPES, { error: "invalid_type" }),
  byteSize: z
    .number({ error: "too_large" })
    .int("too_large")
    .min(1, "too_large")
    .max(platform.verificationDocumentMaxBytes, "too_large"),
});

/** A server prepared path: `<agency id>/<uuid>.<ext>`, in this agency's folder only. */
export const setDocumentSchema = z
  .object({
    agencyId,
    requirement,
    path: z.string().regex(new RegExp(`^${UUID}/${UUID}\\.(pdf|jpg|png|webp)$`), "upload_missing"),
  })
  .refine((input) => input.path.startsWith(`${input.agencyId}/`), {
    error: "upload_missing",
    path: ["path"],
  });

/** Removing or opening one requirement's document. */
export const documentRefSchema = z.object({ agencyId, requirement });

/** Owner 2026-12-22: approve an agency without its requirement checks. */
export const approveWithoutChecksSchema = z.object({ agencyId });
