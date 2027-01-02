"use client";

import { useId, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { formatNumber, localeTag } from "@/lib/trips/format";
import {
  type Doing,
  type Stop,
  type Typed,
  answersSchema,
  typedKey,
  typedText,
} from "@/lib/trips/standard/answers";
import { addStop, canMoveStop, moveItem, moveStop, withMain } from "@/lib/trips/standard/edit";
import {
  COSTS,
  LIMITS,
  OTHER,
  type PriceCurrency,
  TICKETS,
  YES_NO,
} from "@/lib/trips/standard/lists";
import { stopGaps } from "@/lib/trips/standard/questions";
import { dayLoads, plannedStops } from "@/lib/trips/standard/times";
import { useLabel, useMinutesText, useTripForm } from "./context";
import {
  DurationInput,
  NumberInput,
  OwnTextInput,
  PickOne,
  PickSeveral,
  questionClass,
} from "./controls";
import { DayPlanField } from "./day-plan-field";
import { MissingItem } from "./missing-item";

/**
 * The plan: tap a place to add it, then its follow ups open under it. Spec 0040: a public trip's plan
 * is its days of activities, with no places (`DayPlanField`); an offer keeps its places.
 */
export function StopsField() {
  const { options } = useTripForm();
  return options.offer ? <PlacesField /> : <DayPlanField />;
}

function PlacesField() {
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
    set("stops", addStop(stops, { place: code, doing }, overnight, addDay));
  };
  // Spec 0035: a public trip may stop at a place that is not in the list, in the agency's own words.
  const addTyped = (placeName: string) =>
    set("stops", addStop(stops, { place: OTHER, placeName, doing: [] }, overnight, addDay));

  // Spec 0034: only an offer for a custom trip still asks the way from the stop before.
  const planned = plannedStops(answers);
  const before = (index: number) => {
    const at = planned.findIndex((item) => item.index === index);
    return planned[at]?.first ? null : (planned[at - 1]?.stop.place ?? null);
  };
  // Spec 0039: only an offer still asks how long it stays at each place, so only an offer counts time.
  const day = overnight || !offer ? undefined : dayLoads(answers, true)[0];
  // Spec 0039 (owner 2026-12-31): an overnight plan is its days; places are added to the day chosen.
  const lastDay = overnight ? (answers.nights ?? 1) + 1 : 1;
  const [chosenDay, setChosenDay] = useState(1);
  const addDay = Math.min(chosenDay, lastDay);
  const days = Array.from({ length: lastDay }, (_, at) => at + 1);
  // A place left on a day the trip no longer has (fewer nights now) still shows, so it can be moved.
  const shownDays = Array.from(
    { length: Math.max(lastDay, ...stops.map((stop) => stop.day ?? 1)) },
    (_, at) => at + 1,
  );

  const update = (index: number, stop: Stop) =>
    set(
      "stops",
      stops.map((item, at) => (at === index ? stop : item)),
    );
  const move = (index: number, by: -1 | 1) =>
    set("stops", moveStop(stops, index, by, overnight, lastDay));
  const card = (index: number, number: number) => {
    const stop = stops[index]!;
    return (
      <StopCard
        key={`${stop.place}-${stop.placeName ?? ""}-${index}`}
        stop={stop}
        index={index}
        number={number}
        heading={overnight ? "h5" : "h4"}
        from={offer ? before(index) : null}
        canUp={canMoveStop(stops, index, -1, overnight, lastDay)}
        canDown={canMoveStop(stops, index, 1, overnight, lastDay)}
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
    );
  };

  return (
    <section aria-labelledby="question-stops" className="flex flex-col gap-4">
      <div data-ask="" className="flex flex-col gap-1">
        <h3 id="question-stops" className={questionClass}>
          {w("questions.stops.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.stops.why")}</p>
      </div>
      {!answers.destination && !offer ? (
        <p className="text-body text-ink">{w("form.pickDestinationFirst")}</p>
      ) : (
        <>
          {overnight
            ? shownDays.map((dayNumber) => {
                const onDay = planned.filter((item) => item.day === dayNumber);
                return (
                  <section
                    key={dayNumber}
                    aria-labelledby={`plan-day-${dayNumber}`}
                    className="flex flex-col gap-3"
                  >
                    <h4 id={`plan-day-${dayNumber}`} className="text-body font-bold text-ink">
                      {w("form.dayN", { n: formatNumber(dayNumber, locale) })}
                    </h4>
                    {onDay.length > 0 ? (
                      <ol className="flex flex-col gap-4">
                        {onDay.map((item, at) => card(item.index, at + 1))}
                      </ol>
                    ) : (
                      <p className="text-small text-ink-muted">{w("form.dayEmpty")}</p>
                    )}
                  </section>
                );
              })
            : stops.length > 0 && (
                <ol className="flex flex-col gap-4">
                  {stops.map((_, index) => card(index, index + 1))}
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
          {stops.length < LIMITS.stops && (groups.length > 0 || !offer) && (
            <div className="flex flex-col gap-3">
              {overnight && (
                <PickOne
                  small
                  label={w("form.addToDay")}
                  choices={days.map((dayNumber) => ({
                    value: String(dayNumber),
                    label: w("form.dayN", { n: formatNumber(dayNumber, locale) }),
                  }))}
                  value={String(addDay)}
                  onChange={(value) => setChosenDay(Number(value))}
                />
              )}
              <p className="text-small font-semibold text-ink">
                {overnight
                  ? w("form.stopsLeftOn", { day: formatNumber(addDay, locale) })
                  : w("form.stopsLeft")}
              </p>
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
              {!offer && <TypedPlace onAdd={addTyped} />}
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
  number,
  heading: Heading,
  from,
  canUp,
  canDown,
  onChange,
  onMain,
  onMove,
  onRemove,
}: {
  stop: Stop;
  index: number;
  /** Its place in its day, from 1. */
  number: number;
  /** Under a day's heading on an overnight trip (spec 0039). */
  heading: "h4" | "h5";
  /** Offers only: the place before it on the same day; null for the first stop of a day. */
  from: string | null;
  canUp: boolean;
  canDown: boolean;
  onChange: (stop: Stop) => void;
  onMain: () => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const label = useLabel();
  const { offer } = options;
  const typedPlace = !offer && stop.place === OTHER;
  const place = options.places.find((item) => item.code === stop.place);
  const name = typedPlace ? (stop.placeName ?? w("form.placeUnnamed")) : label(place);
  const overnight = answers.length === "overnight";
  // What the place offers, and what is ticked although it does not any more, so it can be unticked.
  const here = (place?.do ?? []).filter(
    (code) => !options.activities.find((item) => item.code === code)?.off,
  );
  const gone = stop.doing.map((item) => item.id).filter((code) => !here.includes(code));
  const activityLabel = (code: string) =>
    label(options.activities.find((item) => item.code === code)) || code;
  const full = stop.doing.length >= LIMITS.doing;
  const open = stopGaps(stop, answers, offer ? { first: from === null } : undefined).length;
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
        <Heading className="text-body font-bold text-primary" dir="auto">
          {w("form.stopTitle", { n: formatNumber(number, locale), place: name })}
          {open > 0 && (
            <span className="ms-2 text-small font-semibold text-danger">
              {w("form.openHere", { count: open, n: formatNumber(open, locale) })}
            </span>
          )}
        </Heading>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUp}
            aria-label={w("form.moveUp", { place: name })}
            onClick={() => onMove(-1)}
            className={iconButton}
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            disabled={!canDown}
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

      {typedPlace && (
        <OwnTextInput
          small
          label={w("form.placeNameLabel")}
          hint={w("form.placeNameHint")}
          value={stop.placeName}
          range={LIMITS.ownName}
          invalid={w("form.placeNameInvalid")}
          onChange={(placeName) => onChange(clean({ ...stop, placeName }))}
        />
      )}
      {/* Spec 0039: the day is where the place was added; an older draft's undated place, or one on a
      day the trip no longer has, asks it. */}
      {overnight && (stop.day === undefined || stop.day > (answers.nights ?? 1) + 1) && (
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
      {offer && from !== null && (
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
      {/* Spec 0039 (owner 2026-12-31): only an offer asks how long it stays here. */}
      {offer && (
        <DurationInput
          small
          label={w("form.stopMinutes")}
          value={stop.minutes}
          range={LIMITS.stopMinutes}
          onChange={(minutes) => onChange(clean({ ...stop, minutes }))}
        />
      )}
      {offer ? (
        <>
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
        </>
      ) : (
        // Spec 0035 (owner 2026-12-31): a public trip's activities are the agency's own words.
        <div className="flex flex-col gap-1">
          <p className="text-small font-semibold text-ink">{w("form.stopDoing")}</p>
          <p className="text-small text-ink-muted">{w("form.stopDoingTyped")}</p>
        </div>
      )}
      {stop.doing.map((item) => {
        const activity = options.activities.find((other) => other.code === item.id);
        // An activity from the list an older draft has: it keeps its questions and can be removed,
        // even one the list no longer has.
        const old = !offer;
        if (!old && (!activity || activity.free)) return null;
        const named = activity ? label(activity) : item.id;
        const title = w("form.doingFromList", { activity: named });
        return (
          <div key={item.id} className="flex flex-col gap-4 border-s-2 border-primary/30 ps-4">
            {old && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-semibold text-ink">{title}</p>
                <RemoveButton
                  label={w("form.typedRemove", { activity: named })}
                  onClick={() =>
                    onChange({ ...stop, doing: stop.doing.filter((x) => x.id !== item.id) })
                  }
                />
              </div>
            )}
            {activity && !activity.free && (
              <PriceQuestions
                name={named}
                item={item}
                onChange={(next) => price(item.id, { ...next, id: item.id })}
              />
            )}
          </div>
        );
      })}
      {!offer && <TypedActivities stop={stop} onChange={onChange} />}
      {offer && <MissingItem kind="activity" />}
      {offer && (
        <>
          <PickOne
            small
            label={w("form.stopTicket")}
            choices={TICKETS.map((ticket) => ({
              value: ticket,
              label: w(`lists.tickets.${ticket}`),
            }))}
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
        </>
      )}
    </li>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-danger hover:bg-danger/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
    >
      {label}
    </button>
  );
}

type Priced = {
  cost?: "included" | "extra";
  optional?: "yes" | "no";
  samePrice?: "yes" | "no";
  egp?: number;
  foreignEgp?: number;
  currency?: PriceCurrency;
  foreignCurrency?: PriceCurrency;
};

/**
 * The price of one activity. Spec 0039 (owner 2026-12-31): right after its name, may travelers choose
 * it? One they choose is paid extra; one every traveler has is in the trip price or paid extra. A paid
 * one then asks whether Egyptians pay what everyone else pays (spec 0035): one price, or one for each,
 * each in EGP, USD or EUR. Travelers pay for it online when they book. An offer keeps one agreed price
 * in pounds, so it asks whether it is in the price, and that price only.
 */
export function PriceQuestions<T extends Priced>({
  name,
  item,
  onChange,
}: {
  name: string;
  item: T;
  onChange: (next: T) => void;
}) {
  const { w, options } = useTripForm();
  const { offer } = options;
  /** The item with these answers, without those that no longer apply. */
  const change = (patch: Partial<Priced>) => {
    const next: Priced = { ...item, ...patch };
    // One that travelers choose is always paid for (spec 0039).
    if (!offer && next.optional === "yes") next.cost = "extra";
    if (next.cost !== "extra") {
      if (offer || next.optional === "yes") delete next.optional;
      delete next.samePrice;
      delete next.egp;
      delete next.currency;
    }
    if (next.cost !== "extra" || next.samePrice !== "no") {
      delete next.foreignEgp;
      delete next.foreignCurrency;
    }
    if (next.currency === "EGP") delete next.currency;
    if (next.foreignCurrency === "EGP") delete next.foreignCurrency;
    for (const key of Object.keys(next) as (keyof Priced)[]) {
      if (next[key] === undefined) delete next[key];
    }
    onChange(next as T);
  };
  const yesNo = (list: "optional" | "samePrice") =>
    YES_NO.map((value) => ({ value, label: w(`lists.${list}.${value}`) }));
  const two = item.samePrice === "no";
  const costQuestion = (
    <PickOne
      small
      label={w("form.activityCost", { activity: name })}
      choices={COSTS.map((cost) => ({ value: cost, label: w(`lists.costs.${cost}`) }))}
      value={item.cost}
      onChange={(cost) => change({ cost: cost as Priced["cost"] })}
    />
  );
  if (offer) {
    return (
      <>
        {costQuestion}
        {item.cost === "extra" && (
          <NumberInput
            small
            label={w("form.activityPrice", { activity: name })}
            unit={w("form.unitEgp")}
            value={item.egp}
            range={LIMITS.egp}
            onChange={(egp) => change({ egp })}
          />
        )}
      </>
    );
  }
  // An activity in the trip price, from before this question came first, is one every traveler has.
  const optional = item.optional ?? (item.cost === "included" ? "no" : undefined);
  return (
    <>
      <PickOne
        small
        label={w("form.activityOptional", { activity: name })}
        hint={w(optional === "yes" ? "form.activityAddOnHint" : "form.activityEveryoneHint")}
        choices={yesNo("optional")}
        value={optional}
        onChange={(value) => change({ optional: value as Priced["optional"] })}
      />
      {optional === "no" && costQuestion}
      {item.cost === "extra" && optional !== undefined && (
        <>
          {optional === "no" && (
            <p className="text-small text-ink-muted">{w("form.activityRequiredHint")}</p>
          )}
          <PickOne
            small
            label={w("form.activitySamePrice", { activity: name })}
            choices={yesNo("samePrice")}
            value={item.samePrice}
            onChange={(samePrice) => change({ samePrice: samePrice as Priced["samePrice"] })}
          />
          {item.samePrice !== undefined && (
            <NumberInput
              small
              label={w(two ? "form.activityPriceEgyptian" : "form.activityPrice", {
                activity: name,
              })}
              unit={w("form.unitEgp")}
              value={item.egp}
              range={LIMITS.egp}
              onChange={(egp) => change({ egp })}
              currency={{
                value: item.currency ?? "EGP",
                onChange: (currency) => change({ currency }),
              }}
            />
          )}
          {two && (
            <NumberInput
              small
              label={w("form.activityPriceForeign", { activity: name })}
              unit={w("form.unitEgp")}
              value={item.foreignEgp}
              range={LIMITS.egp}
              onChange={(foreignEgp) => change({ foreignEgp })}
              currency={{
                value: item.foreignCurrency ?? "EGP",
                onChange: (foreignCurrency) => change({ foreignCurrency }),
              }}
            />
          )}
          {(item.currency ?? "EGP") !== "EGP" ||
          (two && (item.foreignCurrency ?? "EGP") !== "EGP") ? (
            <p className="text-small text-ink-muted">{w("form.currencyHint")}</p>
          ) : null}
        </>
      )}
    </>
  );
}

const typedOk = (text: string, about?: string) =>
  answersSchema.safeParse({
    stops: [{ place: "x", doing: [], typed: [{ text, ...(about ? { about } : {}) }] }],
  }).success;

/**
 * Spec 0034 and 0035: activities the agency names itself, with a short description, in its own words.
 * Travelers read them as typed, on both pages, with no check by Leal first (owner 2026-12-31).
 */
function TypedActivities({ stop, onChange }: { stop: Stop; onChange: (stop: Stop) => void }) {
  const { w, locale } = useTripForm();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [about, setAbout] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typed = stop.typed ?? [];
  const full = typed.length >= LIMITS.typed;
  const write = (next: Typed[]) =>
    onChange(clean({ ...stop, typed: next.length > 0 ? next : undefined }));
  const add = () => {
    const text = typedText(draft);
    const described = typedText(about);
    if (!typedOk(text)) return setError(w("form.typedInvalid"));
    if (described && !typedOk(text, described)) return setError(w("form.typedAboutInvalid"));
    if (typed.some((item) => typedKey(item.text) === typedKey(text))) {
      return setError(w("form.typedDuplicate"));
    }
    setError(null);
    setDraft("");
    setAbout("");
    write([...typed, { text, ...(described ? { about: described } : {}) }]);
  };
  const change = (index: number, next: Typed) =>
    write(typed.map((item, at) => (at === index ? next : item)));
  const orderButton =
    "inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";
  const field =
    "min-h-11 min-w-0 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  return (
    <div className="flex flex-col gap-4">
      {typed.map((item, index) => (
        <div key={item.text} className="flex flex-col gap-4 border-s-2 border-primary/30 ps-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-1">
              <p className="text-body font-semibold text-ink" dir="auto">
                {item.text}
              </p>
              {item.about && (
                <p className="text-small text-ink-muted" dir="auto">
                  {item.about}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1">
              {/* Spec 0039: the activities of a place in the order travelers do them. */}
              <button
                type="button"
                disabled={index === 0}
                aria-label={w("form.typedUp", { activity: item.text })}
                onClick={() => write(moveItem(typed, index, -1))}
                className={orderButton}
              >
                <ArrowUpIcon />
              </button>
              <button
                type="button"
                disabled={index === typed.length - 1}
                aria-label={w("form.typedDown", { activity: item.text })}
                onClick={() => write(moveItem(typed, index, 1))}
                className={orderButton}
              >
                <ArrowDownIcon />
              </button>
              <RemoveButton
                label={w("form.typedRemove", { activity: item.text })}
                onClick={() => write(typed.filter((_, at) => at !== index))}
              />
            </div>
          </div>
          <OwnTextInput
            small
            label={w("form.typedAboutLabel")}
            hint={w("form.typedAboutHint")}
            value={item.about}
            range={LIMITS.typedAbout}
            invalid={w("form.typedAboutInvalid")}
            onChange={(next) => {
              const copy: Typed = { ...item };
              if (next === undefined) delete copy.about;
              else copy.about = next;
              change(index, copy);
            }}
          />
          <PriceQuestions
            name={item.text}
            item={item}
            onChange={(next) => change(index, { ...next, text: item.text })}
          />
        </div>
      ))}
      {full ? (
        <p className="text-small text-ink-muted" role="status">
          {w("form.typedFull", { max: formatNumber(LIMITS.typed, locale) })}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-small font-semibold text-ink">{w("form.typedTitle")}</p>
          <label htmlFor={id} className="text-small text-ink">
            {w("form.typedLabel")}
          </label>
          <p id={`${id}-hint`} className="text-small text-ink-muted">
            {w("form.typedHint")}
          </p>
          <input
            id={id}
            type="text"
            dir="auto"
            value={draft}
            maxLength={LIMITS.typedText.max}
            aria-describedby={`${id}-hint`}
            aria-invalid={error !== null}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            className={field}
          />
          <label htmlFor={`${id}-about`} className="text-small text-ink">
            {w("form.typedAboutLabel")}
          </label>
          <p id={`${id}-about-hint`} className="text-small text-ink-muted">
            {w("form.typedAboutHint")}
          </p>
          <textarea
            id={`${id}-about`}
            dir="auto"
            rows={2}
            value={about}
            maxLength={LIMITS.typedAbout.max}
            aria-describedby={`${id}-about-hint`}
            onChange={(event) => setAbout(event.target.value)}
            className={`${field} py-2`}
          />
          <div>
            <button
              type="button"
              onClick={add}
              disabled={typedText(draft) === ""}
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-dashed border-primary/60 bg-surface px-3.5 text-body font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
            >
              <PlusIcon className="size-4" />
              {w("form.typedAdd")}
            </button>
          </div>
          {error && (
            <p className="text-small font-semibold text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Spec 0035: "Other, please specify" under the places: a place the list does not have yet. */
function TypedPlace({ onAdd }: { onAdd: (name: string) => void }) {
  const { w } = useTripForm();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(false);
  const add = () => {
    const name = typedText(draft);
    const ok = answersSchema.safeParse({
      stops: [{ place: OTHER, placeName: name, doing: [] }],
    }).success;
    setError(!ok);
    if (!ok) return;
    setDraft("");
    setOpen(false);
    onAdd(name);
  };
  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-dashed border-primary/60 bg-surface px-3.5 text-body font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <PlusIcon className="size-4" />
          {w("form.placeOther")}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-card border border-ink-muted/25 p-4">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        {w("form.placeNameLabel")}
      </label>
      <p id={`${id}-hint`} className="text-small text-ink-muted">
        {w("form.placeNameHint")}
      </p>
      <input
        id={id}
        type="text"
        dir="auto"
        value={draft}
        maxLength={LIMITS.ownName.max}
        aria-describedby={`${id}-hint`}
        aria-invalid={error}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          }
        }}
        className="min-h-11 min-w-0 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      {error && (
        <p className="text-small font-semibold text-danger" role="alert">
          {w("form.placeNameInvalid")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={add}
          disabled={typedText(draft) === ""}
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-dashed border-primary/60 bg-surface px-3.5 text-body font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
        >
          <PlusIcon className="size-4" />
          {w("form.placeNameAdd")}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setDraft("");
            setError(false);
          }}
          className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-ink-muted hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {w("form.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Without the keys that have no value: the server refuses `undefined` the same as an unknown key. */
function clean(stop: Stop): Stop {
  return Object.fromEntries(
    Object.entries(stop).filter(([, value]) => value !== undefined),
  ) as Stop;
}
