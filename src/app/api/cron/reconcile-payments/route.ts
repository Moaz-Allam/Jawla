import { NextResponse } from "next/server";
import { cronAuthorized, cronSecret, runRecheck } from "@/lib/bookings/recheck";

// Spec 0004 AC-30: called every 10 minutes by `private.reconcile_tick()` (pg_cron + pg_net) with
// `Authorization: Bearer <CRON_SECRET>`. 401 for anyone else.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const summary = await runRecheck();
  return NextResponse.json(summary, { headers: NO_STORE });
}
