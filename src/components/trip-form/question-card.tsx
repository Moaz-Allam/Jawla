"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { formatTripDate } from "@/lib/departures/time";
import { isMapUrl, MAP_URL_MAX } from "@/lib/trips/audience";
import { localeTag } from "@/lib/trips/format";
import type { AnswerId, Answers } from "@/lib/trips/standard/answers";
import { toggled } from "@/lib/trips/standard/edit";
import {
  AUDIENCES,
  BRING,
  BRING_ALWAYS,
  CHILDREN,
  CITIES,
  DRINKS,
  EFFORTS,
  GEAR,
  LANGUAGES,
  LENGTHS,
  LIMITS,
  OTHER,
  NOT_ALLOWED,
  NOT_SUITABLE,
  PRICE_BASES,
  TRIP_STAYS,
  VEHICLES,
  YES_NO,
} from "@/lib/trips/standard/lists";
import {
  citiesOf,
  gearNeeded,
  gearPrice,
  meetingPointsOf,
  neededBring,
  type Question,
} from "@/lib/trips/standard/questions";
import { useLabel, useTripForm } from "./context";
import {
  type Choice,
  DurationInput,
  NumberInput,
  OwnTextInput,
  PickOne,
  PickSeveral,
  questionClass,
  TimeInput,
} from "./controls";
import { DatesField } from "./dates-field";
import { MealsField } from "./meals-field";
import { MissingItem } from "./missing-item";
import { OwnField } from "./own-field";
import { StopsField } from "./stops-field";

// One question of the trip form (spec 0031), drawn from its kind. The ask and the why come from
// `questions.<id>`, the choices from `lists`.

/** Each fixed list: its ids and where the words are (`label`: the word sits beside longer texts). */
export const LISTS: Partial<
  Record<AnswerId, { ids: readonly string[]; words: (id: string) => string }>
> = {
  city: { ids: CITIES, words: (id) => `lists.cities.${id}` },
  cities: { ids: CITIES, words: (id) => `lists.cities.${id}` },
  length: { ids: LENGTHS, words: (id) => `lists.lengths.${id}` },
  stay: { ids: TRIP_STAYS, words: (id) => `lists.stays.${id}.label` },
  languages: { ids: LANGUAGES, words: (id) => `lists.languages.${id}` },
  effort: { ids: EFFORTS, words: (id) => `lists.efforts.${id}.label` },
  audience: { ids: AUDIENCES, words: (id) => `lists.audiences.${id}` },
  notSuitable: { ids: NOT_SUITABLE, words: (id) => `lists.notSuitable.${id}` },
  shopping: { ids: YES_NO, words: (id) => `lists.yesNo.${id}` },
  vehicle: { ids: VEHICLES, words: (id) => `lists.vehicles.${id}.label` },
  ac: { ids: YES_NO, words: (id) => `lists.yesNo.${id}` },
  drinks: { ids: DRINKS, words: (id) => `lists.drinks.${id}.label` },
  gear: { ids: GEAR, words: (id) => `lists.gear.${id}` },
  photography: { ids: YES_NO, words: (id) => `lists.photography.${id}` },
  bring: { ids: BRING, words: (id) => `lists.bring.${id}.label` },
  notAllowed: { ids: NOT_ALLOWED, words: (id) => `lists.notAllowed.${id}` },
  priceBasis: { ids: PRICE_BASES, words: (id) => `lists.priceBases.${id}` },
  children: { ids: CHILDREN, words: (id) => `lists.children.${id}` },
};

export const NUMBERS: Partial<
  Record<AnswerId, { range: { min: number; max: number }; unit: string; step?: number }>
> = {
  nights: { range: LIMITS.nights, unit: "form.unitNights", step: 1 },
  groupMax: { range: LIMITS.groupMax, unit: "form.unitPeople", step: 1 },
  groupMin: { range: { min: 1, max: LIMITS.groupMax.max }, unit: "form.unitPeople", step: 1 },
  minAge: { range: LIMITS.minAge, unit: "form.unitAge", step: 1 },
  childMaxAge: { range: LIMITS.childMaxAge, unit: "form.unitAge", step: 1 },
  price: { range: LIMITS.egp, unit: "form.unitEgp" },
  childPrice: { range: LIMITS.egp, unit: "form.unitEgp" },
  groupPrice: { range: LIMITS.egp, unit: "form.unitEgp" },
};

/** Questions whose reason is another one when the form writes an offer (`offer.why`). */
const OFFER_WHY: readonly AnswerId[] = ["start", "minAge", "children"];

/** What a question asks, and why. */
export function useQuestionText() {
  const { answers, options, w, locale } = useTripForm();
  return (id: AnswerId) => ({
    ask: w(`questions.${id}.ask`),
    why:
      id === "gear"
        ? w("questions.gear.why", {
            gear: new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(
              gearNeeded(answers, options).map(
                (item) => (locale === "ar" ? item.gearAr : item.gear) ?? "",
              ),
            ),
          })
        : w(options.offer && OFFER_WHY.includes(id) ? `offer.why.${id}` : `questions.${id}.why`),
  });
}

export function QuestionCard({ question }: { question: Question }) {
  const { answers, set, options, w, locale } = useTripForm();
  const label = useLabel();
  const questionText = useQuestionText();
  const { id } = question;
  // An answer of any question, saved under the question's own id.
  const save = (value: unknown) => set(id, value as Answers[typeof id]);

  if (question.kind === "stops") return <StopsField />;
  if (question.kind === "meals") return <MealsField />;
  if (question.kind === "gearPrices") return <GearPricesField />;
  if (question.kind === "own") return <OwnField />;
  if (question.kind === "dates") return <DatesField />;
  if (question.kind === "meetingPoints") return <MeetingPointsField />;

  const { ask, why } = questionText(id);
  const value = answers[id];

  if (question.kind === "text") {
    return (
      <OwnTextInput
        label={ask}
        hint={why}
        value={value as string | undefined}
        range={LIMITS.ownName}
        invalid={w("form.placeNameInvalid")}
        onChange={save}
      />
    );
  }
  if (question.kind === "time") {
    return <TimeInput label={ask} hint={why} value={value as string | undefined} onChange={save} />;
  }
  if (question.kind === "duration") {
    return (
      <DurationInput
        label={ask}
        hint={why}
        value={value as number | undefined}
        range={LIMITS.driveMinutes}
        onChange={save}
      />
    );
  }
  const number = NUMBERS[id];
  if (number) {
    return (
      <NumberInput
        label={ask}
        hint={why}
        unit={w(number.unit)}
        range={number.range}
        step={number.step}
        value={value as number | undefined}
        onChange={save}
      />
    );
  }

  if (id === "date") {
    return (
      <PickOne
        label={ask}
        hint={why}
        choices={(options.offer?.dates ?? []).map((date) => ({
          value: date,
          label: formatTripDate(date, locale),
        }))}
        value={answers.date}
        onChange={save}
      />
    );
  }
  if (id === "destination") {
    return (
      <PickOne
        label={ask}
        hint={why}
        choices={options.destinations.map((item) => ({
          value: item.slug,
          label: (locale === "ar" ? item.nameAr : null) ?? item.name,
        }))}
        value={answers.destination}
        onChange={save}
      />
    );
  }
  if (id === "join") {
    // Spec 0034: one box for each way; ticking both lets travelers choose when they book.
    const ways = (["meeting", "hotel"] as const).filter(
      (way) => answers.join === way || answers.join === "both",
    );
    const toggle = (way: string) => {
      const next = ways.includes(way as (typeof ways)[number])
        ? ways.filter((item) => item !== way)
        : [...ways, way];
      save(next.length === 2 ? "both" : next.length === 1 ? next[0] : undefined);
    };
    return (
      <>
        <PickSeveral
          label={ask}
          hint={why}
          choices={(["meeting", "hotel"] as const).map((way) => ({
            value: way,
            label: w(`lists.joins.${way}`),
          }))}
          values={ways}
          onToggle={toggle}
        />
        {ways.length === 0 && <p className="text-small text-ink-muted">{w("form.joinPickOne")}</p>}
      </>
    );
  }
  if (id === "meetingPoint") {
    const points = options.meetingPoints.filter(
      (item) => item.city === answers.city && (!item.off || item.code === answers.meetingPoint),
    );
    return (
      <div className="flex flex-col gap-3">
        {answers.city && points.length > 0 ? (
          <PickOne
            label={ask}
            hint={why}
            choices={points.map((item) => ({ value: item.code, label: label(item) }))}
            value={answers.meetingPoint}
            onChange={save}
          />
        ) : (
          <>
            <h3 className={questionClass}>{ask}</h3>
            <p className="text-body text-ink">
              {w(answers.city ? "form.noPoints" : "form.pickCityFirst")}
            </p>
          </>
        )}
        <MissingItem kind="meeting_point" />
      </div>
    );
  }

  const list = LISTS[id];
  if (!list) throw new Error(`The trip form has no control for "${id}".`);
  const choices: Choice[] = list.ids.map((item) => ({ value: item, label: w(list.words(item)) }));
  if (question.kind === "several") {
    const values = (value as readonly string[] | undefined) ?? [];
    return (
      <>
        <PickSeveral
          label={ask}
          hint={why}
          choices={choices}
          values={values}
          locked={id === "bring" ? BRING_ALWAYS : []}
          onToggle={(item) => save(toggled(id, values, item))}
        />
        {id === "bring" && <StillToBring values={values} />}
      </>
    );
  }
  return (
    <PickOne
      label={ask}
      hint={why}
      choices={choices}
      value={value as string | undefined}
      onChange={save}
    />
  );
}

/**
 * Spec 0035: a public trip's meeting points, one in each city it leaves from. Each city lists only its
 * own points, so a point can never be in a city the trip does not leave from.
 */
function MeetingPointsField() {
  const { answers, set, options, w } = useTripForm();
  const label = useLabel();
  const cities = citiesOf(answers);
  const chosen = meetingPointsOf(answers);
  const own = answers.meetingOwn ?? [];
  const cityOf = (code: string) => options.meetingPoints.find((item) => item.code === code)?.city;
  // Spec 0040: "Other, please specify" is open for a city before its name is typed.
  const [otherOpen, setOtherOpen] = useState<string[]>([]);
  const write = (points: string[], mine: NonNullable<Answers["meetingOwn"]>) => {
    set("meetingPoints", points.length > 0 ? points : undefined);
    set("meetingOwn", mine.length > 0 ? mine : undefined);
  };
  const pick = (city: string, code: string) => {
    if (code === OTHER) {
      setOtherOpen((open) => [...new Set([...open, city])]);
      return write(
        chosen.filter((item) => cityOf(item) !== city),
        own,
      );
    }
    setOtherOpen((open) => open.filter((item) => item !== city));
    write(
      cities.flatMap((other) =>
        other === city ? [code] : chosen.filter((item) => cityOf(item) === other),
      ),
      own.filter((item) => item.city !== city),
    );
  };
  const writeOwn = (city: string, patch: { name?: string; map?: string }) => {
    const before = own.find((item) => item.city === city);
    const name = "name" in patch ? patch.name : before?.name;
    const map = "map" in patch ? patch.map : before?.map;
    const rest = own.filter((item) => item.city !== city);
    write(
      chosen,
      name
        ? [...rest, { city: city as (typeof CITIES)[number], name, ...(map ? { map } : {}) }]
        : rest,
    );
  };
  return (
    <section aria-labelledby="question-meetingPoints" className="flex flex-col gap-4">
      <div data-ask="" className="flex flex-col gap-1">
        <h3 id="question-meetingPoints" className={questionClass}>
          {w("questions.meetingPoints.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.meetingPoints.why")}</p>
      </div>
      {cities.length === 0 && <p className="text-body text-ink">{w("form.pickCityFirst")}</p>}
      {cities.map((city) => {
        const mine = own.find((item) => item.city === city);
        const other = mine !== undefined || otherOpen.includes(city);
        const current = other ? OTHER : chosen.find((code) => cityOf(code) === city);
        const points = options.meetingPoints.filter(
          (item) => item.city === city && (!item.off || item.code === current),
        );
        const name = w(`lists.cities.${city}`);
        return (
          <div key={city} className="flex flex-col gap-3">
            <PickOne
              small
              label={w("form.meetingPointIn", { city: name })}
              choices={[
                ...points.map((item) => ({ value: item.code, label: label(item) })),
                { value: OTHER, label: w("form.meetingOther") },
              ]}
              value={current}
              onChange={(code) => pick(city, code)}
            />
            {other && (
              <div className="flex flex-col gap-3 border-s-2 border-primary/30 ps-4">
                <OwnTextInput
                  small
                  label={w("form.meetingOtherName", { city: name })}
                  hint={w("form.meetingOtherNameHint")}
                  value={mine?.name}
                  range={LIMITS.ownName}
                  invalid={w("form.placeNameInvalid")}
                  onChange={(next) => writeOwn(city, { name: next })}
                />
                <MapLinkInput
                  label={w("form.meetingOtherMap")}
                  hint={w("form.meetingOtherMapHint")}
                  invalid={w("form.meetingOtherMapInvalid")}
                  value={mine?.map}
                  disabled={!mine}
                  onChange={(map) => writeOwn(city, { map })}
                />
              </div>
            )}
          </div>
        );
      })}
      <MissingItem kind="meeting_point" />
    </section>
  );
}

/** Spec 0040: a Google Maps link, optional; any other address is refused. */
function MapLinkInput({
  label,
  hint,
  invalid,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  invalid: string;
  value: string | undefined;
  disabled: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState(false);
  const commit = () => {
    const text = draft.trim();
    if (text === "") {
      setError(false);
      return onChange(undefined);
    }
    const ok = isMapUrl(text);
    setError(!ok);
    if (ok && text !== value) onChange(text);
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-small text-ink-muted">
        {hint}
      </p>
      <input
        id={id}
        type="url"
        dir="ltr"
        inputMode="url"
        value={draft}
        disabled={disabled}
        maxLength={MAP_URL_MAX}
        aria-describedby={`${id}-hint`}
        aria-invalid={error}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        className="min-h-11 min-w-0 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
      />
      {error && (
        <p className="text-small font-semibold text-danger" role="alert">
          {invalid}
        </p>
      )}
    </div>
  );
}

/** The rental of each activity's equipment that is not in the price. */
function GearPricesField() {
  const { answers, set, options, w, locale } = useTripForm();
  const needed = gearNeeded(answers, options);
  const save = (activity: string, egp: number | undefined) =>
    set(
      "gearPrices",
      needed.flatMap(({ code }) => {
        const price = code === activity ? egp : gearPrice(answers, code);
        return price === undefined ? [] : [{ id: code, egp: price }];
      }),
    );
  return (
    <section aria-labelledby="question-gearPrices" className="flex flex-col gap-4">
      <div data-ask="" className="flex flex-col gap-1">
        <h3 id="question-gearPrices" className={questionClass}>
          {w("questions.gearPrices.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.gearPrices.why")}</p>
      </div>
      {needed.map((activity) => {
        const gear = (locale === "ar" ? activity.gearAr : activity.gear) ?? "";
        return (
          <NumberInput
            key={activity.code}
            small
            label={w("form.gearPrice", { gear: gear.charAt(0).toUpperCase() + gear.slice(1) })}
            unit={w("form.unitEgp")}
            value={gearPrice(answers, activity.code)}
            range={LIMITS.egp}
            onChange={(egp) => save(activity.code, egp)}
          />
        );
      })}
    </section>
  );
}

/** The plan changed after the packing list was made: what it needs now, and one tap to add it. */
function StillToBring({ values }: { values: readonly string[] }) {
  const { answers, set, options, w, locale } = useTripForm();
  const missing = neededBring(answers, options).filter((item) => !values.includes(item));
  if (missing.length === 0) return null;
  const items = new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(
    missing.map((item) => w(`lists.bring.${item}.label`)),
  );
  return (
    <Notice tone="info" className="flex flex-wrap items-center gap-3">
      <span>{w("form.bringNeeded", { items })}</span>
      <Button
        variant="secondary"
        onClick={() => set("bring", [...values, ...missing] as Answers["bring"])}
      >
        {w("form.bringAdd")}
      </Button>
    </Notice>
  );
}
