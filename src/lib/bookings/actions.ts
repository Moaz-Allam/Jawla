"use server";

import { createTranslator } from "next-intl";
import { headers } from "next/headers";
import { platform } from "@/config/platform";
import { type DbErrorDetail, dbError } from "@/lib/db/errors";
import { CAIRO_TIME_ZONE } from "@/lib/departures/time";
import { logger } from "@/lib/observability/logger";
import {
  type CheckoutLineItem,
  type CheckoutSession,
  getPaymentProvider,
  savedCardsEnabled,
} from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { type CheckoutAccount, loadCheckoutAccount, saveMyDetails } from "@/lib/tourists/details";
import { touristUserId } from "@/lib/tourists/queries";
import { checkoutCustomer, notePaymentSavesCard } from "@/lib/tourists/saved-cards";
import { childrenAllowed } from "@/lib/trips/audience";
import { localeTag } from "@/lib/trips/format";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { applyCheckoutAccount } from "./account-details";
import { addressKey, clientHash, rawClientAddress } from "./client-address";
import { checkoutCookie, endCheckout, setCheckoutCookie } from "./checkout-end";
import { bookingPagePath, checkoutCancelUrl, checkoutPagePath, checkoutReturnUrl } from "./links";
import { settleOpenPayment } from "./payment-flow";
import { type CheckoutBooking, loadCheckoutBooking } from "./queries";
import { consumeRateLimit, retryMinutes } from "./rate-limit";
import {
  type CheckoutDetails,
  type CheckoutDetailsInput,
  checkoutDetailsSchema,
  fieldErrors,
  referenceSchema,
  type StartCheckoutInput,
  startCheckoutSchema,
} from "./schemas";
import { paymentCancelToken } from "./tokens";
import { verifyTurnstile } from "./turnstile";

// Tourist checkout actions (spec 0004 AC-11 to AC-16, AC-21). Tourists have no database access: each
// action proves what it must first (Turnstile and the address limits for a new hold, the checkout
// cookie for anything on an existing one), then calls one `api.checkout_*` function with the
// secret key. Refusals are `{ ok: false, code }` with the numbers the message needs.

export type CheckoutResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; code: string; detail?: DbErrorDetail; fields?: Record<string, string> };

function refusal(
  error: { code?: string; message?: string; details?: string | null },
  operation: string,
) {
  const known = dbError(error);
  if (known) return { ok: false as const, code: known.code, detail: known.detail };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function isPriceRace(error: { code?: string; message?: string }): boolean {
  return error.code === "40P01" || (error.code === "P0001" && error.message === "invalid_snapshot");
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

  // Owner 2026-12-21: a trip whose minimum age leaves no child age takes no children (the trip page
  // hides the children row; this refuses a form sent around it). The hold checks everything else.
  if (children > 0) {
    const { data: rule, error: ruleError } = await supabase
      .from("departures")
      .select("trip:trips!inner(min_age, child_max_age, child_price_per_person_piasters)")
      .eq("id", departureId)
      .maybeSingle();
    if (ruleError)
      throw new Error(`startCheckout: reading the age rule failed (${ruleError.code}).`);
    const trip = rule?.trip as
      | {
          min_age: number | null;
          child_max_age: number | null;
          child_price_per_person_piasters: number | null;
        }
      | undefined;
    if (
      trip &&
      !childrenAllowed(
        trip.min_age,
        trip.child_price_per_person_piasters === null ? null : trip.child_max_age,
      )
    ) {
      return { ok: false, code: "children_not_allowed" };
    }
  }

  const createHold = () =>
    supabase.schema("api").rpc("checkout_create_hold", {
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
  let { data, error } = await createHold();
  // Spec 0024 (security review 2026-12-21): a trip or date price edit that commits while the hold is
  // being made fails it closed (the snapshot check or a deadlock between the two). Try once more,
  // at the new price; the checkout page shows the booking's own snapshot before payment.
  if (error && isPriceRace(error)) ({ data, error } = await createHold());
  if (error) return refusal(error, "startCheckout");
  const hold = data?.[0];
  if (!hold) throw new Error("startCheckout: the hold function returned no row.");

  await setCheckoutCookie({ id: hold.booking_id, reference: hold.booking_reference });
  logger.info("checkout.hold_created", {
    reference: hold.booking_reference,
    departureId,
    adults,
    children,
  });
  return { ok: true, data: { reference: hold.booking_reference, holdExpiresAt: hold.expires_at } };
}

/**
 * AC-16: Cancel reservation ends the hold at once and its seats return. With a payment open it first
 * expires the XPay session, asks XPay for it, and applies the answer: when XPay says it was already
 * paid, the cancel stops and the tourist goes to the booking page (`redirectTo`). Idempotent: an
 * unknown, ended, or foreign reservation is simply "done" (the cookie decides whose it is).
 */
export async function cancelReservation(input: {
  reference: string;
}): Promise<CheckoutResult<{ redirectTo: string | null }>> {
  const done = { ok: true as const, data: { redirectTo: null } };
  const reference = referenceSchema.safeParse(input?.reference);
  if (!reference.success) return done;
  const booking = await loadCheckoutBooking(reference.data, await checkoutCookie(reference.data));
  if (!booking) return done;

  const ended = await endCheckout(booking.id);
  if (ended === "paid") {
    return { ok: true, data: { redirectTo: bookingPagePath(booking.reference, booking.locale) } };
  }
  return ended === "unavailable" ? { ok: false, code: "payment_unavailable" } : done;
}

/**
 * An `invalid_state` refusal because another request opened a payment for this booking a moment
 * ago (two tabs, double submit): the tourist goes to that payment instead of an error.
 */
async function paymentOpenedMeanwhile(
  error: { code?: string; message?: string },
  reference: string,
  token: string | undefined,
): Promise<boolean> {
  if (error.code !== "P0001" || error.message !== "invalid_state") return false;
  const now = await loadCheckoutBooking(reference, token);
  return Boolean(now && now.status === "PAYMENT_PENDING" && hasOpenPayment(now));
}

/**
 * Spec 0019 AC-10: the signed in tourist, if any. Reading it never blocks a payment: when it fails,
 * the checkout goes on as a guest's, with what the form sent.
 */
async function signedInAccount(): Promise<CheckoutAccount | null> {
  try {
    return await loadCheckoutAccount();
  } catch (error) {
    logger.warn("checkout.account_unavailable", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

/** AC-10: keeps the name, phone, and nationality for the next booking; a failure never stops Pay. */
async function rememberDetails(details: CheckoutDetails) {
  const lead = details.travelers[0];
  if (!lead) return;
  try {
    const result = await saveMyDetails({
      fullName: lead.fullName,
      phone: details.phone,
      nationality: details.nationality,
    });
    if (!result.ok) logger.warn("checkout.details_not_saved", { code: result.code });
  } catch (error) {
    logger.warn("checkout.details_not_saved", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

function hasOpenPayment(booking: CheckoutBooking): boolean {
  return booking.payments.some((p) => p.status === "CREATED" || p.status === "PENDING");
}

/**
 * XPay line items from the booking snapshot, no personal data (AC-21): one per traveler type, or one for
 * a group with one price (spec 0033 AC-14).
 */
function lineItems(booking: CheckoutBooking): CheckoutLineItem[] {
  const t = createTranslator({
    locale: booking.locale,
    messages: booking.locale === "ar" ? ar : en,
    namespace: "checkout.payment",
  });
  const date = new Intl.DateTimeFormat(localeTag(booking.locale), {
    timeZone: CAIRO_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(booking.departsAt));
  // Spec 0032: with a promo code, one line for the discounted total, so the lines still add up to
  // exactly what is charged and no line is negative.
  if (booking.promo) {
    return [
      {
        name: t("linePromo", {
          trip: booking.trip.title,
          date,
          count: booking.adults + booking.children,
          code: booking.promo.code,
        }),
        unitAmountPiasters: booking.totalPiasters,
        quantity: 1,
      },
    ];
  }
  // Spec 0034: the add-ons, for every traveler, as one line beside the seats, so the lines add up to the
  // database's total (the seats plus the add-ons).
  const people = booking.adults + booking.children;
  const addOnsLine: CheckoutLineItem[] =
    booking.addOnsPiasters > 0
      ? [
          {
            name: t("lineAddOns", { trip: booking.trip.title, date, count: people }),
            unitAmountPiasters: booking.addOnsPiasters,
            quantity: 1,
          },
        ]
      : [];
  if (booking.groupPricePiasters !== null) {
    return [
      {
        name: t("lineGroup", { trip: booking.trip.title, date, count: people }),
        unitAmountPiasters: booking.groupPricePiasters,
        quantity: 1,
      },
      ...addOnsLine,
    ];
  }
  // The database keeps a price per person on every booking without a group price.
  if (booking.adultPricePiasters === null || booking.childPricePiasters === null) {
    throw new Error("lineItems: the booking has no price.");
  }
  const items: CheckoutLineItem[] = [
    {
      name: t("lineAdult", { trip: booking.trip.title, date }),
      unitAmountPiasters: booking.adultPricePiasters,
      quantity: booking.adults,
    },
  ];
  if (booking.children > 0) {
    items.push({
      name: t("lineChild", { trip: booking.trip.title, date }),
      unitAmountPiasters: booking.childPricePiasters,
      quantity: booking.children,
    });
  }
  return [...items, ...addOnsLine];
}

/**
 * AC-21: Pay EGP X. Settles a previous open payment first (expire, look up, apply), then saves the
 * details and starts one payment in the database (the one hold extension, the minimum window, the
 * attempts limit), creates the XPay session for exactly the booking total, stores it, and returns
 * where to send the browser. A provider failure fails the payment (`provider_error`, never counted
 * as an attempt) and the tourist was not charged.
 */
export async function payBooking(
  input: CheckoutDetailsInput,
): Promise<CheckoutResult<{ redirectTo: string; external: boolean }>> {
  const reference = referenceSchema.safeParse(input?.reference);
  if (!reference.success) return { ok: false, code: "not_found" };
  const token = await checkoutCookie(reference.data);
  let booking = await loadCheckoutBooking(reference.data, token);
  if (!booking) return { ok: false, code: "not_found" };

  const parsed = checkoutDetailsSchema.safeParse(input);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error);
    return { ok: false, code: Object.values(fields)[0] ?? "invalid_input", fields };
  }
  // Spec 0019 AC-10: a signed in tourist books with the account email, and with the saved name and
  // nationality once there are any, whatever the form sent. A guest's checkout is unchanged.
  const account = await signedInAccount();
  const details = account ? applyCheckoutAccount(parsed.data, account) : parsed.data;
  // A second Pay in another tab while the first opened a payment: show the open payment.
  const toCheckoutPage = (b: CheckoutBooking) => ({
    ok: true as const,
    data: { redirectTo: checkoutPagePath(b.reference, b.locale), external: false },
  });
  const toBookingPage = (b: CheckoutBooking) => ({
    ok: true as const,
    data: { redirectTo: bookingPagePath(b.reference, b.locale), external: false },
  });

  // Fail closed before touching anything when the provider is not configured (AC-35).
  const provider = getPaymentProvider();

  if (hasOpenPayment(booking)) {
    const settled = await settleOpenPayment(booking.id, "replaced");
    if (settled === "paid") return toBookingPage(booking);
    if (settled === "unavailable") return { ok: false, code: "payment_unavailable" };
    booking = await loadCheckoutBooking(reference.data, token);
    if (!booking) return { ok: false, code: "not_found" };
  }
  if (booking.status === "CONFIRMED" || booking.status.endsWith("_CANCELLED")) {
    return toBookingPage(booking);
  }

  const supabase = createAdminClient();
  const saved = await supabase.schema("api").rpc("checkout_save_details", {
    p_booking_id: booking.id,
    p_email: details.email,
    p_phone: details.phone,
    p_nationality: details.nationality,
    // Spec 0034: each traveler's own nationality prices their add-ons; the lead's is the booking's.
    p_travelers: details.travelers.map((traveler, index) => ({
      full_name: traveler.fullName,
      type: traveler.type,
      ...(index > 0 && traveler.nationality ? { nationality: traveler.nationality } : {}),
    })),
  });
  if (saved.error) {
    if (await paymentOpenedMeanwhile(saved.error, reference.data, token)) {
      return toCheckoutPage(booking);
    }
    return refusal(saved.error, "payBooking (details)");
  }
  // Spec 0034: the add-ons and the way of joining, priced by the database for each traveler's
  // nationality just saved. It keeps the promo discount in step with the new subtotal. A trip that
  // sells none and has one way to join pays exactly as before.
  const asks =
    booking.trip.addOns.length > 0 ||
    booking.trip.join === "both" ||
    // Spec 0035: a trip that leaves from several cities.
    booking.trip.cities.length > 0 ||
    booking.addOns.length > 0 ||
    booking.joinsBy !== null ||
    booking.departureCity !== null;
  const chosen = !asks
    ? { error: null }
    : await supabase.schema("api").rpc("checkout_set_add_ons", {
        p_booking_id: booking.id,
        p_keys: parsed.data.addOns ?? [],
        ...(parsed.data.joinsBy ? { p_joins_by: parsed.data.joinsBy } : {}),
        ...(parsed.data.joinsBy === "hotel" && parsed.data.hotelName
          ? { p_hotel_name: parsed.data.hotelName }
          : {}),
        ...(parsed.data.departureCity ? { p_city: parsed.data.departureCity } : {}),
      });
  if (chosen.error) {
    if (await paymentOpenedMeanwhile(chosen.error, reference.data, token)) {
      return toCheckoutPage(booking);
    }
    const code = dbError(chosen.error)?.code;
    if (code === "invalid_hotel_name") {
      return { ok: false, code, fields: { hotelName: code } };
    }
    if (code === "city_choice_required") {
      return { ok: false, code, fields: { departureCity: code } };
    }
    if (code === "nationality_required") {
      const missing = details.travelers.findIndex(
        (traveler, index) => index > 0 && !traveler.nationality,
      );
      if (missing > 0)
        return { ok: false, code, fields: { [`travelers.${missing}.nationality`]: code } };
    }
    return refusal(chosen.error, "payBooking (add-ons)");
  }
  if (account) await rememberDetails(details);

  // At most a few payment starts per address (card testing across bookings, G1 review 2026-10-11).
  const payLimit = await consumeRateLimit(
    supabase,
    `pay:${clientHash(addressKey(rawClientAddress(await headers())))}`,
    platform.paymentRateLimit,
  );
  if (!payLimit.ok) {
    return {
      ok: false,
      code: "rate_limited",
      detail: { minutes: retryMinutes(payLimit.retryAfterSeconds) },
    };
  }

  const started = await supabase.schema("api").rpc("checkout_start_payment", {
    p_booking_id: booking.id,
    p_provider: provider.name,
    p_max_attempts: platform.maxPaymentAttempts,
    p_hold_minutes: platform.holdTtlMinutes,
    p_min_window_minutes: platform.minPayWindowMinutes,
  });
  if (started.error) {
    if (await paymentOpenedMeanwhile(started.error, reference.data, token)) {
      return toCheckoutPage(booking);
    }
    return refusal(started.error, "payBooking (start)");
  }
  const payment = started.data[0];
  if (!payment) throw new Error("payBooking: the start function returned no row.");
  // Spec 0032: the booking as Pay fixed it (a code applied or removed in another tab a moment ago
  // changed its total), so the XPay lines add up to exactly the payment.
  const paying = (await loadCheckoutBooking(reference.data, token)) ?? booking;

  // Spec 0029: a signed in tourist's saved cards. Off, or a guest: nothing below differs at all.
  const userId = account && savedCardsEnabled() ? await touristUserId().catch(() => null) : null;
  const customer = await checkoutCustomer(userId, details.saveCard === true);

  let session: CheckoutSession;
  try {
    session = await provider.createCheckout({
      bookingReference: booking.reference,
      bookingId: booking.id,
      paymentId: payment.payment_id,
      lineItems: lineItems(paying),
      amount: { amountPiasters: payment.amount_piasters, currency: "EGP" },
      // As the database saved it: a custom trip is always booked with its account's email (spec 0033).
      customerEmail: paying.lead.email ?? details.email,
      locale: booking.locale,
      returnUrl: checkoutReturnUrl(booking.reference, booking.locale),
      cancelUrl: checkoutCancelUrl(
        booking.reference,
        booking.locale,
        paymentCancelToken(payment.payment_id),
      ),
      idempotencyKey: payment.payment_id,
      ...(customer ? { customer } : {}),
    });
    if (userId && customer?.saveCard && session.customerAttached) {
      await notePaymentSavesCard(payment.payment_id, userId);
    }
  } catch (error) {
    const failed = await supabase.schema("api").rpc("checkout_payment_failed", {
      p_payment_id: payment.payment_id,
      p_reason: "provider_error",
    });
    if (failed.error) {
      // The payment stays CREATED; the next Pay or Cancel fails it after 60 seconds (AC-21).
      logger.error("checkout.payment_failed_not_recorded", {
        reference: booking.reference,
        code: failed.error.code ?? "unknown",
      });
    }
    logger.warn("checkout.payment_unavailable", {
      reference: booking.reference,
      error: error instanceof Error ? error.message : "unknown",
    });
    return { ok: false, code: "payment_unavailable" };
  }

  const stored = await supabase.schema("api").rpc("checkout_payment_session", {
    p_payment_id: payment.payment_id,
    p_session_id: session.sessionId,
    p_checkout_url: session.url,
  });
  if (stored.error)
    throw new Error(`payBooking (session) failed (${stored.error.code ?? "unknown"}).`);

  if (stored.data === "PENDING") {
    logger.info("checkout.payment_started", {
      reference: booking.reference,
      paymentId: payment.payment_id,
    });
    return { ok: true, data: { redirectTo: session.url, external: true } };
  }
  if (stored.data === "FAILED") {
    // Cleaned up meanwhile: make sure the session can no longer be paid.
    await provider.expireCheckout(session.sessionId).catch(() => undefined);
    return { ok: false, code: "payment_unavailable" };
  }
  // An early webhook already applied it.
  return toBookingPage(booking);
}
