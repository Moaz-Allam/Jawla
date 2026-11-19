"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/observability/analytics";

/**
 * Spec 0006 AC-13: one `agency_viewed` per profile page load, with the page language and the agency
 * slug only: no personal data, no search text. A filter submit is a new page load and sends it again.
 */
export function AgencyViewed({ slug, locale }: { slug: string; locale: string }) {
  const sent = useRef<string | null>(null);

  useEffect(() => {
    const key = `${slug}:${locale}`;
    if (sent.current === key) return;
    sent.current = key;
    track("agency_viewed", { agency_slug: slug, locale });
  }, [slug, locale]);

  return null;
}
