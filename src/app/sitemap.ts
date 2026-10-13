import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { sitemapEntries } from "@/lib/discovery/seo";
import { siteUrl } from "@/lib/site";

// Spec 0005 AC-15: home, the listing, destinations with a visible trip, and every visible trip, in
// both languages with alternates. Built on every request from the same anonymous read as the pages,
// so a draft or a hidden trip never appears.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  return sitemapEntries(await loadVisibleTrips(), siteUrl());
}
