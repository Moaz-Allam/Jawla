import "server-only";
import { cache } from "react";
import type { AppLocale } from "@/i18n/routing";
import type { Database } from "@/lib/supabase/database.types";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { GROUP_TYPES, type GroupType } from "./groups";
import { CUSTOM_TRIPS_MODES, type CustomTripsMode } from "./schemas";

// Custom trips reads (spec 0032 slice A). Every read runs under the caller's own session: the `api`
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
  createdAt: string;
};

function requestOf(
  row: Row<"my_custom_request"> | Row<"agency_custom_requests">,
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
    createdAt: row.created_at,
  };
}

export type MyCustomRequest = CustomRequest & { canExtend: boolean; agencyCount: number };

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

/** AC-7: the open requests this agency received, soonest to close first. */
export async function loadAgencyRequests(
  page: number,
  locale: AppLocale,
): Promise<{ rows: CustomRequest[]; total: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("api")
    .rpc("agency_custom_requests", { p_page: page });
  if (error) throw new Error(`Reading custom requests failed (${error.code ?? "unknown"}).`);
  return {
    rows: (data ?? []).map((row) => requestOf(row, locale)),
    total: Number(data?.[0]?.total_count ?? 0),
  };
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
