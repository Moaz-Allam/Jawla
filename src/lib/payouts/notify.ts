import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { opsPayoutChangedEmail, opsRecipient, sendEmail } from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin } from "@/lib/site";

/**
 * Spec 0028: tells the team, after the response, that an agency replaced its payout details, so they
 * check with the agency before the next payout. Never carries the number itself.
 */
export function notifyPayoutChanged(input: { agencyId: string; agencyName: string }) {
  after(async () => {
    try {
      const to = opsRecipient();
      if (!to) return;
      await sendEmail({
        to,
        email: opsPayoutChangedEmail({
          agencyName: input.agencyName,
          adminUrl: `${appOrigin()}/admin/agencies/${input.agencyId}`,
        }),
        idempotencyKey: `payout-changed:${input.agencyId}:${randomUUID()}`,
        kind: "payout_changed",
      });
    } catch (error) {
      raiseAlert("Payout details change email failed", {
        agencyId: input.agencyId,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  });
}
