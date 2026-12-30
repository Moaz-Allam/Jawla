"use client";

import { useId, useState } from "react";
import { PlusIcon } from "@/components/ui/icons";
import { cairoToday, formatTripDate } from "@/lib/departures/time";
import { formatNumber } from "@/lib/trips/format";
import type { PlannedDate } from "@/lib/trips/standard/answers";
import { LIMITS } from "@/lib/trips/standard/lists";
import { datesTakeChildPrices } from "@/lib/trips/standard/questions";
import { useTripForm } from "./context";
import { NumberInput, questionClass } from "./controls";

/**
 * Spec 0034 (owner 2026-12-30: "put it in the pricing section"): the trip's dates and each date's own
 * price, in the Pricing step. A live trip shows its dates box here (`datesPanel`, the same box as
 * before); a trip that is not live yet plans its dates, which go on sale when it is published.
 */
export function DatesField() {
  const { answers, set, w, locale, datesPanel } = useTripForm();
  const id = useId();
  const [day, setDay] = useState("");
  const dates = answers.dates ?? [];
  const childPrices = datesTakeChildPrices(answers);
  const today = cairoToday();
  const full = dates.length >= LIMITS.plannedDates;

  const heading = (
    <div className="flex flex-col gap-1">
      <h3 id="question-dates" className={questionClass}>
        {w("questions.dates.ask")}
      </h3>
      <p className="text-small text-ink-muted">{w("questions.dates.why")}</p>
    </div>
  );
  if (datesPanel) {
    return (
      <section aria-labelledby="question-dates" className="flex flex-col gap-4">
        {heading}
        <p className="text-small font-semibold text-ink">{w("form.datesLive")}</p>
        {datesPanel}
      </section>
    );
  }

  const save = (next: PlannedDate[]) =>
    set(
      "dates",
      next.length > 0 ? [...next].sort((x, y) => x.day.localeCompare(y.day)) : undefined,
    );
  const change = (at: string, next: PlannedDate) =>
    save(dates.map((item) => (item.day === at ? next : item)));
  const price = (item: PlannedDate, key: "price" | "childPrice", value: number | undefined) => {
    const next = { ...item };
    if (value === undefined) delete next[key];
    else next[key] = value;
    change(item.day, next);
  };
  const add = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) return;
    if (dates.some((item) => item.day === day)) return;
    save([...dates, { day }]);
    setDay("");
  };

  return (
    <section aria-labelledby="question-dates" className="flex flex-col gap-4">
      {heading}
      {dates.length === 0 && <p className="text-body text-ink">{w("form.datesNone")}</p>}
      <ul className="flex flex-col gap-4">
        {dates.map((item) => {
          const name = formatTripDate(item.day, locale);
          return (
            <li
              key={item.day}
              className="flex flex-col gap-4 rounded-card border border-ink-muted/25 bg-bg p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-bold text-primary">{name}</p>
                <button
                  type="button"
                  onClick={() => save(dates.filter((other) => other.day !== item.day))}
                  className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-danger hover:bg-danger/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                >
                  {w("form.datesRemove", { date: name })}
                </button>
              </div>
              <NumberInput
                small
                label={w("form.datesPrice")}
                hint={w("form.datesEmptyHint")}
                unit={w("form.unitEgp")}
                value={item.price}
                range={LIMITS.egp}
                onChange={(value) => price(item, "price", value)}
              />
              {/* Kept in view while a child price is set, so a clash about it can always be fixed. */}
              {(childPrices || item.childPrice !== undefined) && (
                <NumberInput
                  small
                  label={w("form.datesChildPrice")}
                  hint={w("form.datesEmptyHint")}
                  unit={w("form.unitEgp")}
                  value={item.childPrice}
                  range={LIMITS.egp}
                  onChange={(value) => price(item, "childPrice", value)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {full ? (
        <p className="text-small text-ink-muted" role="status">
          {w("form.datesFull", { max: formatNumber(LIMITS.plannedDates, locale) })}
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label htmlFor={id} className="flex flex-col gap-1 text-small font-semibold text-ink">
            {w("form.datesDay")}
            <input
              id={id}
              type="date"
              min={today}
              value={day}
              onChange={(event) => setDay(event.target.value)}
              className="min-h-11 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
          </label>
          <button
            type="button"
            onClick={add}
            disabled={day === "" || day < today}
            className="inline-flex min-h-11 items-center gap-2 rounded-control border border-dashed border-primary/60 bg-surface px-3.5 text-body font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
          >
            <PlusIcon className="size-4" />
            {w("form.datesAdd")}
          </button>
        </div>
      )}
    </section>
  );
}
