import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentStatus } from "@/lib/payments";
import { loadPriceRates } from "@/lib/fx/display";
import { type BoughtAddOn, boughtAddOns, type OfferedAddOn, offeredAddOns } from "./add-ons";
import { type BookingStatus, BOOKING_STATUSES } from "./status";
import { REFERENCE_PATTERN } from "./schemas";
import { checkoutToken, tokenMatches } from "./tokens";

// The checkout loader (spec 0004 AC-14). Tourists have no database access at all (AC-18), so the
// server reads the booking with the secret key, and only after the checkout cookie proved this is
// the browser that made the hold. Nothing here is cached: every read is the live state.

export type MandatoryFee = {
  label: string;
  /** Spec 0031: a standard trip names its costs in Arabic too. */
  label_ar?: string;
  per: "person" | "booking";
  amountPiasters: number;
};

export type CheckoutPayment = {
  id: string;
  status: PaymentStatus;
  sessionId: string | null;
  checkoutUrl: string | null;
  failureReason: string | null;
  createdAt: string;
};

export type CheckoutBooking = {
  id: string;
  tokenVersion: number;
  reference: string;
  status: BookingStatus;
  holdExpiresAt: string;
  adults: number;
  children: number;
  /** Null with a price for the whole group (spec 0033); the database keeps exactly one of the two. */
  adultPricePiasters: number | null;
  childPricePiasters: number | null;
  groupPricePiasters: number | null;
  totalPiasters: number;
  /**
   * Spec 0032: the promo code on this booking, from its snapshot (code, percent, the EGP taken off).
   * `endsAt` is the code's current end, shown at checkout (Law 181 Art. 37: how long the offer lasts).
   */
  promo: {
    code: string;
    percent: number;
    discountPiasters: number;
    endsAt: string | null;
    /** The code's largest discount, so the checkout's live total takes it off as the database will. */
    maxDiscountPiasters: number | null;
  } | null;
  /** Spec 0034: the add-ons bought, their total for every traveler, and how this booking joins. */
  addOns: BoughtAddOn[];
  addOnsPiasters: number;
  /** How many travelers paid the Egyptian prices and the other prices (each by their own nationality). */
  addOnsEgyptians: number;
  addOnsOthers: number;
  joinsBy: "meeting" | "hotel" | null;
  hotelName: string | null;
  /** Spec 0035: the city the travelers start from, on a trip that leaves from several. */
  departureCity: string | null;
  departsAt: string;
  mandatoryFees: MandatoryFee[];
  freeCancellationHours: number;
  locale: "en" | "ar";
  analyticsId: string | null;
  tripId: string;
  departureId: string;
  /** `custom`: booked from an offer, for this customer only (spec 0033). It has no public page. */
  trip: {
    title: string;
    slug: string;
    childMaxAge: number | null;
    custom: boolean;
    /** Spec 0034: how travelers join (`both`: each booking picks), and what it sells beside its price. */
    join: "meeting" | "hotel" | "both" | null;
    addOns: OfferedAddOn[];
    /** Spec 0035: the cities a live public trip leaves from, when each booking picks one (else empty). */
    cities: string[];
  };
  agencyName: string;
  lead: { email: string | null; phone: string | null; nationality: string | null };
  travelers: {
    position: number;
    fullName: string;
    type: "adult" | "child";
    /** Spec 0034: the traveler's own nationality, which prices their add-ons. */
    nationality: string | null;
  }[];
  /** Every payment attempt, oldest first (no amounts or provider data beyond what the page needs). */
  payments: CheckoutPayment[];
};

const COLUMNS = `id, reference, status, hold_expires_at, adults, children, adult_price_piasters,
  child_price_piasters, group_price_piasters, total_piasters, promo_code, promo_percent, discount_piasters,
  promo:promo_codes(ends_at, max_discount_piasters), departs_at, mandatory_fees, free_cancellation_hours,
  locale, token_version, analytics_id, trip_id, departure_id, lead_email, lead_phone, lead_nationality,
  add_ons, add_ons_piasters, add_ons_egyptians, add_ons_others, joins_by, hotel_name, departure_city,
  trip:trips(title, slug, status, standard, child_max_age, extra_costs, join:answers->>join,
    cities:answers->cities,
    add_ons_en:page->en->addOns, add_ons_ar:page->ar->addOns), agency:agencies(name),
  travelers:booking_travelers(position, full_name, type, nationality),
  payments(id, status, provider_session_id, checkout_url, failure_reason, created_at)`;

/**
 * The mandatory on site fees snapshot of a booking (spec 0004 AC-13). The snapshot has the English
 * names; `costs` are the trip's own, which name the same cost in Arabic (spec 0031). A cost the trip
 * has renamed since keeps the name it was sold with.
 */
export function fees(value: unknown, costs: unknown): MandatoryFee[] {
  if (!Array.isArray(value)) return [];
  const arabic = new Map<unknown, unknown>(
    (Array.isArray(costs) ? costs : []).map((cost: { label?: unknown; label_ar?: unknown }) => [
      cost?.label,
      cost?.label_ar,
    ]),
  );
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const fee = item as Record<string, unknown>;
    if (
      typeof fee.label !== "string" ||
      (fee.per !== "person" && fee.per !== "booking") ||
      typeof fee.amount_piasters !== "number"
    ) {
      return [];
    }
    const labelAr = arabic.get(fee.label);
    return [
      {
        label: fee.label,
        ...(typeof labelAr === "string" ? { label_ar: labelAr } : {}),
        per: fee.per,
        amountPiasters: fee.amount_piasters,
      },
    ];
  });
}

/**
 * Spec 0035: a standard trip's cities when it leaves from several, as `private.trip_cities` reads them;
 * one city, or none, needs no choice.
 */
export function tripCities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const cities = value.filter(
    (item): item is string => typeof item === "string" && /^[a-z]+(_[a-z]+)*$/.test(item),
  );
  return cities.length > 1 ? cities : [];
}

/** Spec 0034: how a standard trip's travelers join; an older trip says nothing. */
function tripJoin(standard: boolean, join: unknown): CheckoutBooking["trip"]["join"] {
  if (!standard) return null;
  return join === "meeting" || join === "hotel" || join === "both" ? join : null;
}

/**
 * The booking behind `/checkout/<reference>`, or null when the reference is unknown or the cookie
 * token does not match (the page then renders the 404 page, so a reference alone reveals nothing).
 */
export async function loadCheckoutBooking(
  reference: string,
  cookieToken: string | undefined,
): Promise<CheckoutBooking | null> {
  if (!REFERENCE_PATTERN.test(reference) || !cookieToken) return null;

  const { data, error } = await createAdminClient()
    .from("bookings")
    .select(COLUMNS)
    .eq("reference", reference)
    .maybeSingle();
  if (error) throw new Error(`loadCheckoutBooking failed (${error.code ?? "unknown"}).`);
  if (!data) return null;
  if (
    !tokenMatches(checkoutToken({ id: data.id, tokenVersion: data.token_version }), cookieToken)
  ) {
    return null;
  }
  if (!data.trip || !data.agency)
    throw new Error("loadCheckoutBooking: booking without trip or agency.");

  return {
    id: data.id,
    tokenVersion: data.token_version,
    reference: data.reference,
    status: (BOOKING_STATUSES as readonly string[]).includes(data.status)
      ? (data.status as BookingStatus)
      : "CHECKOUT_HOLD",
    holdExpiresAt: data.hold_expires_at,
    adults: data.adults,
    children: data.children,
    adultPricePiasters: data.adult_price_piasters,
    childPricePiasters: data.child_price_piasters,
    groupPricePiasters: data.group_price_piasters,
    totalPiasters: data.total_piasters,
    promo:
      data.promo_code && data.promo_percent
        ? {
            code: data.promo_code,
            percent: data.promo_percent,
            discountPiasters: data.discount_piasters,
            endsAt: data.promo?.ends_at ?? null,
            maxDiscountPiasters: data.promo?.max_discount_piasters ?? null,
          }
        : null,
    addOns: boughtAddOns(data.add_ons),
    addOnsPiasters: data.add_ons_piasters,
    addOnsEgyptians: data.add_ons_egyptians ?? 0,
    addOnsOthers: data.add_ons_others ?? 0,
    joinsBy: data.joins_by === "meeting" || data.joins_by === "hotel" ? data.joins_by : null,
    hotelName: data.hotel_name,
    departureCity: data.departure_city ?? null,
    departsAt: data.departs_at,
    mandatoryFees: fees(data.mandatory_fees, data.trip.extra_costs),
    freeCancellationHours: data.free_cancellation_hours,
    locale: data.locale === "ar" ? "ar" : "en",
    analyticsId: data.analytics_id,
    tripId: data.trip_id,
    departureId: data.departure_id,
    trip: {
      title: data.trip.title,
      slug: data.trip.slug,
      childMaxAge: data.trip.child_max_age,
      custom: data.trip.status === "private",
      join: tripJoin(data.trip.standard, data.trip.join),
      addOns:
        data.trip.standard && data.trip.status === "published"
          ? offeredAddOns(data.trip.add_ons_en, data.trip.add_ons_ar, await loadPriceRates())
          : [],
      cities: data.trip.standard ? tripCities(data.trip.cities) : [],
    },
    agencyName: data.agency.name,
    lead: { email: data.lead_email, phone: data.lead_phone, nationality: data.lead_nationality },
    travelers: [...data.travelers]
      .sort((a, b) => a.position - b.position)
      .map((traveler) => ({
        position: traveler.position,
        fullName: traveler.full_name,
        type: traveler.type === "child" ? "child" : "adult",
        nationality: traveler.nationality ?? null,
      })),
    payments: [...(data.payments ?? [])]
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map((payment) => ({
        id: payment.id,
        status: payment.status as PaymentStatus,
        sessionId: payment.provider_session_id,
        checkoutUrl: payment.checkout_url,
        failureReason: payment.failure_reason,
        createdAt: payment.created_at,
      })),
  };
}
