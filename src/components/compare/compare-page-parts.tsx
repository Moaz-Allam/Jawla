"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import { compareHref } from "@/lib/compare/params";
import { track } from "@/lib/observability/analytics";
import { removeCompare, useCompareState } from "./compare-store";

// Client pieces of /compare (spec 0008 AC-4 to AC-6, AC-8).

/** "Remove": the same page without this trip; it also leaves the stored picks before navigating. */
export function RemoveLink({
  slug,
  slugs,
  title,
  className = "",
}: {
  slug: string;
  slugs: string[];
  title: string;
  className?: string;
}) {
  const t = useTranslations("compare");
  return (
    <Link
      href={compareHref(slugs.filter((other) => other !== slug))}
      onClick={() => removeCompare([slug])}
      aria-label={t("removeLabel", { title })}
      className={className}
    >
      {t("remove")}
    </Link>
  );
}

/** Takes trips that are no longer available out of the stored picks (AC-4). */
export function CompareCleanup({ dropped }: { dropped: string[] }) {
  const key = dropped.join(",");
  useEffect(() => {
    if (key) removeCompare(key.split(","));
  }, [key]);
  return null;
}

/** `compare_viewed` once per distinct trip list per page view, with 2 or more trips (AC-8). */
export function CompareViewed({ tripIds, locale }: { tripIds: string[]; locale: string }) {
  const sent = useRef<string | null>(null);
  const key = tripIds.join(",");
  useEffect(() => {
    if (tripIds.length < 2 || sent.current === key) return;
    sent.current = key;
    track("compare_viewed", {
      trip_count: tripIds.length,
      trip_1: tripIds[0],
      trip_2: tripIds[1],
      trip_3: tripIds[2],
      locale,
    });
  }, [key, tripIds, locale]);
  return null;
}

/** "Compare your saved picks", built on the client when storage holds 2 or more picks (AC-4). */
export function SavedPicksLink({ className = "" }: { className?: string }) {
  const t = useTranslations("compare");
  const hydrated = useHydrated();
  const { picks } = useCompareState();
  if (!hydrated || picks.length < 2) return null;
  return (
    <Link href={compareHref(picks.map((pick) => pick.slug))} className={className}>
      {t("empty.saved")}
    </Link>
  );
}

/** Refreshes the page when the tab is shown again, so seats are never older than the last visit (AC-6). */
export function RefreshOnVisible() {
  const router = useRouter();
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);
  return null;
}
