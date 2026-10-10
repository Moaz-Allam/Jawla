"use server";

import { cookies, headers } from "next/headers";
import { platform } from "@/config/platform";
import { type DbErrorDetail, dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { isDeployment } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { addressKey, clientHash, rawClientAddress } from "./client-address";
import { loadCheckoutBooking } from "./queries";
import { consumeRateLimit, retryMinutes } from "./rate-limit";
import {
  type CheckoutDetailsInput,
  checkoutDetailsSchema,
  fieldErrors,
  referenceSchema,
  type StartCheckoutInput,
  startCheckoutSchema,
} from "./schemas";
import { checkoutCookieName, checkoutToken } from "./tokens";
import { verifyTurnstile } from "./turnstile";

// Tourist checkout actions (spec 0004 AC-11 to AC-16). Tourists have no database access: each
// action proves what it must first (Turnstile and the address limits for a new hold, the checkout
// cookie for anything on an existing one), then calls one `api.checkout_*` function with the
// secret key. Refusals are `{ ok: false, code }` with the numbers the message needs.

export type CheckoutResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; code: string; detail?: DbErrorDetail; fields?: Record<string, string> };

const COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

function refusal(
  error: { code?: string; message?: string; details?: string | null },
  operation: string,
) {
  const known = dbError(error);
  if (known) return { ok: false as const, code: known.code, detail: known.detail };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

/**
 * Reserve Now (AC-11 to AC-13): Turnstile, then the attempts limit, then one hold in the database.
 * On success the browser gets the checkout cookie and the reference to open the checkout page.
 */
export async function startCheckout(
  input: StartCheckoutInput,
): Promise<CheckoutResult<{ reference: string; holdExpiresAt: string }>> {
  const parsed = startCheckoutSchema.safeParse(input);
  if (!parsed.success) {
    const code = parsed.error.issues[0]?.message ?? "invalid_travelers";
    return { ok: false, code };
  }
  const { departureId, adults, children, turnstileToken, locale, analyticsId } = parsed.data;

  const requestHeaders = await headers();
  const address = rawClientAddress(requestHeaders);
  // Nothing touches inventory (or the limits table) before the bot check passes.
  if (!(await verifyTurnstile({ token: turnstileToken, remoteIp: address }))) {
    return { ok: false, code: "bot_check_failed" };
  }

  const hash = clientHash(addressKey(address));
  const supabase = createAdminClient();
  const limit = await consumeRateLimit(supabase, `hold:${hash}`, platform.holdRateLimit);
  if (!limit.ok) {
    return {
      ok: false,
      code: "rate_limited",
      detail: { minutes: retryMinutes(limit.retryAfterSeconds) },
    };
  }

  const { data, error } = await supabase.schema("api").rpc("checkout_create_hold", {
    p_departure_id: departureId,
    p_adults: adults,
    p_children: children,
    p_client_hash: hash,
    p_locale: locale,
    p_hold_minutes: platform.holdTtlMinutes,
    p_cutoff_hours: platform.bookingCutoffHours,
    p_max_travelers: platform.maxTravelersPerBooking,
    p_max_active_holds: platform.holdRateLimit.maxActive,
    p_commission_bps: platform.commissionBps,
    p_free_cancellation_hours: platform.freeCancellationHoursBeforeDeparture,
    p_analytics_id: analyticsId,
  });
  if (error) return refusal(error, "startCheckout");
  const hold = data[0];
  if (!hold) throw new Error("startCheckout: the hold function returned no row.");

  (await cookies()).set(
    checkoutCookieName(hold.booking_reference),
    checkoutToken({ id: hold.booking_id, tokenVersion: 1 }),
    {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE_SECONDS,
    },
  );
  logger.info("checkout.hold_created", {
    reference: hold.booking_reference,
    departureId,
    adults,
    children,
  });
  return { ok: true, data: { reference: hold.booking_reference, holdExpiresAt: hold.expires_at } };
}

async function cookieToken(reference: string): Promise<string | undefined> {
  return (await cookies()).get(checkoutCookieName(reference))?.value;
}

/** AC-15: the lead traveler's contact and every traveler's name, while the hold lasts. */
export async function saveCheckoutDetails(input: CheckoutDetailsInput): Promise<CheckoutResult> {
  const reference = referenceSchema.safeParse(input?.reference);
  if (!reference.success) return { ok: false, code: "not_found" };
  const booking = await loadCheckoutBooking(reference.data, await cookieToken(reference.data));
  if (!booking) return { ok: false, code: "not_found" };

  const parsed = checkoutDetailsSchema.safeParse(input);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error);
    return { ok: false, code: Object.values(fields)[0] ?? "invalid_input", fields };
  }

  const { error } = await createAdminClient()
    .schema("api")
    .rpc("checkout_save_details", {
      p_booking_id: booking.id,
      p_email: parsed.data.email,
      p_phone: parsed.data.phone,
      p_nationality: parsed.data.nationality,
      p_travelers: parsed.data.travelers.map((traveler) => ({
        full_name: traveler.fullName,
        type: traveler.type,
      })),
    });
  if (error) return refusal(error, "saveCheckoutDetails");
  return { ok: true, data: undefined };
}

/**
 * AC-16: Cancel reservation ends the hold at once and its seats return. Idempotent: an unknown,
 * ended, or foreign reservation is simply "done" (the cookie decides whose it is).
 */
export async function cancelReservation(input: { reference: string }): Promise<CheckoutResult> {
  const reference = referenceSchema.safeParse(input?.reference);
  if (!reference.success) return { ok: true, data: undefined };
  const booking = await loadCheckoutBooking(reference.data, await cookieToken(reference.data));
  if (!booking) return { ok: true, data: undefined };

  const { error } = await createAdminClient()
    .schema("api")
    .rpc("checkout_cancel_hold", { p_booking_id: booking.id });
  if (error) throw new Error(`cancelReservation failed (${error.code ?? "unknown"}).`);
  return { ok: true, data: undefined };
}
