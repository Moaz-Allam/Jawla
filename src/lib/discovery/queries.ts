import "server-only";
import { cache } from "react";
import { platform } from "@/config/platform";
import { raiseAlert } from "@/lib/observability/alerts";
import { buildWithoutDatabase } from "@/lib/supabase/env";
import { createPublicClient } from "@/lib/supabase/public";
import { type PriceRange, shownPrice } from "@/lib/departures/prices";
import { offeredAddOns, type PriceRates, requiredPerTraveler } from "@/lib/bookings/add-ons";
import { loadPriceRates } from "@/lib/fx/display";
import { hasMandatoryCosts } from "@/lib/trips/content";
import type { ExtraCost } from "@/lib/trips/schemas";
import { type NextDeparture, nextByTrip } from "./cards";
import { type ListingTrip, type PhotoCredit, photoCredit } from "./listing";

// Discovery reads (spec 0005 AC-14, AC-17). Every read uses the publishable key and no session, so
// row level security and column grants alone decide what is visible, and every column is named
// (`select *` fails for anon by design). A page makes a fixed number of reads, none per trip.

const VISIBLE_TRIP_COLUMNS = `
  id, slug, title, title_ar, summary, summary_ar, price_per_person_piasters, child_price_per_person_piasters,
  duration_hours, duration_days, duration_nights, extra_costs, is_featured, first_published_at,
  updated_at, add_ons:page->en->addOns,
  agency:agencies!inner(id, slug, name, name_ar, logo_path, tagline, office_area, verified_at),
  destination:destinations!inner(id, slug, name, name_ar, image_path),
  cover:trip_media(storage_path, caption)
`;

type VisibleTripRow = {
  id: string;
  slug: string;
  title: string;
  title_ar: string | null;
  summary: string | null;
  summary_ar: string | null;
  price_per_person_piasters: number | null;
  child_price_per_person_piasters: number | null;
  duration_hours: number | string | null;
  duration_days: number | null;
  duration_nights: number | null;
  extra_costs: ExtraCost[];
  /** Spec 0035: a standard trip's add-ons as its live page offers them (null for other trips). */
  add_ons: unknown;
  is_featured: boolean;
  first_published_at: string | null;
  updated_at: string;
  agency: {
    id: string;
    slug: string;
    name: string;
    name_ar: string | null;
    logo_path: string | null;
    tagline: string | null;
    office_area: string | null;
    verified_at: string | null;
  };
  destination: {
    id: string;
    slug: string;
    name: string;
    name_ar: string | null;
    image_path: string | null;
  };
  cover: { storage_path: string; caption: string | null }[];
};

function toListingTrip(
  row: VisibleTripRow,
  range: PriceRange | undefined,
  credit: PhotoCredit | undefined,
  rates: PriceRates,
): ListingTrip {
  const cover = row.cover[0] ?? null;
  const shown = shownPrice(row.price_per_person_piasters ?? 0, range);
  // Spec 0035 gap 3 (owner, 2026-12-31): the shown price counts the activities every traveler pays
  // for, at their lower price, and reads "From" when some travelers pay more for them. Search
  // filters and sorts by this same price.
  // Spec 0039: a price in dollars or euros counts in pounds at today's rate.
  const required = requiredPerTraveler(offeredAddOns(row.add_ons, null, rates));
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    titleAr: row.title_ar,
    summary: row.summary,
    summaryAr: row.summary_ar,
    pricePiasters: shown.piasters + required.low,
    priceFrom: shown.from || required.high > required.low,
    childPricePiasters:
      row.child_price_per_person_piasters === null
        ? null
        : row.child_price_per_person_piasters + required.low,
    durationHours: row.duration_hours === null ? null : Number(row.duration_hours),
    durationDays: row.duration_days,
    durationNights: row.duration_nights,
    hasMandatoryFees: hasMandatoryCosts(row.extra_costs),
    isFeatured: row.is_featured,
    firstPublishedAt: row.first_published_at ?? row.updated_at,
    updatedAt: row.updated_at,
    agency: {
      id: row.agency.id,
      slug: row.agency.slug,
      name: row.agency.name,
      nameAr: row.agency.name_ar,
      logoPath: row.agency.logo_path,
      tagline: row.agency.tagline,
      officeArea: row.agency.office_area,
      verifiedAt: row.agency.verified_at,
    },
    destination: {
      id: row.destination.id,
      slug: row.destination.slug,
      name: row.destination.name,
      nameAr: row.destination.name_ar,
      imagePath: row.destination.image_path,
      imageCredit: credit ?? null,
    },
    cover: cover ? { path: cover.storage_path, caption: cover.caption } : null,
  };
}

/**
 * Every trip a visitor may see (published, agency active), newest first, with its first photo.
 * Stops at `platform.listingLoadCap` and alerts there: past it the listing must move into SQL.
 */
export const loadVisibleTrips = cache(async (): Promise<ListingTrip[]> => {
  if (buildWithoutDatabase()) return [];
  const supabase = createPublicClient();
  const ranges = loadPriceRanges(supabase);
  const credits = loadDestinationCredits();
  const priceRates = loadPriceRates();
  const { data, error } = await supabase
    .from("trips")
    .select(VISIBLE_TRIP_COLUMNS)
    .eq("cover.kind", "photo")
    .order("position", { referencedTable: "cover" })
    .order("created_at", { referencedTable: "cover" })
    .limit(1, { referencedTable: "cover" })
    .order("first_published_at", { ascending: false })
    .order("id", { ascending: false })
    .range(0, platform.listingLoadCap - 1);
  if (error) throw new Error(`loadVisibleTrips failed (${error.code ?? "unknown"}).`);
  if (data.length >= platform.listingLoadCap) {
    raiseAlert("Discovery: the visible trips read reached its cap", {
      cap: platform.listingLoadCap,
    });
  }
  const rows = data as unknown as VisibleTripRow[];
  const byTrip = await ranges;
  const byDestination = await credits;
  const rates = await priceRates;
  return rows
    .filter((row) => row.price_per_person_piasters !== null)
    .map((row) =>
      toListingTrip(row, byTrip.get(row.id), byDestination.get(row.destination.id), rates),
    );
});

/**
 * Spec 0026: the photo credit of every destination that has one. A separate read so that the
 * pages still build while the credit columns are not on the database yet (42703: Vercel builds a
 * pull request, and `main` right after a merge, against production before the Supabase
 * integration applies `destination_image_credit`); photos then show no credit until the next
 * revalidation. Any other failure throws.
 */
export const loadDestinationCredits = cache(async (): Promise<Map<string, PhotoCredit>> => {
  if (buildWithoutDatabase()) return new Map();
  const { data, error } = await createPublicClient()
    .from("destinations")
    .select("id, image_credit, image_credit_url")
    .not("image_credit", "is", null);
  if (error) {
    if (error.code === "42703") {
      raiseAlert(
        "Discovery: destination credit columns are missing; photos show none",
        {},
        "warning",
      );
      return new Map();
    }
    throw new Error(`loadDestinationCredits failed (${error.code ?? "unknown"}).`);
  }
  const byId = new Map<string, PhotoCredit>();
  for (const row of data) {
    const credit = photoCredit(row.image_credit, row.image_credit_url);
    if (credit) byId.set(row.id, credit);
  }
  return byId;
});

/**
 * Spec 0024 AC-5, AC-7: the lowest and highest open adult price of every visible trip with an open
 * date (dates may have their own prices). One read for the whole listing. A failure fails the page
 * like the trips read: a card never shows a price no date sells at (rule 2).
 */
export async function loadPriceRanges(
  supabase: ReturnType<typeof createPublicClient>,
): Promise<Map<string, PriceRange>> {
  const { data, error } = await supabase
    .schema("api")
    .rpc("trip_price_ranges", { p_cutoff_hours: platform.bookingCutoffHours });
  if (error) {
    // PGRST202: the function is not on the database yet. Vercel builds a pull request, and `main`
    // right after a merge, against the production database before the Supabase integration has
    // applied `date_prices` (AGENTS.md → Git). Cards then show the trip price until the page's next
    // revalidation; any other failure still throws.
    if (error.code === "PGRST202") {
      raiseAlert(
        "Discovery: api.trip_price_ranges is missing; cards use trip prices",
        {},
        "warning",
      );
      return new Map();
    }
    throw new Error(`loadPriceRanges failed (${error.code ?? "unknown"}).`);
  }
  return new Map(
    data.map((row) => [row.trip_id, { min: row.min_adult_piasters, max: row.max_adult_piasters }]),
  );
}

/**
 * SEO and GEO plan §10: each visible trip's last public change (its own edit, a date's change, a new
 * photo), for the sitemap. Empty while the function is not on the database yet (PGRST202, the
 * Vercel build right after a merge); the sitemap then uses each trip's own edit time.
 */
export async function loadTripLastChanges(): Promise<Map<string, string>> {
  if (buildWithoutDatabase()) return new Map();
  const { data, error } = await createPublicClient().schema("api").rpc("trip_last_changes");
  if (error) {
    if (error.code === "PGRST202") return new Map();
    throw new Error(`loadTripLastChanges failed (${error.code ?? "unknown"}).`);
  }
  return new Map(data.map((row) => [row.trip_id, row.changed_at]));
}

export type DestinationRecord = {
  id: string;
  slug: string;
  name: string;
  /** Spec 0018 AC-12. */
  nameAr: string | null;
  imagePath: string | null;
  /** Spec 0026. */
  imageCredit: PhotoCredit | null;
};

/** Every destination, including those with no visible trip (a destination page still resolves). */
export const loadDestinations = cache(async (): Promise<DestinationRecord[]> => {
  // A build with no database (CI) prerenders the home page; it is rebuilt with the real list.
  if (buildWithoutDatabase()) return [];
  const credits = loadDestinationCredits();
  const { data, error } = await createPublicClient()
    .from("destinations")
    .select("id, slug, name, name_ar, image_path")
    .order("name");
  if (error) throw new Error(`loadDestinations failed (${error.code ?? "unknown"}).`);
  const byId = await credits;
  return data.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameAr: row.name_ar,
    imagePath: row.image_path,
    imageCredit: row.image_path ? (byId.get(row.id) ?? null) : null,
  }));
});

/** AC-9: the admin's hero image, or null for the plain brand colour hero. */
export const loadHeroImagePath = cache(async (): Promise<string | null> => {
  if (buildWithoutDatabase()) return null;
  const { data, error } = await createPublicClient()
    .from("site_settings")
    .select("hero_image_path")
    .maybeSingle();
  if (error) throw new Error(`loadHeroImagePath failed (${error.code ?? "unknown"}).`);
  return data?.hero_image_path ?? null;
});

/** The database refuses more than 48 ids per call (spec 0005 AC-3). */
const NEXT_DEPARTURES_BATCH = 48;

/** AC-3: the next open date and its seats for each visible trip among the ids. */
export async function loadNextDepartures(tripIds: readonly string[]): Promise<NextDeparture[]> {
  if (tripIds.length === 0) return [];
  const supabase = createPublicClient();
  const rows: NextDeparture[] = [];
  for (let start = 0; start < tripIds.length; start += NEXT_DEPARTURES_BATCH) {
    const { data, error } = await supabase.schema("api").rpc("trips_next_departures", {
      p_trip_ids: tripIds.slice(start, start + NEXT_DEPARTURES_BATCH),
      p_cutoff_hours: platform.bookingCutoffHours,
    });
    if (error) throw new Error(`loadNextDepartures failed (${error.code ?? "unknown"}).`);
    for (const row of data) {
      rows.push({
        tripId: row.trip_id,
        hasOpenDates: row.has_open_dates,
        // The generated types call these required; the function returns null when none is open.
        departureId: (row.departure_id as string | null) ?? null,
        departsAt: (row.departs_at as string | null) ?? null,
        availableSeats: (row.available_seats as number | null) ?? null,
      });
    }
  }
  return rows;
}

/**
 * The dates for one page's cards, by trip id. Browsing must survive a failed dates call (a decoration
 * of the card, spec 0005 AC-3): it alerts and returns null, and the cards then show no date line.
 * "No dates available yet" would be a false statement here (rule 2).
 */
export async function loadCardDepartures(
  tripIds: readonly string[],
): Promise<Map<string, NextDeparture> | null> {
  try {
    return nextByTrip(await loadNextDepartures(tripIds));
  } catch (error) {
    raiseAlert("Discovery: the next dates call failed, cards show no date line", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}
