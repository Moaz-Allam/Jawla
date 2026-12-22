import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { consumeRateLimit } from "@/lib/bookings/rate-limit";
import {
  type RenderedEmail,
  sendEmail,
  sendsWithResend,
  type StaffSecurityChange,
  staffSecurityChangedEmail,
} from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

// Spec 0023 AC-12: every staff email (sign in paused, reset link, new device, security change) goes
// out through here. Anyone can ask for a reset or type wrong passwords, so these emails are capped
// across all staff per hour and per day where Resend sends (not the local outbox): they must never
// use up the Resend quota the booking emails need. Reset links have their own budget, so notices
// can never use them up, and so do admins' notices: strangers and agency logins can use up the shared
// notices, but never drop an admin's new device warning (security review, 2026-12-13).

type AdminClient = ReturnType<typeof createAdminClient>;

export type StaffEmailBudget = "notices" | "resetLinks";

type SharedBudget = StaffEmailBudget | "adminNotices";

const BUDGET_KEY: Record<SharedBudget, string> = {
  notices: "notice",
  resetLinks: "reset",
  adminNotices: "admin",
};

/** Whether the login is an admin. On a failed read the notice counts against the shared budget. */
async function isAdminLogin(admin: AdminClient, userId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("staff_members")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  return !error && data?.role === "admin";
}

/**
 * Sends a staff email unless its budget is used up; returns whether it was sent. A notice names its
 * login (`userId`): one login gets at most `perLoginPerDay` notices, counted before the shared
 * budget, so no single login can use up everyone's notices. An admin's notices count against the
 * admins' own budget instead of the shared one.
 */
export async function sendStaffEmail(
  admin: AdminClient,
  input: { to: string; email: RenderedEmail; idempotencyKey: string; kind: string },
  budget: StaffEmailBudget = "notices",
  userId?: string,
): Promise<boolean> {
  if (sendsWithResend()) {
    let shared: SharedBudget = budget;
    if (budget === "notices") {
      if (!userId) throw new Error("A staff notice needs its login.");
      const own = await consumeRateLimit(admin, `smail:notice:user:${userId}`, {
        attempts: platform.staffEmails.notices.perLoginPerDay,
        windowMinutes: 24 * 60,
      });
      if (!own.ok) {
        raiseAlert(
          "Staff email cap reached: an email was skipped",
          { kind: input.kind, budget: "login" },
          "warning",
        );
        return false;
      }
      if (await isAdminLogin(admin, userId)) shared = "adminNotices";
    }
    const caps = platform.staffEmails[shared];
    const key = BUDGET_KEY[shared];
    const hour = await consumeRateLimit(admin, `smail:${key}:hour`, {
      attempts: caps.perHour,
      windowMinutes: 60,
    });
    const day = hour.ok
      ? await consumeRateLimit(admin, `smail:${key}:day`, {
          attempts: caps.perDay,
          windowMinutes: 24 * 60,
        })
      : hour;
    if (!hour.ok || !day.ok) {
      raiseAlert(
        "Staff email cap reached: an email was skipped",
        { kind: input.kind, budget: shared },
        "warning",
      );
      return false;
    }
  }
  const result = await sendEmail(input);
  return result.status === "sent";
}

/**
 * Tells the login, after the response, that its password or two step sign in changed (a reset, two
 * step sign in turned off, a recovery code used). Never blocks or fails the change itself.
 */
export function notifySecurityChange(input: {
  email: string;
  userId: string;
  change: StaffSecurityChange;
  locale: AppLocale;
}) {
  const at = new Date();
  after(async () => {
    try {
      await sendStaffEmail(
        createAdminClient(),
        {
          to: input.email,
          email: staffSecurityChangedEmail({
            locale: input.locale,
            change: input.change,
            at,
            resetUrl: `${appOrigin()}${localePath(input.locale, "/login/forgot")}`,
          }),
          // One key per event: nothing retries this send, and a repeat of the same change is news.
          idempotencyKey: `staff-changed:${input.userId}:${randomUUID()}`,
          kind: "staff_security_changed",
        },
        "notices",
        input.userId,
      );
    } catch (error) {
      raiseAlert(
        "Staff security change email failed",
        { change: input.change, error: error instanceof Error ? error.message : "unknown" },
        "error",
      );
    }
  });
}
