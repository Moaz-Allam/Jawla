import "server-only";
import { raiseAlert } from "@/lib/observability/alerts";
import { resolveEmailSettings, sendWithResend, writeToOutbox } from "./transport";
import type { RenderedEmail } from "./templates";

// The single door to email (rule 4). Everything outside src/lib/email/ imports from here only.
export {
  cancellationEmail,
  cancellationRequestEmail,
  confirmationEmail,
  opsAlertEmail,
  opsBookingEmail,
  opsPayoutChangedEmail,
  opsRecheckEmail,
  refundEmail,
  reviewRequestEmail,
  touristSignInEmail,
  type CancellationEmailData,
  type CancellationRequestEmailData,
  type ConfirmationEmailData,
  type OpsAlertEmailData,
  type OpsAlertReason,
  type OpsBookingEmailData,
  type RefundEmailData,
  type RenderedEmail,
  type ReviewRequestEmailData,
  type TouristSignInEmailData,
} from "./templates";
export {
  staffLockedEmail,
  staffNewDeviceEmail,
  staffResetEmail,
  staffSecurityChangedEmail,
  type StaffLockedEmailData,
  type StaffSecurityChange,
  type StaffSecurityChangedEmailData,
  type StaffNewDeviceEmailData,
  type StaffResetEmailData,
} from "./staff-templates";
export {
  customOffersEmail,
  type CustomRequestBrief,
  customRequestEmail,
  customRequestsSummaryEmail,
  customTripBookedEmail,
} from "./custom-trip-templates";
export { EmailSendError } from "./transport";

export type SendResult = { status: "sent" } | { status: "skipped"; reason: string };

/**
 * Sends one email under an idempotency key (`<booking id>:<kind>` for booking emails, AC-29).
 * `sent` means Resend accepted it (or the outbox wrote it): only then may the caller mark it sent.
 * `skipped` means email is off here (missing settings on a deployment, AC-35): a warning is raised,
 * nothing is marked, and the flow continues. Throws when sending failed; the caller retries later.
 */
export async function sendEmail(input: {
  to: string;
  email: RenderedEmail;
  idempotencyKey: string;
  kind: string;
}): Promise<SendResult> {
  const settings = resolveEmailSettings(process.env);
  if (settings.mode === "off") {
    raiseAlert(
      "Email is off: an email was skipped",
      { kind: input.kind, reason: settings.reason },
      "warning",
    );
    return { status: "skipped", reason: settings.reason };
  }
  if (settings.mode === "outbox") await writeToOutbox(settings, input);
  else await sendWithResend(settings, input);
  return { status: "sent" };
}

/** Whether emails go out through Resend here (not the local outbox, not off): its quota applies. */
export function sendsWithResend(): boolean {
  return resolveEmailSettings(process.env).mode === "resend";
}

/** Whether emails can go out here and whether the team's address is set; raises no warning. */
export function emailStatus(): { on: boolean; ops: boolean } {
  const settings = resolveEmailSettings(process.env);
  return { on: settings.mode !== "off", ops: settings.mode !== "off" && Boolean(settings.ops) };
}

/** The team's address for ops emails, or null (ops emails are then skipped with a warning). */
export function opsRecipient(): string | null {
  const settings = resolveEmailSettings(process.env);
  if (settings.mode !== "off" && !settings.ops) {
    raiseAlert("OPS_EMAIL is not set: ops emails are skipped", {}, "warning");
  }
  return settings.ops;
}
