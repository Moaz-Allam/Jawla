"use client";

import { useTranslations } from "next-intl";
import { CheckIcon, PlusIcon } from "@/components/ui/icons";
import { useHydrated } from "@/components/ui/use-hydrated";
import { platform } from "@/config/platform";
import { toggleCompare, useCompareState } from "./compare-store";

// Spec 0008 AC-1, AC-2: "Compare" / "Added" on a trip card's cover or beside the trip page's Dates.
// Its accessible name stays "Compare: <title>" and `aria-pressed` says whether it is picked. Before
// hydration it only holds its space (invisible), so nothing shifts; without JavaScript it is absent.

export function CompareToggle({
  slug,
  title,
  tripId,
  source,
  className = "",
}: {
  slug: string;
  title: string;
  tripId: string;
  source: "card" | "trip_page";
  className?: string;
}) {
  const t = useTranslations("compare");
  const hydrated = useHydrated();
  const { picks, notice } = useCompareState();
  const picked = picks.some((pick) => pick.slug === slug);
  const onCover = source === "card";

  const look = onCover
    ? "min-h-11 rounded-full px-3 text-small shadow-card"
    : "min-h-11 rounded-control border px-4 text-body";
  const state = picked
    ? "border-primary bg-primary text-surface"
    : onCover
      ? "bg-surface/95 text-primary"
      : "border-ink-muted/40 bg-surface text-primary hover:bg-primary/5";

  const button = (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={t("toggle.name", { title })}
      disabled={!hydrated}
      onClick={() => toggleCompare({ slug, title }, { tripId, source })}
      className={`inline-flex items-center gap-1.5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${look} ${state} ${hydrated ? "" : "invisible"}`}
    >
      {picked ? (
        <CheckIcon className="size-4" aria-hidden="true" />
      ) : (
        <PlusIcon className="size-4" aria-hidden="true" />
      )}
      {picked ? t("toggle.added") : t("toggle.label")}
    </button>
  );

  if (onCover) return <div className={className}>{button}</div>;
  return (
    <div className={`flex flex-col items-end gap-1 ${className}`}>
      {button}
      {/* AC-2: on phones the replaced notice shows here (the bar is folded into the Reserve bar). */}
      {hydrated && notice && (
        <p className="max-w-xs text-end text-small text-ink-muted lg:hidden" aria-hidden="true">
          {t("bar.replaced", {
            old: notice.old,
            added: notice.added,
            maxText: String(platform.compareMax),
          })}
        </p>
      )}
    </div>
  );
}
