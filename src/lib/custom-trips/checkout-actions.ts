"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { endCheckout, setCheckoutCookie } from "@/lib/bookings/checkout-end";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { bookingPagePath, checkoutPagePath } from "@/lib/bookings/links";
import { consumeRateLimit, retryMinutes } from "@/lib/bookings/rate-limit";
import { analyticsIdSchema } from "@/lib/bookings/schemas";
import { type DbErrorDetail, dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTouristSession, touristUserId } from "@/lib/tourists/queries";

// Book this offer (spec 0033 AC-14, AC-15). The tourist proves their session; the database then takes only
// an offer on that account's own open request, in the version the traveler read, at the price stored with
// it: nothing about the trip or its price comes from the form (rule 2).

export type BookOfferState = { ok: false; code: string; detail?: DbErrorDetail } | null;

const bookOfferSchema = z.object({
  offerId: z.uuid(),
  version: z.coerce.number().int().min(1).max(100_000),
  locale: z.enum(routing.locales),
  analyticsId: analyticsIdSchema,
});

export async function bookCustomOffer(
  _previous: BookOfferState,
  formData: FormData,
): Promise<BookOfferState> {
  const session = await getTouristSession();
  const userId = session.status === "tourist" && session.email ? await touristUserId() : null;
  if (!userId) return { ok: false, code: "not_allowed" };

  const parsed = bookOfferSchema.safeParse({
    offerId: formData.get("offerId"),
    version: formData.get("version"),
    locale: formData.get("locale"),
    analyticsId: formData.get("analyticsId") ?? undefined,
  });
  if (!parsed.success) return { ok: false, code: "offer_gone" };
  const { offerId, version, locale, analyticsId } = parsed.data;

  const supabase = createAdminClient();
  const hash = clientHash(addressKey(rawClientAddress(await headers())));
  const limit = await consumeRateLimit(supabase, `hold:${hash}`, platform.holdRateLimit);
  if (!limit.ok) {
    const minutes = retryMinutes(limit.retryAfterSeconds);
    return { ok: false, code: "rate_limited", detail: { minutes } };
  }

  const checkout = () =>
    supabase.schema("api").rpc("custom_offer_checkout", {
      p_user_id: userId,
      p_offer_id: offerId,
      p_version: version,
      p_client_hash: hash,
      p_locale: locale,
      p_hold_minutes: platform.holdTtlMinutes,
      p_cutoff_hours: platform.bookingCutoffHours,
      p_max_active_holds: platform.holdRateLimit.maxActive,
      p_commission_bps: platform.commissionBps,
      p_free_cancellation_hours: platform.freeCancellationHoursBeforeDeparture,
      p_analytics_id: analyticsId,
    });

  let { data, error } = await checkout();
  // A deadlock with another change of the same request: the database undid ours, so ask once more.
  if (error?.code === "40P01") ({ data, error } = await checkout());

  if (error?.message === "other_checkout_open") {
    // AC-15: one checkout at a time. The database named this account's own booking.
    const other = dbError(error)?.detail ?? {};
    const ended = await endCheckout(String(other.booking_id));
    if (ended === "paid") redirect(bookingPagePath(String(other.reference), locale));
    if (ended === "unavailable") return { ok: false, code: "payment_unavailable" };
    ({ data, error } = await checkout());
  }

  if (error) {
    const known = dbError(error);
    if (!known) {
      logger.error("custom_offer.checkout_failed", { offerId, code: error.code ?? "unknown" });
      return { ok: false, code: "unavailable" };
    }
    // The page reads the offers again: the new version, or that this one is gone.
    revalidatePath("/[locale]/custom-trips", "page");
    return { ok: false, ...known };
  }

  const booking = data?.[0];
  if (!booking) throw new Error("bookCustomOffer: the checkout function returned no row.");
  await setCheckoutCookie({ id: booking.booking_id, reference: booking.booking_reference });
  logger.info("custom_offer.checkout_started", { reference: booking.booking_reference, offerId });
  redirect(checkoutPagePath(booking.booking_reference, locale));
}
