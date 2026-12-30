import { NextResponse } from "next/server";
import { cronAuthorized, cronSecret } from "@/lib/bookings/recheck";
import { removeCustomOfferFiles } from "@/lib/media/server";

// Spec 0033 AC-10: deletes the photos that left custom trip offers and that no page removed itself.
// `private.custom_media_tick()` (pg_cron + pg_net, hourly) calls it with `Authorization: Bearer <CRON_SECRET>`
// and only when such files exist. 401 for anyone else.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  await removeCustomOfferFiles();
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
