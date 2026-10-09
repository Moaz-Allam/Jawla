"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/observability/analytics";

/** AC-14: one `trip_viewed` per page open, with the trip id, slug, and page language only. */
export function TripViewed({
  tripId,
  slug,
  locale,
}: {
  tripId: string;
  slug: string;
  locale: string;
}) {
  const sent = useRef<string | null>(null);

  useEffect(() => {
    const key = `${tripId}:${locale}`;
    if (sent.current === key) return;
    sent.current = key;
    track("trip_viewed", { trip_id: tripId, trip_slug: slug, locale });
  }, [tripId, slug, locale]);

  return null;
}
