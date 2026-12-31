import type {
  AggregateOffer,
  BreadcrumbList,
  ItemAvailability,
  Offer,
  Organization,
  TouristTrip,
  VideoObject,
  WebSite,
} from "schema-dts";
import type { AppLocale } from "@/i18n/routing";
import { offeredAddOns, type PriceRates, requiredPerTraveler } from "@/lib/bookings/add-ons";
import { openPriceRange } from "@/lib/departures/prices";
import { agencyDisplayName } from "@/lib/discovery/home";
import { tripText } from "@/lib/discovery/localized";
import type { MediaRow } from "@/lib/media/types";
import { localePath } from "@/lib/site";
import { galleryOrder, hasMandatoryCosts } from "@/lib/trips/content";
import { tripPath } from "@/lib/trips/metadata";
import type { ExtraCost } from "@/lib/trips/schemas";

// Structured data (JSON-LD) for the public pages (spec 0018 AC-1 to AC-8). Pure functions: every
// value comes from the caller's server read, the same objects the page renders (rule 2), and every
// URL is built on `base`, which callers take from `siteUrl()` (`leal.world` on production). Inputs
// are narrow picks of public fields and outputs list their keys one by one, so no private field
// (agency contacts, tourist data) can pass through (rule 3). Ratings: only `aggregateRating` on a
// trip with an offer, from its published reviews (spec 0022 AC-9); no `review` nodes, no agency
// ratings. `serializeJsonLd` is the only way the output reaches a page (rule 11).

/** One node of a JSON-LD graph, as written into the page. */
export type JsonLdNode = { "@type": string | readonly string[]; [key: string]: unknown };

type Graph = { "@context": "https://schema.org"; "@graph": readonly JsonLdNode[] };

/** The page's one JSON-LD block. */
export function jsonLdGraph(nodes: readonly JsonLdNode[]): Graph {
  return { "@context": "https://schema.org", "@graph": nodes };
}

/** The Next.js guide's escaping: no `<` survives, so no text can close the script element. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const absolute = (base: URL, path: string) => new URL(path, base).toString();
const organizationId = (base: URL) => absolute(base, "/#organization");

/** schema-dts checks each node's properties; the page only needs the plain object. */
const node = (value: object) => value as JsonLdNode;

// ------------------------------------------------------------------------------- home (AC-1)

export type HomeJsonLdInput = {
  base: URL;
  locale: AppLocale;
  brandName: string;
  /** `brand.sameAs`: Leal's social profiles; empty means no `sameAs` at all. */
  sameAs: readonly string[];
};

export function homeJsonLd(input: HomeJsonLdInput): JsonLdNode[] {
  const home = absolute(input.base, "/");
  const organization: Organization = {
    "@type": "Organization",
    "@id": organizationId(input.base),
    name: input.brandName,
    url: home,
    // The 180 by 180 app icon (`src/app/apple-icon.png`); Google asks for at least 112 by 112.
    logo: absolute(input.base, "/apple-icon.png"),
    ...(input.sameAs.length > 0 ? { sameAs: [...input.sameAs] } : {}),
  };
  const website: WebSite = {
    "@type": "WebSite",
    "@id": absolute(input.base, "/#website"),
    name: input.brandName,
    url: home,
    inLanguage: input.locale,
    publisher: { "@id": organizationId(input.base) },
  };
  return [node(organization), node(website)];
}

// ------------------------------------------------------------------------- breadcrumbs (AC-5)

export type BreadcrumbItem = { name: string; path: string };

/** The visible breadcrumb, item by item, with full URLs. */
export function breadcrumbJsonLd(base: URL, items: readonly BreadcrumbItem[]): JsonLdNode {
  const list: BreadcrumbList = {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(base, item.path),
    })),
  };
  return node(list);
}

// ------------------------------------------------------------------------------ trip (AC-2-4)

export type TripJsonLdInput = {
  base: URL;
  locale: AppLocale;
  /** `brand.name[locale]`: the offer's seller, Leal. */
  brandName: string;
  /** Storage path to public URL (`mediaUrl` on the page). */
  toUrl: (storagePath: string) => string;
  trip: {
    slug: string;
    title: string;
    title_ar: string | null;
    summary: string | null;
    summary_ar: string | null;
    price_per_person_piasters: number | null;
    extra_costs: readonly ExtraCost[];
    media: readonly MediaRow[];
    agency: { slug: string; name: string; name_ar: string | null };
    /** Spec 0035: a standard trip's live page, whose add-ons every traveler may have to buy. */
    page?: { en?: { addOns?: unknown } } | null;
  };
  /** The page's own `publicTripDepartures` read (booking cutoff applied), with each date's price. */
  departures: readonly { available: number; adultPiasters: number; departsAt?: string }[];
  /**
   * Spec 0022 AC-9: the trip's published reviews, the same numbers the page shows; null when it has
   * none or reviews are off. Only a trip with an offer (a `Product`) carries `aggregateRating`.
   */
  rating?: { average: number; count: number } | null;
  /** Spec 0039: today's rates, for activities priced in dollars or euros. */
  rates?: PriceRates;
};

/**
 * SEO and GEO plan §5: the offer is valid until the last open date with a free seat (Google may
 * hide a product snippet whose `priceValidUntil` has passed), as a Cairo calendar date; and how many
 * such dates an `AggregateOffer` covers. Dates without a time are left out.
 */
function openDates(departures: TripJsonLdInput["departures"]): {
  count: number;
  lastDay: string | null;
} {
  let count = 0;
  let last: number | null = null;
  for (const date of departures) {
    if (date.available <= 0) continue;
    count += 1;
    const at = date.departsAt ? Date.parse(date.departsAt) : Number.NaN;
    if (!Number.isNaN(at) && (last === null || at > last)) last = at;
  }
  const lastDay =
    last === null
      ? null
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: "Africa/Cairo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(last));
  return { count, lastDay };
}

/** Pounds with two decimals from integer piasters: 185000 → "1850.00". */
function pounds(piasters: number): string {
  return (piasters / 100).toFixed(2);
}

/**
 * The trip node (a `Product` and `TouristTrip` when it carries an offer, else `TouristTrip` alone),
 * a `VideoObject` for each video that has a poster, and, with an offer, Leal's own `Organization`
 * so the offer's `seller` reference resolves on this page too (slice review 0018 m1).
 */
export function tripJsonLd(input: TripJsonLdInput): JsonLdNode[] {
  const { trip, base, locale, toUrl } = input;
  const url = absolute(base, tripPath(trip.slug, locale));
  const text = tripText(trip, locale);
  const gallery = galleryOrder(trip.media);
  const photos = gallery
    .filter((item) => item.kind === "photo")
    .map((item) => toUrl(item.storage_path));

  // Rule 2 (owner, 2026-12-06): no price in search results that leaves out a required cost.
  // Spec 0024 AC-9: open dates' prices (the page's own numbers); an AggregateOffer when they differ.
  // Spec 0035 gap 3 (owner, 2026-12-31): activities every traveler pays for are in the price, at
  // their lower price for the low end and their higher one for the high end, as on the trip cards.
  const required = requiredPerTraveler(offeredAddOns(trip.page?.en?.addOns, null, input.rates));
  const dates = openPriceRange(input.departures);
  const range = dates ? { min: dates.min + required.low, max: dates.max + required.high } : null;
  const price =
    range?.min ??
    (trip.price_per_person_piasters === null
      ? null
      : trip.price_per_person_piasters + required.low);
  const offered = trip.price_per_person_piasters !== null && !hasMandatoryCosts(trip.extra_costs);
  const availability: ItemAvailability = range
    ? "https://schema.org/InStock"
    : "https://schema.org/OutOfStock";
  const sellerRef = { "@id": organizationId(base) };
  const open = openDates(input.departures);
  const validUntil = open.lastDay ? { priceValidUntil: open.lastDay } : {};
  const offer: Offer | AggregateOffer | null =
    !offered || price === null
      ? null
      : range && range.min !== range.max
        ? {
            "@type": "AggregateOffer",
            lowPrice: pounds(range.min),
            highPrice: pounds(range.max),
            offerCount: open.count,
            priceCurrency: "EGP",
            ...validUntil,
            availability,
            url,
            seller: sellerRef,
          }
        : {
            "@type": "Offer",
            price: pounds(price),
            priceCurrency: "EGP",
            ...validUntil,
            availability,
            url,
            seller: sellerRef,
          };

  const tripNode: TouristTrip = {
    "@type": "TouristTrip",
    "@id": `${url}#trip`,
    name: text.title.text,
    ...(text.summary ? { description: text.summary.text } : {}),
    url,
    ...(photos.length > 0 ? { image: photos } : {}),
    provider: {
      "@type": "Organization",
      name: agencyDisplayName({ name: trip.agency.name, nameAr: trip.agency.name_ar }, locale),
      url: absolute(base, localePath(locale, `/agencies/${trip.agency.slug}`)),
    },
    ...(offer ? { offers: offer } : {}),
  };

  const videos = gallery
    .filter((item) => item.kind === "video" && item.poster_path !== null)
    .map((item) => {
      const video: VideoObject = {
        "@type": "VideoObject",
        "@id": `${url}#video-${item.id}`,
        name: item.caption ?? text.title.text,
        description: text.summary?.text ?? text.title.text,
        thumbnailUrl: toUrl(item.poster_path!),
        contentUrl: toUrl(item.storage_path),
        uploadDate: item.created_at,
      };
      return node(video);
    });

  const rating = input.rating && input.rating.count > 0 ? input.rating : null;
  const main = offer
    ? {
        ...tripNode,
        "@type": ["Product", "TouristTrip"],
        ...(rating
          ? {
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: rating.average,
                reviewCount: rating.count,
                bestRating: 5,
                worstRating: 1,
              },
            }
          : {}),
      }
    : tripNode;
  const seller: Organization = {
    "@type": "Organization",
    "@id": organizationId(base),
    name: input.brandName,
    url: absolute(base, "/"),
  };
  return [node(main), ...videos, ...(offer ? [node(seller)] : [])];
}

// ------------------------------------------------------------------------------ agency (AC-6)

export type AgencyJsonLdInput = {
  base: URL;
  locale: AppLocale;
  toUrl: (storagePath: string) => string;
  agency: {
    slug: string;
    name: string;
    nameAr: string | null;
    logoPath: string | null;
    foundedYear: number | null;
  };
  /** The page's meta description (from the About text, else the template). */
  description: string;
};

/** The agency as an `Organization`: never an address, phone, email, website, or staff. */
export function agencyJsonLd(input: AgencyJsonLdInput): JsonLdNode {
  const { agency, base, locale } = input;
  const url = absolute(base, localePath(locale, `/agencies/${agency.slug}`));
  const name = agencyDisplayName(agency, locale);
  const otherName = name === agency.name ? agency.nameAr : agency.name;
  const organization: Organization = {
    "@type": "Organization",
    "@id": `${url}#organization`,
    name,
    ...(otherName ? { alternateName: otherName } : {}),
    url,
    ...(agency.logoPath ? { logo: input.toUrl(agency.logoPath) } : {}),
    description: input.description,
    ...(agency.foundedYear !== null ? { foundingDate: String(agency.foundedYear) } : {}),
  };
  return node(organization);
}
