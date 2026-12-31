import "server-only";
import { platform } from "@/config/platform";
import { logger } from "@/lib/observability/logger";
import type { PaymentStatus } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ItineraryStep } from "@/lib/trips/schemas";
import { type StoredPage, storedPage } from "@/lib/trips/standard/page";
import { addressKey, clientHash } from "./client-address";
import { fees, type MandatoryFee } from "./queries";
import { consumeRateLimit, rateLimitRetryAfter } from "./rate-limit";
import { REFERENCE_PATTERN } from "./schemas";
import { type BookingStatus, BOOKING_STATUSES } from "./status";
import { checkoutToken, linkToken, tokenMatches } from "./tokens";
import { boughtAddOns } from "./add-ons";

// The booking page loader (spec 0004 AC-28). Opens with the link token (`?token=`, view only) or the
// checkout cookie. It never selects the tourist's name, email, phone, or nationality, so sharing the
// link is safe whatever the page renders. Trip content (pickup, itinerary) is read live; prices,
// time, fees, and cancellation hours are the booking's snapshot (rule 2).

export type BookingPageData = {
  id: string;
  reference: string;
  status: BookingStatus;
  tokenVersion: number;
  locale: "en" | "ar";
  holdExpiresAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  /** Spec 0032: the promo code on the booking and the EGP it took off. */
  promo: { code: string; discountPiasters: number } | null;
  /** Spec 0034: the add-ons bought (words in both languages), and whether it is a hotel pickup. The
   * hotel's name is not read: the view link may be shared, and where someone sleeps is personal. */
  addOns: { label: string; labelAr: string }[];
  hotelPickup: boolean;
  /** Spec 0035: the city the travelers start from, as a code of `lists.cities`, when the trip has several. */
  departureCity: string | null;
  departsAt: string;
  mandatoryFees: MandatoryFee[];
  freeCancellationHours: number;
  cancelledBy: string | null;
  trip: {
    title: string;
    slug: string;
    /** Spec 0033: a custom trip, which has no public page to go back to. */
    custom: boolean;
    pickupArea: string | null;
    pickupInstructions: string | null;
    itinerary: ItineraryStep[];
    /** Spec 0031: the standard page's text, in both languages; null for an older trip. */
    page: StoredPage | null;
  };
  agencyName: string;
  latestPayment: { status: PaymentStatus; createdAt: string } | null;
  refund: { amountPiasters: number; currency: string } | null;
  /**
   * Spec 0009 AC-13: for a cancel made by an admin for the tourist, the agency, or Leal, which refund
   * line applies (the same as the cancellation email); null otherwise.
   */
  cancelRefund: "full" | "none" | "already" | null;
  /**
   * Spec 0019 AC-13: the newest cancellation request (its state, time, and an admin's decline note;
   * never the tourist's reason, since the link can be shared) and how many were sent.
   */
  cancellationRequest: {
    status: CancellationRequestStatus;
    createdAt: string;
    declineNote: string | null;
  } | null;
  cancellationRequestCount: number;
};

export const CANCELLATION_REQUEST_STATUSES = ["PENDING", "APPROVED", "DECLINED", "CLOSED"] as const;
export type CancellationRequestStatus = (typeof CANCELLATION_REQUEST_STATUSES)[number];

const COLUMNS = `id, reference, status, token_version, locale, hold_expires_at, adults, children,
  total_piasters, promo_code, discount_piasters, add_ons, joins_by, departure_city, departs_at,
  mandatory_fees, free_cancellation_hours,
  cancelled_by, trip:trips(title, slug, status, pickup_area, pickup_instructions, itinerary, page, extra_costs),
  agency:agencies(name),
  payments(status, created_at),
  refunds(amount_piasters, currency, created_at, reason),
  cancellation_requests(status, created_at, decline_note)`;

/**
 * How the page was opened: the checkout cookie (can act), the link token's view cookie (view only),
 * or a signed in tourist whose email the booking was made with (spec 0012 AC-8, view only).
 */
export type BookingPageAccess = "link" | "cookie" | "account";

async function readBooking(reference: string) {
  const { data, error } = await createAdminClient()
    .from("bookings")
    .select(COLUMNS)
    .eq("reference", reference)
    .maybeSingle();
  if (error) throw new Error(`loadBookingPage failed (${error.code ?? "unknown"}).`);
  return data;
}

/** The booking when one of the two tokens matches, else null (the page renders the 404 page). */
export async function loadBookingPage(
  reference: string,
  access: { linkToken?: string | null; cookieToken?: string | null },
): Promise<{ booking: BookingPageData; via: BookingPageAccess } | null> {
  if (!REFERENCE_PATTERN.test(reference) || (!access.linkToken && !access.cookieToken)) return null;

  const data = await readBooking(reference);
  if (!data) return null;

  const subject = { id: data.id, tokenVersion: data.token_version };
  const via = tokenMatches(checkoutToken(subject), access.cookieToken)
    ? "cookie"
    : tokenMatches(linkToken(subject), access.linkToken)
      ? "link"
      : null;
  if (!via) return null;
  return { via, booking: toBookingPageData(data) };
}

/**
 * Spec 0012 AC-8: the page for a signed in tourist, only after `api.my_booking_access` said yes under
 * the tourist's own session (the caller checks it first). View only, like the link: the same columns,
 * never the tourist's contact details.
 */
export async function loadBookingPageForTourist(
  reference: string,
): Promise<{ booking: BookingPageData; via: BookingPageAccess } | null> {
  if (!REFERENCE_PATTERN.test(reference)) return null;
  const data = await readBooking(reference);
  if (!data) return null;
  return { via: "account", booking: toBookingPageData(data) };
}

type BookingRow = NonNullable<Awaited<ReturnType<typeof readBooking>>>;

function toBookingPageData(data: BookingRow): BookingPageData {
  if (!data.trip || !data.agency)
    throw new Error("loadBookingPage: booking without trip or agency.");

  const newestFirst = <T extends { created_at: string }>(rows: T[] | null) =>
    [...(rows ?? [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const refund = newestFirst(data.refunds)[0];
  const latest = newestFirst(data.payments)[0];
  const requests = newestFirst(data.cancellation_requests);
  const request = requests[0];

  return {
    id: data.id,
    reference: data.reference,
    status: (BOOKING_STATUSES as readonly string[]).includes(data.status)
      ? (data.status as BookingStatus)
      : "CHECKOUT_HOLD",
    tokenVersion: data.token_version,
    locale: data.locale === "ar" ? "ar" : "en",
    holdExpiresAt: data.hold_expires_at,
    adults: data.adults,
    children: data.children,
    totalPiasters: data.total_piasters,
    promo: data.promo_code
      ? { code: data.promo_code, discountPiasters: data.discount_piasters }
      : null,
    addOns: boughtAddOns(data.add_ons).map(({ label, labelAr }) => ({ label, labelAr })),
    hotelPickup: data.joins_by === "hotel",
    departureCity: data.departure_city ?? null,
    departsAt: data.departs_at,
    mandatoryFees: fees(data.mandatory_fees, data.trip.extra_costs),
    freeCancellationHours: data.free_cancellation_hours,
    cancelledBy: data.cancelled_by,
    trip: {
      title: data.trip.title,
      slug: data.trip.slug,
      custom: data.trip.status === "private",
      pickupArea: data.trip.pickup_area,
      pickupInstructions: data.trip.pickup_instructions,
      itinerary: Array.isArray(data.trip.itinerary)
        ? (data.trip.itinerary as unknown as ItineraryStep[])
        : [],
      page: storedPage(data.trip.page),
    },
    agencyName: data.agency.name,
    latestPayment: latest
      ? { status: latest.status as PaymentStatus, createdAt: latest.created_at }
      : null,
    refund: refund ? { amountPiasters: refund.amount_piasters, currency: refund.currency } : null,
    cancelRefund:
      data.cancelled_by && data.cancelled_by !== "system" && data.status.endsWith("_CANCELLED")
        ? (data.refunds ?? []).some((row) => row.reason === "booking_cancelled")
          ? "full"
          : (data.refunds ?? []).some((row) => row.reason !== "duplicate_payment")
            ? "already"
            : "none"
        : null,
    cancellationRequest: request
      ? {
          status: (CANCELLATION_REQUEST_STATUSES as readonly string[]).includes(request.status)
            ? (request.status as CancellationRequestStatus)
            : "CLOSED",
          createdAt: request.created_at,
          declineNote: request.decline_note,
        }
      : null,
    cancellationRequestCount: requests.length,
  };
}

/**
 * The booking page's door (AC-28, rule 9): an address that already failed 30 token checks for this
 * booking in 10 minutes gets no check at all (null, the 404 page, without reading the booking);
 * otherwise the booking is loaded, and a failed check is counted. Keyed by address and reference, so
 * people behind one shared address (a hotel's Wi-Fi) never lock each other out (G1 review
 * 2026-10-11); a request that presents no token at all is a plain 404 and counts nothing.
 */
export async function openBookingPage(
  reference: string,
  access: { linkToken?: string | null; cookieToken?: string | null },
  rawAddress: string,
): Promise<{ booking: BookingPageData; via: BookingPageAccess } | null> {
  const supabase = createAdminClient();
  if (!access.linkToken && !access.cookieToken) return null;
  const key = `link:${clientHash(addressKey(rawAddress))}:${reference}`;
  const limit = await rateLimitRetryAfter(supabase, key, platform.bookingLinkFailureLimit);
  if (!limit.ok) {
    logger.warn("booking.link_checks_limited", { retryAfter: limit.retryAfterSeconds });
    return null;
  }
  const loaded = await loadBookingPage(reference, access);
  if (!loaded) await consumeRateLimit(supabase, key, platform.bookingLinkFailureLimit);
  return loaded;
}
