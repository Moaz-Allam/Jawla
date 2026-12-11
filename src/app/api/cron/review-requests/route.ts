import { NextResponse } from "next/server";
import { cronAuthorized, cronSecret } from "@/lib/bookings/recheck";
import { runReviewRequests } from "@/lib/reviews/requests";

// Spec 0022 AC-5: called hourly at minute 40 by `private.review_requests_tick()` (pg_cron + pg_net,
// only while reviews are on) with `Authorization: Bearer <CRON_SECRET>`. 401 for anyone else.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), cronSecret())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const summary = await runReviewRequests();
  return NextResponse.json(summary, { headers: NO_STORE });
}
