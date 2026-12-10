"use server";

import { cookies, headers } from "next/headers";
import { dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { appOrigin } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { touristBookingAccess, touristUserId } from "@/lib/tourists/queries";
import { openBookingPage } from "./booking-page";
import { rawClientAddress } from "./client-address";
import { sendCancellationRequestNotice, sendOpsAlert } from "./notifications";
import { cancellationRequestSchema } from "./schemas";
import { checkoutCookieName, viewCookieName } from "./tokens";

// A tourist asks to cancel a confirmed booking (spec 0019 AC-12, AC-13, AC-15; owner decision
// 2026-12-10: anyone who can open the booking page may ask). Access is checked exactly as the page
// checks it, failed token checks counted (rule 9): the link (`link`) or the checkout cookie of the
// browser that booked (`browser`) goes to the token writer with the booking it opened; a signed in
// tourist passes the My bookings test under their own session, then the account writer checks that
// test again in Postgres for their user id. Both writers are service role only, so every request
// passes here and alerts the team (security review 2026-12-10). A request sent with the link is also
// told to the booking's own address, since a forwarded link can ask too (owner 2026-12-10). Nothing
// changes on the booking until an admin confirms. The emails and the event run after the commit; a
// failure is logged and never undoes the request. The reason is never logged or emailed.

export type CancellationRequestVia = "link" | "browser" | "account";

export type CancellationRequestState = { ok: true } | { ok: false; code: string } | null;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

type Written = { request_id: string; booking_id: string; created_at: string };

export async function requestCancellation(
  _previous: CancellationRequestState,
  formData: FormData,
): Promise<CancellationRequestState> {
  const parsed = cancellationRequestSchema.safeParse({
    reference: text(formData, "reference"),
    reason: text(formData, "reason"),
  });
  if (!parsed.success) {
    return { ok: false, code: parsed.error.issues[0]?.message ?? "invalid_reason" };
  }
  const { reference, reason } = parsed.data;

  const jar = await cookies();
  const opened = await openBookingPage(
    reference,
    {
      linkToken: jar.get(viewCookieName(reference))?.value ?? null,
      cookieToken: jar.get(checkoutCookieName(reference))?.value,
    },
    rawClientAddress(await headers()),
  );

  let via: CancellationRequestVia;
  let result: { data: Written[] | null; error: { code?: string; message?: string } | null };
  if (opened) {
    via = opened.via === "cookie" ? "browser" : "link";
    result = await createAdminClient().schema("api").rpc("request_cancellation_by_token", {
      p_booking_id: opened.booking.id,
      p_via: via,
      p_reason: reason,
    });
  } else {
    const userId = await touristUserId();
    if (!userId || !(await touristBookingAccess(reference)))
      return { ok: false, code: "not_found" };
    via = "account";
    result = await createAdminClient().schema("api").rpc("request_cancellation_by_account", {
      p_user_id: userId,
      p_reference: reference,
      p_reason: reason,
    });
  }

  if (result.error) {
    const known = dbError(result.error);
    if (known) return { ok: false, code: known.code };
    throw new Error(`requestCancellation failed (${result.error.code ?? "unknown"}).`);
  }
  const written = result.data?.[0];
  if (!written) throw new Error("requestCancellation: the writer returned no row.");

  await afterRequest(reference, written, via);
  return { ok: true };
}

/**
 * AC-15: the booking's address for a link request (first, so it is out before the team's alert),
 * the team's alert email, and the product event; the alert and the event carry no personal data.
 */
async function afterRequest(reference: string, written: Written, via: CancellationRequestVia) {
  logger.info("booking.cancellation_requested", { reference, via });
  if (via === "link") await sendCancellationRequestNotice(written.booking_id, written.request_id);
  try {
    await sendOpsAlert(
      {
        reason: "cancellation_requested",
        reference,
        detail: null,
        amount: null,
        adminUrl: `${appOrigin()}/admin/bookings/${reference}`,
      },
      `${written.booking_id}:cancellation_request:${written.request_id}`,
    );
  } catch (error) {
    logger.error("booking.cancellation_request_alert_failed", {
      reference,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
  try {
    const { data } = await createAdminClient()
      .from("bookings")
      .select("analytics_id")
      .eq("id", written.booking_id)
      .maybeSingle();
    await captureServerEvent(
      "cancellation_request_sent",
      { analyticsId: data?.analytics_id ?? null, bookingId: written.booking_id },
      { via },
    );
  } catch (error) {
    logger.warn("booking.cancellation_request_event_failed", {
      reference,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
