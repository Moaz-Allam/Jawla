"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { CompareReserveRow } from "@/components/compare/compare-bar";
import { buttonClasses } from "@/components/ui/button";
import { CloseIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import { BOOKING_BAR_LABEL, bookingBarState } from "@/lib/departures/booking-bar";
import { formatDepartureDay, formatDepartureTime } from "@/lib/departures/time";
import { formatEgp, formatNumber } from "@/lib/trips/format";
import { DeparturePicker, type PickerDeparture, type PickerSummary } from "./departure-picker";

// Spec 0013 round 4, AC-14 to AC-16: the trip page's one booking widget. It renders the
// DeparturePicker exactly once. Phones: the picker lives in a bottom sheet (a native modal dialog,
// which gives the focus trap, Escape, and the top layer), opened by the sticky bar's single button.
// From `lg` the same dialog shows inline inside the sticky right card (CSS `lg:block`, and the `open`
// attribute set directly so no focus moves on load). Nothing here reserves except the picker's own
// Reserve button. The admin preview renders the picker inline with no dialog.

const LG = "(min-width: 64rem)";

type PickerProps = {
  tripId: string;
  initialDepartures: PickerDeparture[];
  adultPiasters: number | null;
  childPiasters: number | null;
  childMaxAge: number | null;
  /** Owner 2026-12-21: the trip's minimum age, and whether any child can join. */
  minAge: number | null;
  childrenAllowed: boolean;
  fees: { label: string; amount: string }[];
  checkout: { siteKey: string } | null;
};

export function BookingWidget({
  locale,
  preview,
  picker,
  priceSlot,
}: {
  locale: AppLocale;
  preview: boolean;
  picker: PickerProps;
  /** The phone bar's resting content (price per person, estimate, fees link), rendered on the server. */
  priceSlot: ReactNode;
}) {
  const t = useTranslations("trip.booking");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [summary, setSummary] = useState<PickerSummary>({
    departure: null,
    travelers: 1,
    totalPiasters: null,
  });

  const hasDepartures = picker.initialDepartures.length > 0;
  const state = bookingBarState({
    departures: picker.initialDepartures.length,
    dateChosen: summary.departure !== null,
  });

  const openSheet = useCallback(() => {
    const dialog = dialogRef.current;
    if (preview || !dialog || window.matchMedia(LG).matches) {
      document.getElementById("dates")?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (dialog.hasAttribute("open")) dialog.removeAttribute("open");
    dialog.showModal();
    headingRef.current?.focus();
  }, [preview]);

  const closeSheet = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.matches(":modal")) dialog.close();
  }, []);

  // Desktop shows the dialog inline as an open, non modal region; crossing the breakpoint while the
  // sheet is open closes the modal (AC-15).
  useEffect(() => {
    if (preview) return;
    const query = window.matchMedia(LG);
    const sync = () => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (query.matches) {
        if (dialog.matches(":modal")) dialog.close();
        dialog.setAttribute("open", "");
      } else if (dialog.hasAttribute("open") && !dialog.matches(":modal")) {
        dialog.removeAttribute("open");
      }
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, [preview]);

  // Links to `/trips/<slug>#dates` (checkout "choose another date", the booking page) open the sheet.
  useEffect(() => {
    if (!hasDepartures) return;
    const onHash = () => {
      if (window.location.hash !== "#dates") return;
      // Phones: the anchor jump lands at the foot of the page, behind the sheet. Go back to the top so
      // closing the sheet shows the trip, and drop the hash so the next #dates link opens it again.
      if (!window.matchMedia(LG).matches) {
        window.scrollTo({ top: 0 });
        history.replaceState(history.state, "", window.location.pathname + window.location.search);
      }
      openSheet();
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [hasDepartures, openSheet]);

  const chosen = summary.departure;
  const travelersText = t("travelersCount", {
    count: summary.travelers,
    travelers: formatNumber(summary.travelers, locale),
  });

  const pickerElement = (
    <DeparturePicker
      tripId={picker.tripId}
      initialDepartures={picker.initialDepartures}
      locale={locale}
      adultPiasters={picker.adultPiasters}
      childPiasters={picker.childPiasters}
      childMaxAge={picker.childMaxAge}
      minAge={picker.minAge}
      childrenAllowed={picker.childrenAllowed}
      fees={picker.fees}
      live={!preview}
      checkout={preview ? null : picker.checkout}
      onSummary={setSummary}
      footClassName={
        preview
          ? ""
          : "max-lg:sticky max-lg:bottom-0 max-lg:-mx-5 max-lg:-mb-5 max-lg:px-5 max-lg:pt-3 max-lg:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      }
    />
  );

  return (
    <div id="dates" className="scroll-mt-24">
      {preview ? (
        <div className="overflow-hidden rounded-card">{pickerElement}</div>
      ) : (
        <dialog
          ref={dialogRef}
          aria-labelledby="booking-sheet-title"
          className="booking-sheet m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-card border-0 bg-muted p-0 text-ink backdrop:bg-ink/50 lg:static lg:m-0 lg:block lg:max-h-none lg:overflow-visible lg:rounded-none lg:bg-transparent"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeSheet();
          }}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-muted px-5 pt-5 pb-1 lg:hidden">
            <h2
              id="booking-sheet-title"
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-h3 font-semibold tracking-display text-ink focus:outline-none"
            >
              {t("sheetTitle")}
            </h2>
            <button
              type="button"
              onClick={closeSheet}
              aria-label={t("close")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <CloseIcon className="size-5" />
            </button>
          </div>
          {pickerElement}
        </dialog>
      )}

      {/* Phones: the sticky bar. One button, never a Reserve (AC-14). Spec 0019 AC-8: the Reserve
          box's look, light blue with the price on the start side and a primary button on the end. */}
      <div
        className={`${preview ? "sticky" : "fixed inset-x-0"} bottom-0 z-20 border-t border-ink-muted/20 bg-sky px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-bar lg:hidden`}
      >
        {!preview && <CompareReserveRow />}
        <div className="mx-auto flex max-w-page items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col" aria-live="polite">
            {chosen ? (
              <>
                <p className="text-small text-ink-muted">
                  <span>{formatDepartureDay(chosen.departsAt, locale)}</span>{" "}
                  <span dir="ltr">{formatDepartureTime(chosen.departsAt, locale)}</span>
                  <span aria-hidden="true"> · </span>
                  {travelersText}
                </p>
                {summary.totalPiasters !== null && (
                  <p className="text-body font-bold text-ink" dir="ltr">
                    {formatEgp(summary.totalPiasters, locale)}
                  </p>
                )}
              </>
            ) : (
              priceSlot
            )}
          </div>
          <button
            type="button"
            disabled={state === "none"}
            onClick={openSheet}
            className={buttonClasses("primary", "shrink-0")}
          >
            {t(BOOKING_BAR_LABEL[state])}
          </button>
        </div>
      </div>
    </div>
  );
}
