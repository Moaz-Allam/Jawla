import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { loadTripLastChanges, loadVisibleTrips } from "@/lib/discovery/queries";
import { sitemapEntries } from "@/lib/discovery/seo";
import { siteUrl } from "@/lib/site";

// Spec 0005 AC-15: home, the listing, destinations with a visible trip, and every visible trip, in
// both languages with alternates. Built on every request from the same anonymous read as the pages,
// so a draft or a hidden trip never appears. SEO and GEO plan §10: a trip's last changed date also
// moves when its dates, prices, or photos change (api.trip_last_changes), and its destination,
// agency, and the lists follow it.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [trips, changes] = await Promise.all([loadVisibleTrips(), loadTripLastChanges()]);
  return sitemapEntries(
    trips.map((trip) => ({ ...trip, updatedAt: latest(trip.updatedAt, changes.get(trip.id)) })),
    siteUrl(),
  );
}

/** The later of two instants; the trip's own time when the other is missing or unreadable. */
function latest(own: string, other: string | undefined): string {
  if (!other || Number.isNaN(Date.parse(other))) return own;
  return Date.parse(other) > Date.parse(own) ? other : own;
}
