import "server-only";
import { cache } from "react";
import type { AppLocale } from "@/i18n/routing";
import { logger } from "@/lib/observability/logger";
import type { Database } from "@/lib/supabase/database.types";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import type { StandardPage } from "@/lib/trips/standard/compose";
import { type Answers, offerAnswersSchema, readAnswers } from "@/lib/trips/standard/answers";
import { GROUP_TYPES, type GroupType } from "./groups";
import type { OfferRequest } from "./offer-rules";
import { CUSTOM_TRIPS_MODES, type CustomTripsMode } from "./schemas";

// Custom trips reads (spec 0033 slice A). Every read runs under the caller's own session: the `api`
// functions decide in Postgres what a tourist or an agency sees (rule 3), and answer nothing while the
// feature is off (AC-25).

type Row<Name extends keyof Database["api"]["Functions"]> =
  Database["api"]["Functions"][Name]["Returns"] extends (infer Item)[] ? Item : never;

/** The admin's switch; pages are a 404 while it is off. */
export const customTripsMode = cache(async (): Promise<CustomTripsMode> => {
  const { data, error } = await createPublicClient()
    .from("site_settings")
    .select("custom_trips")
    .maybeSingle();
  if (error)
    throw new Error(`Reading the custom trips switch failed (${error.code ?? "unknown"}).`);
  return CUSTOM_TRIPS_MODES.find((mode) => mode === data?.custom_trips) ?? "off";
});

/** AC-25: whether customer pages show the ways in. A failed read hides them and never breaks a page. */
export async function customTripsOpen(): Promise<boolean> {
  try {
    return (await customTripsMode()) === "on";
  } catch (error) {
    logger.warn("custom_trips.switch_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

export type Named = { id: string; name: string; lang: AppLocale };

type JsonNames = { id?: string; code?: string; name?: string; label?: string } & {
  name_ar?: string | null;
  label_ar?: string | null;
};

/** Places and activities in the page language; English where the Arabic name is missing. */
export function namesIn(value: unknown, locale: AppLocale): Named[] {
  if (!Array.isArray(value)) return [];
  return (value as JsonNames[]).map((item) => {
    const arabic = locale === "ar" ? (item.name_ar ?? item.label_ar ?? null) : null;
    return {
      id: item.id ?? item.code ?? "",
      name: arabic ?? item.name ?? item.label ?? "",
      lang: arabic ? "ar" : "en",
    };
  });
}

export type RequestOptions = { places: Named[]; activities: Named[] };

/** AC-4: Leal's activities and the places at least one agency serves. */
export async function loadRequestOptions(locale: AppLocale): Promise<RequestOptions> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("custom_request_options");
  if (error) throw new Error(`Reading the request options failed (${error.message}).`);
  const row = data?.[0];
  const collator = new Intl.Collator(locale);
  const sorted = (value: unknown) =>
    namesIn(value, locale).sort((a, b) => collator.compare(a.name, b.name));
  return { places: sorted(row?.places), activities: sorted(row?.activities) };
}

/** What a request asks for, as its customer and the agencies that received it read it. */
export type CustomRequest = {
  id: string;
  tripDate: string;
  flexible: boolean;
  city: string;
  nights: number;
  groupType: GroupType;
  adults: number;
  childAges: number[];
  places: Named[];
  activities: Named[];
  ownActivities: string[];
  stay: string | null;
  budget: { amount: number; currency: string } | null;
  closesAt: string;
};

export function requestOf(
  row:
    | Row<"my_custom_request">
    | Row<"agency_custom_requests">
    | Row<"agency_custom_request">
    | Row<"admin_custom_request">,
  locale: AppLocale,
): CustomRequest {
  // The generated types say every column of a function's table is set; stay and budget may be null.
  const budgetAmount = row.budget_amount as number | null;
  return {
    id: row.request_id,
    tripDate: row.trip_date,
    flexible: row.flexible,
    city: row.city,
    nights: row.nights,
    groupType: GROUP_TYPES.find((type) => type === row.group_type) ?? "friends",
    adults: row.adults,
    childAges: row.child_ages,
    places: namesIn(row.places, locale),
    activities: namesIn(row.activities, locale),
    ownActivities: row.own_activities,
    stay: row.stay as string | null,
    budget: budgetAmount === null ? null : { amount: budgetAmount, currency: row.budget_currency },
    closesAt: row.closes_at,
  };
}

export type OfferPhoto = { id: string; path: string; width: number; height: number };

/** A sent offer as its traveler reads it (AC-12, AC-13): never a draft (the function returns none). */
export type CustomOffer = {
  id: string;
  /** Above 1: changed since it was first sent. */
  version: number;
  sentAt: string;
  changedAt: string | null;
  agency: {
    id: string;
    slug: string;
    name: string;
    lang: AppLocale;
    logoPath: string | null;
    verified: boolean;
  };
  date: string;
  departsAt: string;
  answers: Answers;
  own: NonNullable<Answers["own"]>;
  page: StandardPage;
  mapUrl: string | null;
  /** Costs nobody can skip, paid on the day, for the whole group. */
  onTheDayPiasters: number;
  groupPricePiasters: number | null;
  adultPricePiasters: number | null;
  childPricePiasters: number | null;
  childMaxAge: number | null;
  totalPiasters: number;
  adults: number;
  children: number;
  photos: OfferPhoto[];
};

/** `private.custom_offers_sent`, one offer. */
type JsonOffer = {
  id: string;
  version: number;
  sent_at: string;
  changed_at: string | null;
  agency: {
    id: string;
    slug: string;
    name: string;
    name_ar: string | null;
    logo_path: string | null;
    verified: boolean;
  };
  date: string;
  departs_at: string;
  answers: unknown;
  own: NonNullable<Answers["own"]>;
  page: Record<AppLocale, StandardPage>;
  extra_costs: { amount_piasters?: number; mandatory?: boolean }[] | null;
  map_url: string | null;
  group_price_piasters: number | null;
  adult_price_piasters: number | null;
  child_price_piasters: number | null;
  child_max_age: number | null;
  total_piasters: number;
  adults: number;
  children: number;
  photos: OfferPhoto[];
};

function offerOf(row: JsonOffer, locale: AppLocale): CustomOffer {
  const arabic = locale === "ar" ? row.agency.name_ar : null;
  const perPerson = (row.extra_costs ?? [])
    .filter((cost) => cost.mandatory)
    .reduce((sum, cost) => sum + (cost.amount_piasters ?? 0), 0);
  return {
    id: row.id,
    version: row.version,
    sentAt: row.sent_at,
    changedAt: row.changed_at,
    agency: {
      id: row.agency.id,
      slug: row.agency.slug,
      name: arabic ?? row.agency.name,
      lang: arabic ? "ar" : "en",
      logoPath: row.agency.logo_path,
      verified: row.agency.verified,
    },
    date: row.date,
    departsAt: row.departs_at,
    answers: readAnswers(row.answers, offerAnswersSchema),
    own: row.own,
    page: row.page[locale],
    mapUrl: row.map_url,
    onTheDayPiasters: perPerson * (row.adults + row.children),
    groupPricePiasters: row.group_price_piasters,
    adultPricePiasters: row.adult_price_piasters,
    childPricePiasters: row.child_price_piasters,
    childMaxAge: row.child_max_age,
    totalPiasters: row.total_piasters,
    adults: row.adults,
    children: row.children,
    photos: row.photos,
  };
}

/** One offer or booked trip in the shape the database gives both, or null. */
export function offerFromJson(value: unknown, locale: AppLocale): CustomOffer | null {
  return value ? offerOf(value as JsonOffer, locale) : null;
}

export type MyCustomRequest = CustomRequest & {
  canExtend: boolean;
  agencyCount: number;
  /** Newest first. */
  offers: CustomOffer[];
};

/** The signed in tourist's open request, or null. */
export const loadMyCustomRequest = cache(
  async (locale: AppLocale): Promise<MyCustomRequest | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.schema("api").rpc("my_custom_request");
    if (error) throw new Error(`Reading the custom request failed (${error.code ?? "unknown"}).`);
    const row = data?.[0];
    if (!row) return null;
    return {
      ...requestOf(row, locale),
      canExtend: row.can_extend,
      agencyCount: row.agency_count,
      offers: ((row.offers ?? []) as unknown as JsonOffer[]).map((offer) => offerOf(offer, locale)),
    };
  },
);

/** AC-25: whether this agency login sees Custom trips at all. */
export const agencyCustomTripsOn = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("agency_custom_trips_on");
  if (error)
    throw new Error(`Reading the custom trips switch failed (${error.code ?? "unknown"}).`);
  return data === true;
});

export type AgencyRequest = CustomRequest & {
  /** The agency's own offer; it never learns whether another agency answered. */
  offer: { sent: boolean; totalPiasters: number | null; date: string | null } | null;
};

/** AC-7: the open requests this agency received, soonest to close first; `mine`: those it answered. */
export async function loadAgencyRequests(
  page: number,
  locale: AppLocale,
  mine = false,
): Promise<{ rows: AgencyRequest[]; total: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("api")
    .rpc("agency_custom_requests", { p_page: page, p_mine: mine });
  if (error) throw new Error(`Reading custom requests failed (${error.code ?? "unknown"}).`);
  return {
    rows: (data ?? []).map((row) => {
      const status = row.offer_status as string | null;
      return {
        ...requestOf(row, locale),
        offer: status
          ? {
              sent: status === "SENT",
              totalPiasters: row.offer_total_piasters as number | null,
              date: row.offer_date as string | null,
            }
          : null,
      };
    }),
    total: Number(data?.[0]?.total_count ?? 0),
  };
}

export type AgencyOffer = {
  id: string;
  sent: boolean;
  draft: Answers;
  draftVersion: number;
  /** What the traveler reads now; null until it is sent. */
  live: Answers | null;
  version: number;
  photos: OfferPhoto[];
};

/** One open request with the agency's own offer, or null when it did not get it or it closed. */
export const loadAgencyRequest = cache(
  async (
    requestId: string,
    locale: AppLocale,
  ): Promise<{ request: CustomRequest & OfferRequest; offer: AgencyOffer | null } | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .schema("api")
      .rpc("agency_custom_request", { p_request_id: requestId });
    if (error) throw new Error(`Reading a custom request failed (${error.code ?? "unknown"}).`);
    const row = data?.[0];
    if (!row) return null;
    const offerId = row.offer_id as string | null;
    return {
      request: {
        ...requestOf(row, locale),
        offerPlaces: row.offer_places,
        namedPlaces: row.named_places,
        offerDates: row.offer_dates,
      },
      offer: offerId
        ? {
            id: offerId,
            sent: row.offer_status === "SENT",
            draft: readAnswers(row.draft_answers, offerAnswersSchema),
            draftVersion: row.draft_version,
            live: row.sent_answers ? readAnswers(row.sent_answers, offerAnswersSchema) : null,
            version: row.offer_version,
            photos: row.photos as unknown as OfferPhoto[],
          }
        : null,
    };
  },
);

export const OFFER_OUTCOMES = ["chosen_other", "closed", "removed"] as const;
export type OfferOutcome = {
  id: string;
  tripDate: string;
  places: Named[];
  outcome: (typeof OFFER_OUTCOMES)[number];
};

/** AC-21: how this agency's sent offers ended, for 10 days. */
export async function loadOfferOutcomes(locale: AppLocale): Promise<OfferOutcome[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("agency_custom_outcomes");
  if (error) throw new Error(`Reading closed offers failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    id: row.request_id,
    tripDate: row.trip_date,
    places: namesIn(row.places, locale),
    outcome: OFFER_OUTCOMES.find((item) => item === row.outcome) ?? "closed",
  }));
}

export type AgencyBooked = {
  requestId: string;
  reference: string;
  status: string;
  departsAt: string;
  title: string;
  adults: number;
  children: number;
  /** What the agency's price came to; a promo code never lowers it (spec 0032). */
  totalPiasters: number;
};

async function bookedRows(requestId?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("api")
    .rpc("agency_custom_booked", requestId ? { p_request_id: requestId } : {});
  if (error) throw new Error(`Reading booked custom trips failed (${error.code ?? "unknown"}).`);
  return data ?? [];
}

function bookedOf(row: Row<"agency_custom_booked">, locale: AppLocale): AgencyBooked {
  return {
    requestId: row.request_id,
    reference: row.reference,
    status: row.status,
    departsAt: row.departs_at,
    title: (locale === "ar" ? (row.title_ar as string | null) : null) ?? row.title,
    adults: row.adults,
    children: row.children,
    totalPiasters: row.total_piasters,
  };
}

/** AC-18: this agency's booked custom trips, latest departure first, whatever the switch says (AC-25). */
export const loadAgencyBooked = cache(async (locale: AppLocale): Promise<AgencyBooked[]> =>
  (await bookedRows()).map((row) => bookedOf(row, locale)),
);

/** One of them with the whole trip as it was booked, or null when it is not this agency's. */
export async function loadAgencyBookedTrip(
  requestId: string,
  locale: AppLocale,
): Promise<{ booked: AgencyBooked; trip: CustomOffer } | null> {
  const row = (await bookedRows(requestId))[0];
  const trip = row ? offerFromJson(row.trip, locale) : null;
  return row && trip ? { booked: bookedOf(row, locale), trip } : null;
}

export type AgencyPlace = Named & { fromTrips: boolean; added: boolean };

/** AC-6: every place, with what already counts for this agency. */
export async function loadAgencyPlaces(locale: AppLocale): Promise<AgencyPlace[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("agency_places");
  if (error) throw new Error(`Reading the agency's places failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => {
    const arabic = locale === "ar" ? (row.name_ar as string | null) : null;
    return {
      id: row.destination_id,
      name: arabic ?? row.name,
      lang: arabic ? "ar" : "en",
      fromTrips: row.from_trips,
      added: row.added,
    };
  });
}
