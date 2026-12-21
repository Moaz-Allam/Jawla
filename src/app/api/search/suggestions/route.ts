import { NextResponse } from "next/server";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { buildSuggestIndex } from "@/lib/discovery/suggestions";

// Search suggestions (owner 2026-12-21): the names of the visible destinations, trips, and agencies,
// read as an anonymous visitor (row level security decides what is in it). Served from the cache
// like the customer pages (Vercel CPU, owner 2026-12-17): rebuilt at most hourly, and at once by
// `revalidatePublicPages` after any staff change. The browser loads it once and matches locally.

export const dynamic = "force-static";
export const revalidate = 3600;

export async function GET() {
  const index = buildSuggestIndex(await loadVisibleTrips());
  return NextResponse.json(index);
}
