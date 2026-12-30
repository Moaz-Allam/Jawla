import { NextResponse } from "next/server";
import { cronAuthorized, cronSecret } from "@/lib/bookings/recheck";
import { emailWhatIsDue } from "@/lib/custom-trips/emails";
import { removeCustomOfferFiles } from "@/lib/media/server";

// Spec 0033: the hourly emails of custom trips (AC-22, AC-23), and the photos that left offers and that no
// page removed itself (AC-10). `private.custom_app_tick()` (pg_cron + pg_net, hourly) calls it with
// `Authorization: Bearer <CRON_SECRET>` and only when there is work. 401 for anyone else.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const emails = await emailWhatIsDue();
  await removeCustomOfferFiles();
  return NextResponse.json({ ok: true, emails }, { headers: NO_STORE });
}
