import { NextResponse } from "next/server";
import { z } from "zod";
import { publicTripDepartures } from "@/lib/departures/queries";
import { createPublicClient } from "@/lib/supabase/public";

// Spec 0004 AC-7: the trip page fetches fresh seat counts here when a tourist picks a date, changes
// travelers, or comes back to the tab. Read as an anonymous visitor; never cached.

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_request: Request, context: { params: Promise<{ tripId: string }> }) {
  const tripId = z.uuid().safeParse((await context.params).tripId);
  if (!tripId.success)
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });

  // Anon RLS shows only published trips of active agencies.
  const { data: trip, error } = await createPublicClient()
    .from("trips")
    .select("id")
    .eq("id", tripId.data)
    .maybeSingle();
  if (error) throw new Error(`Reading the trip failed (${error.code ?? "unknown"}).`);
  if (!trip) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });

  const departures = await publicTripDepartures(tripId.data);
  return NextResponse.json({ departures }, { headers: NO_STORE });
}
