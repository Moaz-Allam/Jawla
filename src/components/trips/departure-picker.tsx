"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { TurnstileWidget } from "@/components/checkout/turnstile-widget";
import { Button } from "@/components/ui/button";
import { CalendarIcon, ClockIcon, MinusIcon, PlusIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { startCheckout } from "@/lib/bookings/actions";
import { type ReserveError, reserveErrorMessage } from "@/lib/bookings/messages";
import { bookingTotal, childUnitPiasters } from "@/lib/bookings/pricing";
import { cheapestOpenDate, openPriceRange, openPricesDiffer } from "@/lib/departures/prices";
import { DATES_SHOWN_FIRST } from "@/lib/departures/booking-bar";
import { readPickerChoice, savePickerChoice } from "@/lib/departures/picker-memory";
import { maxTravelers, seatState } from "@/lib/departures/seats";
import { formatDepartureDay, formatDepartureTime } from "@/lib/departures/time";
import { anonymousId, track } from "@/lib/observability/analytics";
import { formatEgp, formatNumber } from "@/lib/trips/format";
import { platform } from "@/config/platform";

// Spec 0004 AC-7, AC-9, AC-11 to AC-13: the trip page's Dates section. Seat numbers come from the
// database (`api.trip_departures`) on page load and again when the tourist picks a date, changes
// travelers, or comes back to the tab; nothing here is trusted later (the hold checks again, rule 1).
// Spec 0019 AC-5: the numbers decide what can be picked (sold out, the traveler limit) but are never
// shown.
// The total is display only (rule 2). Times are always Egypt (Cairo) time. Reserve Now runs the
// Turnstile check, the server makes the hold, and the browser opens the checkout page.

/** Spec 0024: each date carries the prices it sells at (its own, else the trip's), in piasters. */
export type PickerDeparture = {
  id: string;
  departsAt: string;
  available: number;
  adultPiasters: number;
  childPiasters: number;
};

/** What the booking widget's sticky bar shows (spec 0013 round 4, AC-14). Display only. */
export type PickerSummary = {
  departure: PickerDeparture | null;
  travelers: number;
  totalPiasters: number | null;
};

type Props = {
  tripId: string;
  initialDepartures: PickerDeparture[];
  locale: AppLocale;
  adultPiasters: number | null;
  childPiasters: number | null;
  childMaxAge: number | null;
  /** Owner 2026-12-21: the trip's minimum age; without any child age the children row is gone. */
  minAge?: number | null;
  childrenAllowed?: boolean;
  /** Mandatory fees paid on site: English label and the formatted amount with its unit. */
  fees: { label: string; amount: string }[];
  /** False in the admin preview: no fetching, the numbers stay as rendered. */
  live: boolean;
  /** The Turnstile site key while booking is open; null keeps Reserve Now closed ("Booking opens soon"). */
  checkout: { siteKey: string } | null;
  /** Reports the chosen date, travelers, and total to the booking widget's sticky bar. */
  onSummary?: (summary: PickerSummary) => void;
  /** Extra classes for the foot (error, Reserve, hold line): sticky at the bottom of the phone sheet. */
  footClassName?: string;
};

const chip =
  "flex min-h-11 w-full flex-col items-start gap-0.5 rounded-field border px-3 py-2 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function DeparturePicker({
  tripId,
  initialDepartures,
  locale,
  adultPiasters,
  childPiasters,
  childMaxAge,
  minAge = null,
  childrenAllowed = true,
  fees,
  live,
  checkout,
  onSummary,
  footClassName = "",
}: Props) {
  const t = useTranslations("trip.dates");
  const tc = useTranslations("checkout");
  const router = useRouter();
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<ReserveError | null>(null);
  const [pending, startReserve] = useTransition();
  const [departures, setDepartures] = useState(initialDepartures);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!live) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(`/api/trips/${tripId}/departures`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) return;
      const body = (await response.json()) as { departures: PickerDeparture[] };
      setDepartures(body.departures);
    } catch {
      // Offline or aborted: keep the last numbers; the hold checks again anyway.
    }
  }, [live, tripId]);

  // The trip page is cached (owner 2026-12-17), so the dates it carries may be up to an hour old:
  // read live seats once on open, so a date that sold out since says so (spec 0004 AC-7).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch answers, from outside React (the seats API)
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      request.current?.abort();
    };
  }, [refresh]);

  // Owner 2026-12-21: the date and travelers chosen before a language switch or a reload come back
  // (this tab only). Read after the first render so the server's page and the browser's match.
  const restored = useRef(!live);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const choice = readPickerChoice(tripId);
    if (!choice) return;
    const index = initialDepartures.findIndex((departure) => departure.id === choice.departureId);
    /* eslint-disable react-hooks/set-state-in-effect -- a one time restore from sessionStorage, which the server render cannot read */
    if (index >= 0) {
      setSelectedId(choice.departureId);
      if (index >= DATES_SHOWN_FIRST) setShowAll(true);
    }
    setAdults(choice.adults);
    setChildren(childrenAllowed ? choice.children : 0);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [tripId, initialDepartures, childrenAllowed]);

  useEffect(() => {
    if (!restored.current || !live) return;
    savePickerChoice(tripId, { departureId: selectedId, adults, children });
  }, [live, tripId, selectedId, adults, children]);

  const selected = departures.find((departure) => departure.id === selectedId) ?? null;
  // The chosen date vanished or sold out after a refresh.
  const selectionGone =
    selectedId !== null && (selected === null || seatState(selected.available).kind === "sold_out");
  const active = selectionGone ? null : selected;

  // Spec 0024 AC-6: the chosen date's prices; before a choice, the lowest open date's (the "From"
  // price), else the trip's.
  const priced = active ?? cheapestOpenDate(departures);
  const unit =
    priced !== null
      ? { adultPiasters: priced.adultPiasters, childPiasters: priced.childPiasters }
      : adultPiasters === null
        ? null
        : { adultPiasters, childPiasters };
  // A total before a date is chosen reads "From" while open dates' prices differ.
  const fromPrice = active === null && openPricesDiffer(departures);
  // Each date chip shows its adult price while open dates' adult prices differ (AC-6).
  const openRange = openPriceRange(departures);
  const datePrices = openRange !== null && openRange.min !== openRange.max;

  const travelers = adults + children;
  const limit = active ? maxTravelers(active.available) : platform.maxTravelersPerBooking;
  const atLimit = travelers >= limit;
  const overLimit = travelers > limit;
  const totalPiasters = unit === null ? null : bookingTotal(adults, children, unit);

  useEffect(() => {
    onSummary?.({ departure: active, travelers, totalPiasters });
  }, [onSummary, active, travelers, totalPiasters]);

  function choose(id: string) {
    setSelectedId(id);
    setError(null);
    void refresh();
  }

  function change(setter: (value: number) => void, value: number) {
    setter(value);
    setError(null);
    void refresh();
  }

  const bookingOpen = live && checkout !== null;
  const canReserve = bookingOpen && active !== null && !overLimit && token !== "" && !pending;

  function reserve() {
    if (!active || !canReserve) return;
    const departureId = active.id;
    setError(null);
    startReserve(async () => {
      let result: Awaited<ReturnType<typeof startCheckout>>;
      try {
        result = await startCheckout({
          departureId,
          adults,
          children,
          turnstileToken: token,
          locale,
          analyticsId: anonymousId(),
        });
      } catch {
        result = { ok: false, code: "unexpected" };
      }
      if (result.ok) {
        track("checkout_started", {
          booking_reference: result.data.reference,
          trip_id: tripId,
          departure_id: departureId,
          adults,
          children,
        });
        router.push(`/checkout/${result.data.reference}`);
        return;
      }
      // A Turnstile token works once: get a fresh one for the next try.
      setResetKey((key) => key + 1);
      setError(result);
      void refresh();
    });
  }

  if (departures.length === 0) {
    return (
      <div className="flex flex-col gap-2 rounded-card bg-muted p-5">
        <p className="flex items-center gap-3 text-body font-semibold text-ink">
          <CalendarIcon className="size-6 text-primary" />
          {t("none")}
        </p>
        <p className="text-small text-ink-muted">{t("noneBody")}</p>
      </div>
    );
  }

  const adultsLabel = t("adults");
  const childrenLabel = t("children");
  // Owner (2026-12-10, third round): no price block in the booking card, so each travelers row
  // carries its price per person (rule 2: the child price stays visible), after its age range.
  const each = (piasters: number) =>
    t(fromPrice ? "priceEachFrom" : "priceEach", { price: formatEgp(piasters, locale) });
  const hintOf = (age: string | undefined, piasters: number | null) =>
    [age, piasters === null ? undefined : each(piasters)].filter(Boolean).join(" · ") || undefined;
  const adultHint = hintOf(
    childMaxAge !== null ? t("adultsHint", { age: childMaxAge + 1 }) : undefined,
    unit?.adultPiasters ?? null,
  );
  const childHint = hintOf(
    childMaxAge !== null ? t("childrenHint", { age: childMaxAge }) : undefined,
    unit === null ? null : childUnitPiasters(unit),
  );

  const shown = showAll ? departures : departures.slice(0, DATES_SHOWN_FIRST);
  const hidden = departures.length - shown.length;

  return (
    <div className="flex flex-col gap-5 bg-muted p-5">
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="text-body font-semibold text-ink">{t("chooseDate")}</legend>
        <p className="-mt-1 flex items-center gap-1.5 text-small text-ink-muted">
          <ClockIcon className="size-4" />
          {t("egyptTime")}
        </p>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
          {shown.map((departure) => {
            const state = seatState(departure.available);
            const isSelected = departure.id === selectedId && !selectionGone;
            return (
              <li key={departure.id} className="flex">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  disabled={state.kind === "sold_out"}
                  onClick={() => choose(departure.id)}
                  className={`${chip} ${
                    isSelected
                      ? "border-primary bg-primary text-surface"
                      : state.kind === "sold_out"
                        ? "cursor-not-allowed border-ink-muted/20 bg-muted text-ink-muted"
                        : "border-ink-muted/30 bg-surface text-ink hover:border-primary"
                  }`}
                >
                  <time dateTime={departure.departsAt} className="flex flex-col">
                    <span className="text-small font-semibold">
                      {formatDepartureDay(departure.departsAt, locale)}
                    </span>
                    <span className="text-small" dir="ltr">
                      {formatDepartureTime(departure.departsAt, locale)}
                    </span>
                  </time>
                  {/* Spec 0024 AC-6: each date's price while dates' prices differ. */}
                  {datePrices && (
                    <span className="text-small font-semibold" dir="ltr">
                      {formatEgp(departure.adultPiasters, locale)}
                    </span>
                  )}
                  {/* Spec 0019 AC-5 (owner 2026-12-10): never a seat count; a full date says so. */}
                  {state.kind === "sold_out" && (
                    <span className="text-small text-ink-muted">{t("soldOut")}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("showMore", { count: hidden, dates: formatNumber(hidden, locale) })}
          </button>
        )}
        {selectionGone && !error && (
          <p role="status" className="text-small font-semibold text-danger">
            {t("selectedGone")}
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-body font-semibold text-ink">{t("travelers")}</legend>
        <Stepper
          id="adults"
          label={adultsLabel}
          hint={adultHint}
          value={adults}
          locale={locale}
          canDecrease={adults > 1}
          canIncrease={!atLimit}
          decreaseLabel={t("fewer", { type: adultsLabel })}
          increaseLabel={t("more", { type: adultsLabel })}
          onChange={(value) => change(setAdults, value)}
        />
        {childrenAllowed ? (
          <Stepper
            id="children"
            label={childrenLabel}
            hint={childHint}
            value={children}
            locale={locale}
            canDecrease={children > 0}
            canIncrease={!atLimit}
            decreaseLabel={t("fewer", { type: childrenLabel })}
            increaseLabel={t("more", { type: childrenLabel })}
            onChange={(value) => change(setChildren, value)}
          />
        ) : (
          minAge !== null && (
            <p className="text-small text-ink-muted">
              {t("childrenNotAllowed", { age: formatNumber(minAge, locale) })}
            </p>
          )
        )}
        {atLimit && (
          <p
            role="status"
            className={`text-small ${overLimit ? "font-semibold text-danger" : "text-ink-muted"}`}
          >
            {limit < platform.maxTravelersPerBooking
              ? t("noMoreSeats")
              : t("maxTravelers", { max: formatNumber(limit, locale) })}
          </p>
        )}
      </fieldset>

      {bookingOpen && checkout && active && (
        // Above the sheet's foot on phones; right under the Reserve box from lg, next to its hint.
        <div className="lg:order-[-9998]">
          <TurnstileWidget
            siteKey={checkout.siteKey}
            action="reserve"
            locale={locale}
            onToken={setToken}
            resetKey={resetKey}
          />
        </div>
      )}

      {/* Spec 0019 AC-8 (owner 2026-12-10): the Reserve box, one light blue box with the total on
          the start side and Reserve Now in the primary colour on the end side, the fees, error, and
          hint under it. At the top of the booking card from lg (visual order only: the tab order
          stays dates, travelers, Reserve); the sticky foot of the phone sheet. The bot check sits
          outside the box (above it on phones, under it from lg), so the box never jumps. */}
      <div className={`flex flex-col gap-3 bg-muted lg:order-first ${footClassName}`}>
        <div className="flex items-center justify-between gap-4 rounded-card bg-sky p-4">
          <div className="flex min-w-0 flex-col" aria-live="polite">
            {totalPiasters !== null && (
              <>
                <span className="text-small text-ink-muted">
                  {t(fromPrice ? "totalFrom" : "total")}
                </span>
                <span
                  className="font-display text-h3 font-semibold tracking-display text-ink"
                  dir="ltr"
                >
                  {formatEgp(totalPiasters, locale)}
                </span>
                <span className="text-small text-ink-muted">
                  {t("totalFor", { count: travelers, travelers: formatNumber(travelers, locale) })}
                </span>
              </>
            )}
          </div>
          <Button
            variant="primary"
            // Owner 2026-12-05: a tall Reserve button.
            className="min-h-14 shrink-0 px-6 py-4 text-lead"
            disabled={!canReserve}
            pending={pending}
            pendingLabel={t("reserving")}
            onClick={reserve}
          >
            {t("reserve")}
          </Button>
        </div>
        {totalPiasters !== null &&
          fees.map((fee) => (
            <p key={fee.label} className="text-small text-ink-muted">
              {t.rich("feesOnSite", {
                amount: fee.amount,
                label: fee.label,
                name: (chunks) => (
                  <span lang="en" dir="auto">
                    {chunks}
                  </span>
                ),
              })}
            </p>
          ))}
        {error && <Notice tone="error">{reserveErrorMessage(tc, error, locale)}</Notice>}
        <p className="text-small text-ink-muted">
          {!bookingOpen
            ? t("hint")
            : !active
              ? t("pickDate")
              : token === "" && !pending
                ? t("checkingBrowser")
                : t("holdHint", {
                    count: platform.holdTtlMinutes,
                    minutes: formatNumber(platform.holdTtlMinutes, locale),
                  })}
        </p>
      </div>
    </div>
  );
}

function Stepper({
  id,
  label,
  hint,
  value,
  locale,
  canDecrease,
  canIncrease,
  decreaseLabel,
  increaseLabel,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  locale: AppLocale;
  canDecrease: boolean;
  canIncrease: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (value: number) => void;
}) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-full border border-primary text-primary transition-colors hover:bg-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-ink-muted/30 disabled:text-ink-muted/50 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center justify-between gap-4 rounded-card bg-surface px-4 py-2">
      <div className="flex flex-col">
        <span id={`${id}-label`} className="text-body font-semibold text-ink">
          {label}
        </span>
        {hint && <span className="text-small text-ink-muted">{hint}</span>}
      </div>
      <div className="flex items-center gap-3" role="group" aria-labelledby={`${id}-label`}>
        <button
          type="button"
          className={button}
          disabled={!canDecrease}
          aria-label={decreaseLabel}
          onClick={() => onChange(value - 1)}
        >
          <MinusIcon />
        </button>
        <output
          aria-live="polite"
          className="min-w-6 text-center text-body font-semibold text-ink tabular-nums"
        >
          {formatNumber(value, locale)}
        </output>
        <button
          type="button"
          className={button}
          disabled={!canIncrease}
          aria-label={increaseLabel}
          onClick={() => onChange(value + 1)}
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}
