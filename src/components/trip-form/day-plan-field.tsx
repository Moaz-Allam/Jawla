"use client";

import { useId, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "@/components/ui/icons";
import { formatNumber } from "@/lib/trips/format";
import {
  type Stop,
  type Typed,
  answersSchema,
  typedKey,
  typedText,
  wordCount,
} from "@/lib/trips/standard/answers";
import { moveItem } from "@/lib/trips/standard/edit";
import { DAY_PLAN, LIMITS, YES_NO } from "@/lib/trips/standard/lists";
import { planDays } from "@/lib/trips/standard/questions";
import { useLabel, useTripForm } from "./context";
import { PickOne, questionClass } from "./controls";
import { PriceQuestions, RemoveButton } from "./stops-field";

// Spec 0040 (owner 2027-01-02, notes from Taye3): a public trip's plan has no places. Each day lists its
// activities in order, picked from Leal's list or typed, up to 10 words each. Right after an activity's
// name the agency says whether travelers choose it, whether the trip price has it, and whether Egyptians
// pay the same; then, if it wants, a short description (No unless it says Yes).

const ORDER_BUTTON =
  "inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";
const FIELD =
  "min-h-11 min-w-0 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function DayPlanField() {
  const { answers, set, w, locale } = useTripForm();
  const overnight = answers.length === "overnight";
  const stops = answers.stops ?? [];
  const last = planDays(answers);
  // A day the trip no longer has (fewer nights now) still shows, so its activities can be removed.
  const shown = Math.max(last, ...stops.map((stop) => (overnight ? (stop.day ?? 1) : 1)));
  const days = Array.from({ length: shown }, (_, at) => at + 1);
  const dayOf = (stop: Stop) => (overnight ? (stop.day ?? 1) : 1);

  /** The day's activities, in order: one list, whatever an older draft kept apart. */
  const label = useLabel();
  const { options } = useTripForm();
  const itemsOf = (day: number): Typed[] => {
    const all = stops
      .filter((stop) => dayOf(stop) === day)
      .flatMap((stop) => [
        ...stop.doing.map((item): Typed => {
          const listed = options.activities.find((activity) => activity.code === item.id);
          return { ...item, text: listed?.label ?? item.id, id: item.id };
        }),
        ...(stop.typed ?? []),
      ]);
    // Each activity once, in its first place (the trip helper may have read places of one day).
    return all
      .filter(
        (item, index) =>
          all.findIndex((other) => typedKey(other.text) === typedKey(item.text)) === index,
      )
      .slice(0, LIMITS.typed);
  };
  const write = (day: number, items: Typed[]) => {
    const others = stops.filter((stop) => dayOf(stop) !== day);
    const next: Stop[] =
      items.length === 0
        ? others
        : [
            ...others,
            {
              place: DAY_PLAN,
              ...(overnight ? { day } : {}),
              doing: [],
              typed: items,
            },
          ];
    next.sort((x, y) => dayOf(x) - dayOf(y));
    set("stops", next.length > 0 ? next : undefined);
  };

  return (
    <section aria-labelledby="question-stops" className="flex flex-col gap-4">
      <div data-ask="" className="flex flex-col gap-1">
        <h3 id="question-stops" className={questionClass}>
          {w("questions.dayPlan.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.dayPlan.why")}</p>
      </div>
      {!answers.destination ? (
        <p className="text-body text-ink">{w("form.pickDestinationFirst")}</p>
      ) : (
        days.map((day) => {
          const items = itemsOf(day);
          const gone = day > last;
          return (
            <section
              key={day}
              aria-labelledby={`plan-day-${day}`}
              className="flex flex-col gap-4 rounded-card border border-ink-muted/25 bg-bg p-4 md:p-5"
            >
              <h4 id={`plan-day-${day}`} className="text-body font-bold text-primary">
                {overnight ? w("form.dayN", { n: formatNumber(day, locale) }) : w("form.theDay")}
              </h4>
              {gone && (
                <p className="text-small font-semibold text-danger" role="status">
                  {w("form.dayGone")}
                </p>
              )}
              {items.length === 0 && !gone && (
                <p className="text-small text-ink-muted">{w("form.dayNoActivity")}</p>
              )}
              {items.length > 0 && (
                <ol className="flex flex-col gap-5">
                  {items.map((item, index) => (
                    <ActivityCard
                      key={`${typedKey(item.text)}-${index}`}
                      item={item}
                      number={index + 1}
                      canUp={index > 0}
                      canDown={index < items.length - 1}
                      onChange={(next) =>
                        write(
                          day,
                          items.map((other, at) => (at === index ? next : other)),
                        )
                      }
                      onMove={(by) => write(day, moveItem(items, index, by))}
                      onRemove={() =>
                        write(
                          day,
                          items.filter((_, at) => at !== index),
                        )
                      }
                    />
                  ))}
                </ol>
              )}
              {!gone &&
                (items.length >= LIMITS.typed ? (
                  <p className="text-small text-ink-muted" role="status">
                    {w("form.dayFull", { max: formatNumber(LIMITS.typed, locale) })}
                  </p>
                ) : (
                  <AddActivity
                    day={day}
                    overnight={overnight}
                    taken={items}
                    onAdd={(item) => write(day, [...items, item])}
                    listed={label}
                  />
                ))}
            </section>
          );
        })
      )}
    </section>
  );
}

function ActivityCard({
  item,
  number,
  canUp,
  canDown,
  onChange,
  onMove,
  onRemove,
}: {
  item: Typed;
  number: number;
  canUp: boolean;
  canDown: boolean;
  onChange: (next: Typed) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { w, locale, options } = useTripForm();
  const id = useId();
  const listed = item.id
    ? options.activities.find((activity) => activity.code === item.id)
    : undefined;
  const name = (listed && (locale === "ar" ? listed.labelAr : listed.label)) || item.text;
  // Spec 0040: "Do you want to add a short description?" No, unless the agency says Yes.
  const [describe, setDescribe] = useState(item.about !== undefined);
  const [about, setAbout] = useState(item.about ?? "");
  const [error, setError] = useState(false);
  const saveAbout = (value: string) => {
    const text = typedText(value);
    const next: Typed = { ...item };
    if (text === "") {
      delete next.about;
      setError(false);
      return onChange(next);
    }
    next.about = text;
    const ok = answersSchema.safeParse({
      stops: [{ place: DAY_PLAN, doing: [], typed: [next] }],
    }).success;
    setError(!ok);
    if (ok) onChange(next);
  };
  return (
    <li className="flex flex-col gap-4 border-s-2 border-primary/30 ps-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-body font-semibold text-ink" dir="auto">
          {w("form.activityN", { n: formatNumber(number, locale), activity: name })}
        </h5>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUp}
            aria-label={w("form.typedUp", { activity: name })}
            onClick={() => onMove(-1)}
            className={ORDER_BUTTON}
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            disabled={!canDown}
            aria-label={w("form.typedDown", { activity: name })}
            onClick={() => onMove(1)}
            className={ORDER_BUTTON}
          >
            <ArrowDownIcon />
          </button>
          <RemoveButton label={w("form.typedRemove", { activity: name })} onClick={onRemove} />
        </div>
      </div>
      <PriceQuestions
        name={name}
        item={item}
        onChange={(next) => onChange({ ...next, text: item.text })}
      />
      <PickOne
        small
        label={w("form.describeAsk", { activity: name })}
        choices={YES_NO.map((value) => ({ value, label: w(`lists.yesNo.${value}`) }))}
        value={describe ? "yes" : "no"}
        onChange={(value) => {
          const yes = value === "yes";
          setDescribe(yes);
          if (!yes) {
            setAbout("");
            saveAbout("");
          }
        }}
      />
      {describe && (
        <div className="flex flex-col gap-2">
          <label htmlFor={id} className="text-small font-semibold text-ink">
            {w("form.typedAboutLabel")}
          </label>
          <p id={`${id}-hint`} className="text-small text-ink-muted">
            {w("form.describeHint")}
          </p>
          <textarea
            id={id}
            dir="auto"
            rows={2}
            value={about}
            maxLength={LIMITS.typedAbout.max}
            aria-describedby={`${id}-hint`}
            aria-invalid={error}
            onChange={(event) => setAbout(event.target.value)}
            onBlur={() => saveAbout(about)}
            className={`${FIELD} py-2`}
          />
          {error && (
            <p className="text-small font-semibold text-danger" role="alert">
              {w("form.typedAboutInvalid")}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * A new activity for the day: one of Leal's list for the trip's destination (named in both languages),
 * or the agency's own words, up to 10 words.
 */
function AddActivity({
  day,
  overnight,
  taken,
  onAdd,
  listed: label,
}: {
  day: number;
  overnight: boolean;
  taken: Typed[];
  onAdd: (item: Typed) => void;
  listed: ReturnType<typeof useLabel>;
}) {
  const { w, locale, options, answers } = useTripForm();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // What Leal's list has at the destination's places, each once.
  const here = new Set(
    options.places
      .filter((place) => place.destination === answers.destination && !place.off)
      .flatMap((place) => place.do),
  );
  const suggestions = options.activities.filter(
    (activity) => here.has(activity.code) && !activity.off,
  );
  const add = () => {
    const text = typedText(draft);
    const match = suggestions.find(
      (activity) =>
        typedKey(activity.label) === typedKey(text) ||
        typedKey(activity.labelAr) === typedKey(text),
    );
    const item: Typed = match
      ? { id: match.code, text: match.label, ...(match.free ? { cost: "included" } : {}) }
      : { text };
    if (!match && wordCount(text) > LIMITS.typedWords) {
      return setError(w("form.activityWords", { max: formatNumber(LIMITS.typedWords, locale) }));
    }
    const ok = answersSchema.safeParse({
      stops: [{ place: DAY_PLAN, doing: [], typed: [item] }],
    }).success;
    if (!ok) return setError(w("form.typedInvalid"));
    if (taken.some((other) => typedKey(other.text) === typedKey(item.text))) {
      return setError(w("form.typedDuplicate"));
    }
    setError(null);
    setDraft("");
    onAdd(item);
  };
  const listId = `${id}-list`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        {overnight
          ? w("form.activityAddOn", { n: formatNumber(day, locale) })
          : w("form.activityAdd")}
      </label>
      <p id={`${id}-hint`} className="text-small text-ink-muted">
        {w("form.activityAddHint", { max: formatNumber(LIMITS.typedWords, locale) })}
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="text"
          dir="auto"
          list={listId}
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
          className={`${FIELD} flex-1`}
        />
        <datalist id={listId}>
          {suggestions.map((activity) => (
            <option key={activity.code} value={label(activity)} />
          ))}
        </datalist>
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
  );
}
