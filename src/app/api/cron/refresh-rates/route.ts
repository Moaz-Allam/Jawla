import { NextResponse } from "next/server";
import { cronAuthorized, cronSecret } from "@/lib/bookings/recheck";
import { refreshRates } from "@/lib/fx/rates";

// Spec 0005 slice 06b, AC-22: called hourly by `private.fx_refresh_tick()` (pg_cron + pg_net) with
// `Authorization: Bearer <CRON_SECRET>`. 401 for anyone else. Fetches the feed only when due.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const summary = await refreshRates();
  return NextResponse.json(summary, { headers: NO_STORE });
}
