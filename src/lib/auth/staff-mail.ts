import "server-only";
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

// Spec 0023 review: every staff email (sign in paused, reset link, new device, security change)
// goes out through here. Anyone can ask for a reset or type wrong passwords, so these emails are
// capped across all staff per hour and per day: they must never use up the Resend quota the
// booking emails need. The cap counts only where Resend sends (not the local outbox).

type AdminClient = ReturnType<typeof createAdminClient>;

const { perHour, perDay } = platform.staffEmails;

/** Sends a staff email unless the cap is reached; returns whether it was sent. */
export async function sendStaffEmail(
  admin: AdminClient,
  input: { to: string; email: RenderedEmail; idempotencyKey: string; kind: string },
): Promise<boolean> {
  if (sendsWithResend()) {
    const hour = await consumeRateLimit(admin, "smail:global:hour", {
      attempts: perHour,
      windowMinutes: 60,
    });
    const day = hour.ok
      ? await consumeRateLimit(admin, "smail:global:day", {
          attempts: perDay,
          windowMinutes: 24 * 60,
        })
      : hour;
    if (!hour.ok || !day.ok) {
      raiseAlert("Staff email cap reached: an email was skipped", { kind: input.kind }, "warning");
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
      await sendStaffEmail(createAdminClient(), {
        to: input.email,
        email: staffSecurityChangedEmail({
          locale: input.locale,
          change: input.change,
          at,
          resetUrl: `${appOrigin()}${localePath(input.locale, "/login/forgot")}`,
        }),
        idempotencyKey: `staff-changed:${input.userId}:${input.change}:${Math.floor(at.getTime() / 60_000)}`,
        kind: "staff_security_changed",
      });
    } catch (error) {
      raiseAlert(
        "Staff security change email failed",
        { change: input.change, error: error instanceof Error ? error.message : "unknown" },
        "error",
      );
    }
  });
}
