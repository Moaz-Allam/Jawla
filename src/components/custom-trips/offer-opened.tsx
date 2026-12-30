"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/observability/analytics";

/** Counts an offer that was opened (spec 0033): how many there are to compare, never which one. */
export function OfferOpened({
  offers,
  changed,
  locale,
}: {
  offers: number;
  changed: boolean;
  locale: string;
}) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    track("custom_offer_opened", { offers, changed, locale });
  }, [offers, changed, locale]);
  return null;
}
