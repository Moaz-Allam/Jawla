"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { formatNumber, localeTag } from "@/lib/trips/format";
import type { Doing, Stop } from "@/lib/trips/standard/answers";
import { withMain } from "@/lib/trips/standard/edit";
import { COSTS, LIMITS, TICKETS } from "@/lib/trips/standard/lists";
import { stopGaps } from "@/lib/trips/standard/questions";
import { dayLoads, plannedStops } from "@/lib/trips/standard/times";
import { useLabel, useMinutesText, useTripForm } from "./context";
import { DurationInput, NumberInput, PickOne, PickSeveral, questionClass } from "./controls";
import { MissingItem } from "./missing-item";

/** The plan: tap a place to add it, then its follow ups open under it. */
export function StopsField() {
  const { answers, set, options, w, locale } = useTripForm();
  const label = useLabel();
  const minutesText = useMinutesText();
  const stops = answers.stops ?? [];
  const overnight = answers.length === "overnight";
  const chosen = new Set(stops.map((stop) => stop.place));
  // A trip has one destination; an offer may stop in every place its request allows (spec 0033).
  const { offer } = options;
  const groups = options.destinations
    .filter(({ slug }) => (offer ? offer.places.includes(slug) : slug === answers.destination))
    .map((destination) => ({
      slug: destination.slug,
      name: (locale === "ar" ? destination.nameAr : null) ?? destination.name,
      left: options.places.filter(
        (place) =>
          place.destination === destination.slug &&
          !place.off &&
          (overnight || !chosen.has(place.code)),
      ),
    }))
    .filter((group) => group.left.length > 0);
  // Leal switched off the last stop of a place the traveler named: nobody can finish the offer.
  const unlisted = new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(
    options.destinations
      .filter(({ slug }) => offer?.named.includes(slug))
      .filter(({ slug }) => !options.places.some((item) => item.destination === slug && !item.off))
      .map((item) => (locale === "ar" ? item.nameAr : null) ?? item.name),
  );
  const planning = new Set(stops.flatMap((stop) => stop.doing.map((item) => item.id)));
  const wanted = (offer?.wanted ?? []).filter((code) => !planning.has(code));
  const wantedNames = new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(
    wanted.map((code) => label(options.activities.find((item) => item.code === code)) || code),
  );
  /** The new stop starts with what the traveler asked for and this place offers. */
  const add = (code: string) => {
    const place = options.places.find((item) => item.code === code);
    const doing = wanted
      .filter((id) => place?.do.includes(id))
      .flatMap((id) => options.activities.find((item) => item.code === id && !item.off) ?? [])
      .slice(0, LIMITS.doing)
      .map((item): Doing => (item.free ? { id: item.code, cost: "included" } : { id: item.code }));
    set("stops", [...stops, { place: code, doing }]);
  };
  const planned = plannedStops(answers);
  const before = (index: number) => {
    const at = planned.findIndex((item) => item.index === index);
    return planned[at]?.first ? null : (planned[at - 1]?.stop.place ?? null);
  };
  const day = overnight ? undefined : dayLoads(answers)[0];

  const update = (index: number, stop: Stop) =>
    set(
      "stops",
      stops.map((item, at) => (at === index ? stop : item)),
    );
  const move = (index: number, by: -1 | 1) => {
    const order = [...stops];
    const [stop] = order.splice(index, 1);
    order.splice(index + by, 0, stop!);
    set("stops", order);
  };

  return (
    <section aria-labelledby="question-stops" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="question-stops" className={questionClass}>
          {w("questions.stops.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.stops.why")}</p>
      </div>
      {!answers.destination && !offer ? (
        <p className="text-body text-ink">{w("form.pickDestinationFirst")}</p>
      ) : (
        <>
          {stops.length > 0 && (
            <ol className="flex flex-col gap-4">
              {stops.map((stop, index) => (
                <StopCard
                  key={`${stop.place}-${index}`}
                  stop={stop}
                  index={index}
                  from={before(index)}
                  last={index === stops.length - 1}
                  onChange={(next) => update(index, next)}
                  onMain={() => set("stops", withMain(stops, index))}
                  onMove={(by) => move(index, by)}
                  onRemove={() =>
                    set(
                      "stops",
                      stops.filter((_, at) => at !== index),
                    )
                  }
                />
              ))}
            </ol>
          )}
          {day && stops.length > 0 && (
            <p
              className={`text-small font-semibold ${day.used > day.available ? "text-danger" : "text-ink"}`}
              aria-live="polite"
            >
              {w("form.timeUsed", {
                used: minutesText(day.used),
                total: minutesText(day.available),
              })}
            </p>
          )}
          {stops.length < LIMITS.stops && groups.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-small font-semibold text-ink">{w("form.stopsLeft")}</p>
              {groups.map((group) => (
                <div key={group.slug} className="flex flex-col gap-2">
                  {groups.length > 1 && <p className="text-small text-ink-muted">{group.name}</p>}
                  <ul className="flex flex-wrap gap-2.5">
                    {group.left.map((place) => (
                      <li key={place.code}>
                        <button
                          type="button"
                          onClick={() => add(place.code)}
                          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-dashed border-primary/60 bg-surface px-3.5 text-body font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          <PlusIcon className="size-4" />
                          {label(place)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {wanted.length > 0 && (
            <Notice tone="info">{w("offer.wanted", { items: wantedNames })}</Notice>
          )}
          {unlisted && <Notice tone="error">{w("offer.unlisted", { places: unlisted })}</Notice>}
          <MissingItem kind="place" />
        </>
      )}
    </section>
  );
}

function StopCard({
  stop,
  index,
  from,
  last,
  onChange,
  onMain,
  onMove,
  onRemove,
}: {
  stop: Stop;
  index: number;
  /** The place before it on the same day; null for the first stop of a day. */
  from: string | null;
  last: boolean;
  onChange: (stop: Stop) => void;
  onMain: () => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const label = useLabel();
  const place = options.places.find((item) => item.code === stop.place);
  const name = label(place);
  const overnight = answers.length === "overnight";
  // What the place offers, and what is ticked although it does not any more, so it can be unticked.
  const here = (place?.do ?? []).filter(
    (code) => !options.activities.find((item) => item.code === code)?.off,
  );
  const gone = stop.doing.map((item) => item.id).filter((code) => !here.includes(code));
  const activityLabel = (code: string) =>
    label(options.activities.find((item) => item.code === code)) || code;
  const full = stop.doing.length >= LIMITS.doing;
  const open = stopGaps(stop, answers, from === null).length;
  const iconButton =
    "inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";

  const toggle = (id: string) => {
    if (stop.doing.some((item) => item.id === id)) {
      onChange({ ...stop, doing: stop.doing.filter((item) => item.id !== id) });
    } else if (!full) {
      // Looking and walking are free; for the rest the agency says if the price has it.
      const free = options.activities.find((item) => item.code === id)?.free;
      onChange({ ...stop, doing: [...stop.doing, free ? { id, cost: "included" } : { id }] });
    }
  };
  const price = (id: string, next: Doing) =>
    onChange({ ...stop, doing: stop.doing.map((item) => (item.id === id ? next : item)) });

  return (
    <li className="flex flex-col gap-5 rounded-card border border-ink-muted/25 bg-bg p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body font-bold text-primary">
          {w("form.stopTitle", { n: formatNumber(index + 1, locale), place: name })}
          {open > 0 && (
            <span className="ms-2 text-small font-semibold text-danger">
              {w("form.openHere", { count: open, n: formatNumber(open, locale) })}
            </span>
          )}
        </h4>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            aria-label={w("form.moveUp", { place: name })}
            onClick={() => onMove(-1)}
            className={iconButton}
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            disabled={last}
            aria-label={w("form.moveDown", { place: name })}
            onClick={() => onMove(1)}
            className={iconButton}
          >
            <ArrowDownIcon />
          </button>
          <button
            type="button"
            aria-label={w("form.removeStop", { place: name })}
            onClick={onRemove}
            className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-danger hover:bg-danger/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            {w("form.remove")}
          </button>
        </div>
      </div>

      {overnight && (
        <PickOne
          small
          label={w("form.stopDay")}
          choices={Array.from({ length: (answers.nights ?? 1) + 1 }, (_, day) => ({
            value: String(day + 1),
            label: w("form.dayN", { n: formatNumber(day + 1, locale) }),
          }))}
          value={stop.day === undefined ? undefined : String(stop.day)}
          onChange={(day) => onChange({ ...stop, day: Number(day) })}
        />
      )}
      {from !== null && (
        <DurationInput
          small
          label={w("form.stopTravel", {
            place: label(options.places.find((item) => item.code === from)),
          })}
          hint={w("form.stopTravelHint")}
          value={stop.travel}
          range={LIMITS.travelMinutes}
          onChange={(travel) => onChange(clean({ ...stop, travel }))}
        />
      )}
      <DurationInput
        small
        label={w("form.stopMinutes")}
        value={stop.minutes}
        range={LIMITS.stopMinutes}
        onChange={(minutes) => onChange(clean({ ...stop, minutes }))}
      />
      <PickSeveral
        small
        label={w("form.stopDoing")}
        hint={w("form.stopDoingHint")}
        choices={[
          ...here.map((code) => ({ value: code, label: activityLabel(code) })),
          ...gone.map((code) => ({
            value: code,
            label: w("form.doingGone", { activity: activityLabel(code) }),
          })),
        ]}
        values={stop.doing.map((item) => item.id)}
        full={full}
        onToggle={toggle}
      />
      {full && (
        <p className="text-small text-ink-muted" role="status">
          {w("form.doingFull", { max: formatNumber(LIMITS.doing, locale) })}
        </p>
      )}
      {stop.doing.map((item) => {
        const activity = options.activities.find((other) => other.code === item.id);
        if (!activity || activity.free) return null;
        return (
          <div key={item.id} className="flex flex-col gap-4 border-s-2 border-primary/30 ps-4">
            <PickOne
              small
              label={w("form.activityCost", { activity: label(activity) })}
              choices={COSTS.map((cost) => ({ value: cost, label: w(`lists.costs.${cost}`) }))}
              value={item.cost}
              onChange={(cost) =>
                price(
                  item.id,
                  cost === "extra" ? { ...item, cost } : { id: item.id, cost: "included" },
                )
              }
            />
            {item.cost === "extra" && (
              <NumberInput
                small
                label={w("form.activityPrice", { activity: label(activity) })}
                unit={w("form.unitEgp")}
                value={item.egp}
                range={LIMITS.egp}
                onChange={(egp) =>
                  price(item.id, {
                    id: item.id,
                    cost: "extra",
                    ...(egp === undefined ? {} : { egp }),
                  })
                }
              />
            )}
          </div>
        );
      })}
      <MissingItem kind="activity" />
      <PickOne
        small
        label={w("form.stopTicket")}
        choices={TICKETS.map((ticket) => ({ value: ticket, label: w(`lists.tickets.${ticket}`) }))}
        value={stop.ticket}
        onChange={(ticket) =>
          onChange(clean({ ...stop, ticket: ticket as Stop["ticket"], ticketEgp: undefined }))
        }
      />
      {stop.ticket === "extra" && (
        <NumberInput
          small
          label={w("form.ticketPrice")}
          unit={w("form.unitEgp")}
          value={stop.ticketEgp}
          range={LIMITS.egp}
          onChange={(ticketEgp) => onChange(clean({ ...stop, ticketEgp }))}
        />
      )}
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body text-ink">
        <input
          type="radio"
          name="main-stop"
          checked={stop.main ?? false}
          onChange={onMain}
          className="mt-1 size-4 accent-primary"
        />
        <span>
          <span className="font-semibold">{w("form.stopMain")}</span>
          <span className="block text-small text-ink-muted">{w("form.stopMainHint")}</span>
        </span>
      </label>
    </li>
  );
}

/** Without the keys that have no value: the server refuses `undefined` the same as an unknown key. */
function clean(stop: Stop): Stop {
  return Object.fromEntries(
    Object.entries(stop).filter(([, value]) => value !== undefined),
  ) as Stop;
}
