import { z } from "zod";

// Input rules for staff self service (spec 0002 AC-8, API surface). Mirrored by database checks.

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 72; // bcrypt's limit in Supabase Auth

export const PHONE_PATTERN = /^\+?[0-9 ]+$/;

/** Empty → null; otherwise digits, spaces, and a leading +, 8 to 20 characters. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine(
    (value) =>
      value === null || (PHONE_PATTERN.test(value) && value.length >= 8 && value.length <= 20),
    {
      message: "invalid_phone",
    },
  );

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "invalid_display_name")
  .max(80, "invalid_display_name");

export const profileSchema = z.object({
  displayName: displayNameSchema,
  phone: phoneSchema,
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "wrong_current_password").max(200, "wrong_current_password"),
  newPassword: z.string().min(PASSWORD_MIN, "weak_password").max(PASSWORD_MAX, "weak_password"),
});

/** The first issue's message is the action's result code. */
export function firstIssueCode(error: z.ZodError, fallback = "invalid_input"): string {
  return error.issues[0]?.message ?? fallback;
}
