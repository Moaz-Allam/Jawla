"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

// Vercel Web Analytics and Speed Insights (kept by the owner 2026-10-11), without query strings or
// fragments: booking links carry a view token (spec 0004 AC-28), checkout returns a session id, and
// neither belongs in a third party's reports. Page paths are enough for both tools.

function withoutQuery<Event extends { url: string }>(event: Event): Event {
  return { ...event, url: event.url.split(/[?#]/)[0] ?? event.url };
}

export function VercelInsights() {
  return (
    <>
      <Analytics beforeSend={withoutQuery} />
      <SpeedInsights beforeSend={withoutQuery} />
    </>
  );
}
