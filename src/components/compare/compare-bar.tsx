"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useHydrated } from "@/components/ui/use-hydrated";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { compareHref } from "@/lib/compare/params";
import { formatNumber } from "@/lib/trips/format";
import { clearCompare, useCompareState } from "./compare-store";

// Spec 0008 AC-2, AC-3: the fixed comparison bar, mounted explicitly on the home page, /trips,
// destination, agency, and trip pages (never on /compare, checkout, payment, booking, or staff
// pages). It also holds the page's one polite status region for the "replaced" notice. On trip pages
// below 1024 pixels it stays hidden: `CompareReserveRow` adds one row to the Reserve bar instead.

const linkBase =
  "inline-flex min-h-11 items-center justify-center rounded-control px-4 text-body font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

function useCompareTexts() {
  const t = useTranslations("compare");
  const locale = useLocale() as AppLocale;
  const n = (value: number) => formatNumber(value, locale);
  return { t, n };
}

export function CompareBar({ variant = "page" }: { variant?: "page" | "trip" }) {
  const { t, n } = useCompareTexts();
  const hydrated = useHydrated();
  const { picks, notice } = useCompareState();
  const shown = hydrated && picks.length > 0;
  const bar = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(112);

  // AC-3: the spacer and the page's scroll padding follow the bar's real height (a wrapped notice
  // makes it taller), so the footer and a focused field are never under it.
  useEffect(() => {
    const element = bar.current;
    if (!shown || !element) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      const next = Math.ceil(element.getBoundingClientRect().height);
      setHeight(next);
      root.style.setProperty("--compare-bar-height", `${next}px`);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--compare-bar-height");
    };
  }, [shown]);
  const max = String(platform.compareMax);
  const noticeText = notice
    ? t("bar.replaced", { old: notice.old, added: notice.added, maxText: max })
    : "";
  const hideBelowLg = variant === "trip" ? "hidden lg:block" : "";

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {hydrated ? noticeText : ""}
      </div>
      {shown && (
        <>
          {/* Keeps the page end and the footer reachable above the fixed bar. */}
          <div aria-hidden="true" className={hideBelowLg} style={{ height }} />
          <section
            ref={bar}
            aria-label={t("bar.label")}
            className={`fixed inset-x-0 bottom-0 z-30 border-t border-ink-muted/20 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-bar ${hideBelowLg}`}
          >
            <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="text-body font-semibold text-ink">
                  {t("bar.picked", {
                    count: picks.length,
                    countText: n(picks.length),
                    maxText: max,
                  })}
                </p>
                <p
                  className="truncate text-small text-ink-muted max-[359px]:hidden"
                  lang="en"
                  dir="auto"
                >
                  {picks.map((pick) => pick.title).join(" · ")}
                </p>
                {notice && (
                  <p className="text-small text-ink-muted" aria-hidden="true">
                    {noticeText}
                  </p>
                )}
                {picks.length === 1 && (
                  <p className="text-small text-ink-muted">{t("bar.addOne")}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={clearCompare}
                  className={`${linkBase} text-primary hover:bg-primary/5`}
                >
                  {t("bar.clear")}
                </button>
                <CompareLink count={picks.length} slugs={picks.map((pick) => pick.slug)} />
              </div>
            </div>
          </section>
        </>
      )}
    </>
  );
}

/** "Compare (N)": a link with 2 or more picks; with 1 it is shown but disabled, never focusable. */
function CompareLink({ count, slugs }: { count: number; slugs: string[] }) {
  const { t, n } = useCompareTexts();
  const label = t("bar.open", { countText: n(count) });
  if (count < 2) {
    return (
      <a
        role="link"
        aria-disabled="true"
        className={`${linkBase} cursor-not-allowed bg-ink-muted/20 text-ink-muted`}
      >
        {label}
      </a>
    );
  }
  return (
    <Link
      href={compareHref(slugs)}
      className={`${linkBase} bg-primary text-surface hover:bg-primary/90`}
    >
      {label}
    </Link>
  );
}

/** Spec 0008 AC-3: the trip page's phone Reserve bar gains one slim "Compare (N)" row. */
export function CompareReserveRow() {
  const hydrated = useHydrated();
  const { picks } = useCompareState();
  if (!hydrated || picks.length === 0) return null;
  return (
    <div data-compare-row className="mx-auto mb-2 flex max-w-page justify-end">
      <CompareLink count={picks.length} slugs={picks.map((pick) => pick.slug)} />
    </div>
  );
}
