"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/observability/analytics";

// Discovery analytics (spec 0005 AC-16): counts and codes only, never the search text or a price.
// Each fires once per normalized address (a re-render of the same page sends nothing again).

export function HomepageViewed({ locale }: { locale: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    track("homepage_viewed", { locale });
  }, [locale]);
  return null;
}

export type ListingEventProps = {
  /** The normalized query string of the page, used only to fire once per address. */
  addressKey: string;
  locale: string;
  destination: string | null;
  queryLength: number;
  hasPrice: boolean;
  durationCount: number;
  sort: string;
  resultCount: number;
  page: number;
};

export function ListingViewed(props: ListingEventProps) {
  const sentFor = useRef<string | null>(null);
  const {
    addressKey,
    locale,
    destination,
    queryLength,
    hasPrice,
    durationCount,
    sort,
    resultCount,
    page,
  } = props;

  useEffect(() => {
    if (page !== 1 || sentFor.current === addressKey) return;
    sentFor.current = addressKey;
    const where = destination ?? "none";
    if (queryLength > 0) {
      track("search_submitted", {
        query_length: queryLength,
        result_count: resultCount,
        locale,
        destination: where,
      });
    }
    if (hasPrice || durationCount > 0 || sort !== "newest") {
      track("filters_applied", {
        destination: where,
        has_price_filter: hasPrice,
        duration_count: durationCount,
        sort,
        result_count: resultCount,
      });
    }
  }, [
    addressKey,
    locale,
    destination,
    queryLength,
    hasPrice,
    durationCount,
    sort,
    resultCount,
    page,
  ]);

  return null;
}
