import "server-only";
import { createTranslator } from "next-intl";
import {
  cancellationEmail,
  cancellationRequestEmail,
  confirmationEmail,
  customTripBookedEmail,
  type OpsAlertEmailData,
  opsAlertEmail,
  opsBookingEmail,
  opsRecheckEmail,
  opsRecipient,
  refundEmail,
  sendEmail,
} from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { platform } from "@/config/platform";
import { appOrigin, localePath } from "@/lib/site";
import { meetingFor } from "@/lib/trips/standard/page";
import { cityName } from "@/lib/trips/standard/words";
import { createAdminClient } from "@/lib/supabase/admin";
import { bookingLinkHours, bookingSignInUrl } from "@/lib/tourists/booking-link";
import type { ItineraryStep } from "@/lib/trips/schemas";
import { storedPage } from "@/lib/trips/standard/page";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { boughtAddOns } from "./add-ons";
import { adminBookingUrl, adminDepartureUrl, bookingLinkUrl, myBookingsUrl } from "./links";
import { fees } from "./queries";
import { whatsAppSupportUrl } from "./support";

// Booking emails (spec 0004 AC-24, AC-29, AC-34). Each email is sent under `<booking id>:<kind>` as
// Resend's idempotency key and marked sent only after Resend accepts it, so a crash resends at most
// a duplicate Resend drops. A failed send never undoes the booking: it raises an alert and is retried
// on the next webhook delivery, return page check, or recheck. Ops emails carry no tourist name,
// email, phone, or nationality (rule 3).

export type EmailsDue = {
  confirmation: boolean;
  ops: boolean;
  refund: boolean;
  /** Spec 0009 AC-13: a cancel by an admin for the tourist, the agency, or Leal. */
  cancellation?: boolean;
  /** Spec 0033 AC-22: a custom trip was booked and paid, to its agency. */
  agency?: boolean;
};

const COLUMNS = `id, reference, status, locale, adults, children, total_piasters, promo_code,
  discount_piasters, departs_at, add_ons, joins_by, hotel_name, departure_city,
  mandatory_fees, free_cancellation_hours, token_version, trip_id, departure_id, lead_email,
  cancelled_by, cancellation_reason, confirmation_email_sent_at, ops_email_sent_at,
  refund_email_sent_at, cancellation_email_sent_at, agency_email_sent_at, agency_id,
  trip:trips(title, title_ar, custom_request_id, status, pickup_area, pickup_instructions, itinerary, page, extra_costs),
  agency:agencies(name, disabled_at),
  refunds(amount_piasters, currency, created_at, reason)`;

const ADMIN_CANCELS = new Set(["CUSTOMER_CANCELLED", "AGENCY_CANCELLED", "ADMIN_CANCELLED"]);

/** What the server sees as due, from the row itself (a flag passed in may be stale). */
function due(row: {
  status: string;
  cancelled_by: string | null;
  lead_email: string | null;
  confirmation_email_sent_at: string | null;
  ops_email_sent_at: string | null;
  refund_email_sent_at: string | null;
  cancellation_email_sent_at: string | null;
  agency_email_sent_at: string | null;
  trip: { status: string } | null;
}): EmailsDue {
  const confirmed = row.status === "CONFIRMED";
  const refunded = row.status === "ADMIN_CANCELLED" && row.cancelled_by === "system";
  // The refund notice stays for system cancels only, so no tourist gets two emails (AC-13).
  const cancelled =
    ADMIN_CANCELS.has(row.status) && row.cancelled_by !== null && row.cancelled_by !== "system";
  return {
    confirmation: confirmed && !row.confirmation_email_sent_at && Boolean(row.lead_email),
    ops: (confirmed || refunded) && !row.ops_email_sent_at,
    refund: refunded && !row.refund_email_sent_at && Boolean(row.lead_email),
    cancellation: cancelled && !row.cancellation_email_sent_at && Boolean(row.lead_email),
    agency: confirmed && row.trip?.status === "private" && !row.agency_email_sent_at,
  };
}

/** AC-13: the refund line of a cancellation, from the booking's refunds. */
function cancellationRefund(
  refunds: { amount_piasters: number; currency: string; reason: string | null }[],
  freeCancellationHours: number,
): Parameters<typeof cancellationEmail>[0]["refund"] {
  const ours = refunds.find((refund) => refund.reason === "booking_cancelled");
  if (ours) {
    return {
      kind: "full",
      amount: { amountPiasters: ours.amount_piasters, currency: ours.currency },
      days: platform.refundDaysEstimate,
    };
  }
  return refunds.some((refund) => refund.reason !== "duplicate_payment")
    ? { kind: "already" }
    : { kind: "none", hours: freeCancellationHours };
}

function supportUrl(reference: string, locale: "en" | "ar"): string | null {
  const t = createTranslator({
    locale,
    messages: locale === "ar" ? ar : en,
    namespace: "checkout.support",
  });
  return whatsAppSupportUrl(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP, t("message", { reference }));
}

/** The agency's private contact email, else its login's (spec 0033 value sourcing); null: neither. */
async function agencyAddress(agencyId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("custom_agency_email", { p_agency_id: agencyId });
  if (error) throw new Error(`custom_agency_email failed (${error.code ?? "unknown"}).`);
  return data;
}

async function deliver(
  bookingId: string,
  kind: "confirmation" | "ops" | "refund" | "cancellation" | "agency",
  reference: string,
  to: string,
  email: Parameters<typeof sendEmail>[0]["email"],
): Promise<boolean> {
  try {
    const result = await sendEmail({ to, email, idempotencyKey: `${bookingId}:${kind}`, kind });
    if (result.status !== "sent") return false;
    const { error } = await createAdminClient()
      .schema("api")
      .rpc("checkout_mark_email_sent", { p_booking_id: bookingId, p_kind: kind });
    if (error) throw new Error(`checkout_mark_email_sent failed (${error.code ?? "unknown"}).`);
    return true;
  } catch (error) {
    raiseAlert("Booking email failed", {
      reference,
      kind,
      error: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

/**
 * Sends the booking's emails that are still due (confirmation, refund notice, the agency of a
 * custom trip, ops). `hint` lets a
 * caller that already knows nothing is due skip the read. Returns how many were sent; never throws.
 */
export async function sendBookingEmails(
  bookingId: string,
  hint: EmailsDue = {
    confirmation: true,
    ops: true,
    refund: true,
    cancellation: true,
    agency: true,
  },
): Promise<number> {
  if (!Object.values(hint).some(Boolean)) return 0;
  try {
    const { data: row, error } = await createAdminClient()
      .from("bookings")
      .select(COLUMNS)
      .eq("id", bookingId)
      .maybeSingle();
    if (error) throw new Error(`sendBookingEmails read failed (${error.code ?? "unknown"}).`);
    if (!row || !row.trip || !row.agency) return 0;

    const now = due(row);
    if (!Object.values(now).some(Boolean)) return 0;

    const locale = row.locale === "ar" ? "ar" : "en";
    const bookingUrl = bookingLinkUrl({
      id: row.id,
      tokenVersion: row.token_version,
      reference: row.reference,
      locale,
    });
    const support = supportUrl(row.reference, locale);
    // Spec 0033: a custom trip is on sale to nobody, so it is never "hidden", and it has no trip page.
    const custom = row.trip.status === "private";
    const adminUrl = custom
      ? adminBookingUrl(row.reference)
      : adminDepartureUrl(row.trip_id, row.departure_id);
    const refund = [...(row.refunds ?? [])].sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
    )[0];
    const refundAmount = refund
      ? { amountPiasters: refund.amount_piasters, currency: refund.currency }
      : { amountPiasters: row.total_piasters, currency: "EGP" };
    let sent = 0;

    // Spec 0031: a standard trip's text, in the booking's language.
    const page = storedPage(row.trip.page)?.[locale] ?? null;
    // Spec 0035: on a trip that leaves from several cities, the one these travelers start from.
    const startsFrom = row.departure_city ? await cityName(row.departure_city, locale) : null;
    if (now.confirmation && row.lead_email) {
      const email = confirmationEmail({
        locale,
        reference: row.reference,
        tripTitle: row.trip.title,
        agencyName: row.agency.name,
        departsAt: row.departs_at,
        adults: row.adults,
        children: row.children,
        totalPiasters: row.total_piasters,
        promo: row.promo_code
          ? { code: row.promo_code, discountPiasters: row.discount_piasters }
          : null,
        // Spec 0034: the add-ons bought and a hotel pickup, as the booking chose them.
        addOns: boughtAddOns(row.add_ons).map((addOn) =>
          locale === "ar" ? addOn.labelAr : addOn.label,
        ),
        hotelPickup: row.joins_by === "hotel" ? row.hotel_name : null,
        startsFrom,
        // Spec 0035: the meeting point of the city these travelers start from.
        pickupArea: meetingFor(page, row.departure_city ?? null) ?? row.trip.pickup_area,
        pickupInstructions: row.trip.pickup_instructions,
        itinerary: page
          ? page.plan.map((step) => ({
              title: step.title,
              details: step.text,
              ...(step.time ? { time: step.time } : {}),
              ...(step.day === null ? {} : { day: step.day }),
            }))
          : Array.isArray(row.trip.itinerary)
            ? (row.trip.itinerary as unknown as ItineraryStep[])
            : [],
        bring: page?.bring ?? [],
        mandatoryFees: fees(row.mandatory_fees, row.trip.extra_costs),
        freeCancellationHours: row.free_cancellation_hours,
        bookingUrl,
        supportUrl: support,
        myBookingsUrl: myBookingsUrl(locale),
        // Spec 0020 AC-1: good once, for a set time from now (a resend carries a fresh link).
        signIn: {
          url: bookingSignInUrl({
            bookingId: row.id,
            leadEmail: row.lead_email,
            reference: row.reference,
            locale,
          }),
          hours: bookingLinkHours(),
        },
      });
      if (await deliver(row.id, "confirmation", row.reference, row.lead_email, email)) sent++;
    }

    if (now.refund && row.lead_email) {
      const email = refundEmail({
        locale,
        reference: row.reference,
        tripTitle: row.trip.title,
        departsAt: row.departs_at,
        refund: refundAmount,
        bookingUrl,
        supportUrl: support,
      });
      if (await deliver(row.id, "refund", row.reference, row.lead_email, email)) sent++;
    }

    if (now.cancellation && row.lead_email && row.cancelled_by) {
      const email = cancellationEmail({
        locale,
        reference: row.reference,
        tripTitle: row.trip.title,
        departsAt: row.departs_at,
        by:
          row.cancelled_by === "customer"
            ? "customer"
            : row.cancelled_by === "agency"
              ? "agency"
              : "admin",
        refund: cancellationRefund(row.refunds ?? [], row.free_cancellation_hours),
        bookingUrl,
        supportUrl: support,
      });
      if (await deliver(row.id, "cancellation", row.reference, row.lead_email, email)) sent++;
    }

    const agencyEmail = now.agency ? await agencyAddress(row.agency_id) : null;
    if (agencyEmail) {
      const path = row.trip.custom_request_id
        ? `/portal/custom-trips/${row.trip.custom_request_id}`
        : "/portal/bookings";
      const email = customTripBookedEmail({
        reference: row.reference,
        tripTitle: { en: row.trip.title, ar: row.trip.title_ar ?? row.trip.title },
        departsAt: row.departs_at,
        adults: row.adults,
        children: row.children,
        // Spec 0032: Leal pays a promo code's discount, so the agency's price is the whole one.
        totalPiasters: row.total_piasters + row.discount_piasters,
        url: {
          en: `${appOrigin()}${localePath("en", path)}`,
          ar: `${appOrigin()}${localePath("ar", path)}`,
        },
      });
      if (await deliver(row.id, "agency", row.reference, agencyEmail, email)) sent++;
    }

    const ops = now.ops ? opsRecipient() : null;
    if (now.ops && ops) {
      const email =
        row.status === "CONFIRMED"
          ? opsBookingEmail({
              reference: row.reference,
              tripTitle: row.trip.title,
              departsAt: row.departs_at,
              adults: row.adults,
              children: row.children,
              totalPiasters: row.total_piasters,
              promo: row.promo_code
                ? { code: row.promo_code, discountPiasters: row.discount_piasters }
                : null,
              // AC-34: hidden now (unpublished, or its agency disabled) while a hold was paid.
              tripHidden:
                (row.trip.status !== "published" && !custom) || row.agency.disabled_at !== null,
              adminUrl,
            })
          : opsAlertEmail({
              reason: "refund_started",
              reference: row.reference,
              detail: row.cancellation_reason,
              amount: refundAmount,
              adminUrl,
            });
      if (await deliver(row.id, "ops", row.reference, ops, email)) sent++;
    }
    return sent;
  } catch (error) {
    raiseAlert("Booking emails could not be prepared", {
      bookingId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return 0;
  }
}

/**
 * An ops alert that no booking column tracks (a refund that failed or is stuck, a duplicate payment,
 * a paid session without an amount). The key makes Resend drop repeats within its 24 hours.
 */
export async function sendOpsAlert(data: OpsAlertEmailData, key: string): Promise<void> {
  const to = opsRecipient();
  if (!to) return;
  try {
    await sendEmail({ to, email: opsAlertEmail(data), idempotencyKey: key, kind: "alert" });
  } catch (error) {
    logger.error("ops_alert_email_failed", {
      reference: data.reference,
      reason: data.reason,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/** AC-30: one summary to the team when the recheck changed anything. */
export async function sendRecheckSummary(changes: Record<string, number>, runKey: string) {
  const to = opsRecipient();
  if (!to) return;
  try {
    await sendEmail({
      to,
      email: opsRecheckEmail({ changes }),
      idempotencyKey: `recheck:${runKey}`,
      kind: "recheck",
    });
  } catch (error) {
    logger.error("recheck_summary_email_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * AC-26 with AC-29 (review 2026-10-11): a second payment for a confirmed booking is refunded, and the
 * tourist is told so (the booking stays confirmed). No booking column tracks it: the refund id keys
 * the email, so a repeat never sends it twice. Never throws.
 */
export async function sendDuplicateRefundNotice(
  bookingId: string,
  refundId: string,
): Promise<void> {
  try {
    const supabase = createAdminClient();
    const [{ data: booking }, { data: refund }] = await Promise.all([
      supabase
        .from("bookings")
        .select("id, reference, locale, departs_at, token_version, lead_email, trip:trips(title)")
        .eq("id", bookingId)
        .maybeSingle(),
      supabase.from("refunds").select("amount_piasters, currency").eq("id", refundId).maybeSingle(),
    ]);
    if (!booking?.lead_email || !booking.trip || !refund) return;
    const locale = booking.locale === "ar" ? "ar" : "en";
    const email = refundEmail({
      kind: "duplicate",
      locale,
      reference: booking.reference,
      tripTitle: booking.trip.title,
      departsAt: booking.departs_at,
      refund: { amountPiasters: refund.amount_piasters, currency: refund.currency },
      bookingUrl: bookingLinkUrl({
        id: booking.id,
        tokenVersion: booking.token_version,
        reference: booking.reference,
        locale,
      }),
      supportUrl: supportUrl(booking.reference, locale),
    });
    await sendEmail({
      to: booking.lead_email,
      email,
      idempotencyKey: `${refundId}:duplicate_refund`,
      kind: "refund",
    });
  } catch (error) {
    raiseAlert("Duplicate payment refund notice failed", {
      refundId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * Spec 0019 (owner 2026-12-10): tells the booking's own address that a cancellation request came in
 * with the booking link, which anyone it was forwarded to can use. The request id keys the email, so
 * a repeat never sends it twice. Carries no reason text. Never throws: a failure is logged and never
 * undoes the request.
 */
export async function sendCancellationRequestNotice(
  bookingId: string,
  requestId: string,
): Promise<void> {
  try {
    const { data: booking, error } = await createAdminClient()
      .from("bookings")
      .select("id, reference, locale, departs_at, token_version, lead_email, trip:trips(title)")
      .eq("id", bookingId)
      .maybeSingle();
    if (error) throw new Error(`booking read failed (${error.code ?? "unknown"}).`);
    if (!booking?.lead_email || !booking.trip) return;
    const locale = booking.locale === "ar" ? "ar" : "en";
    const email = cancellationRequestEmail({
      locale,
      reference: booking.reference,
      tripTitle: booking.trip.title,
      departsAt: booking.departs_at,
      bookingUrl: bookingLinkUrl({
        id: booking.id,
        tokenVersion: booking.token_version,
        reference: booking.reference,
        locale,
      }),
      supportUrl: supportUrl(booking.reference, locale),
    });
    await sendEmail({
      to: booking.lead_email,
      email,
      idempotencyKey: `${requestId}:cancellation_request_notice`,
      kind: "cancellation_request",
    });
  } catch (error) {
    logger.error("booking.cancellation_request_notice_failed", {
      bookingId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
