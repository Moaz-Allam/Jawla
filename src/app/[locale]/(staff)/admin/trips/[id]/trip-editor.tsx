"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from "@/components/ui/icons";
import { Field, SelectField, TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import { SLUG_MAX } from "@/lib/admin/schemas";
import { AUDIENCE_VALUES, type Audience, audienceList, MAP_URL_MAX } from "@/lib/trips/audience";
import { formatLocalDate } from "@/lib/departures/time";
import { moveInOrder } from "@/lib/trips/content";
import { type TripActionResult, updateTrip } from "@/lib/trips/actions";
import type { TripEditorData } from "@/lib/trips/queries";
import {
  DESCRIPTION_MAX,
  EXTRA_COST_LABEL_MAX,
  EXTRA_COSTS_MAX,
  INCLUSION_KEYS,
  type InclusionKey,
  ITINERARY_MAX,
  OTHER_ITEM_MAX,
  NOTE_MAX,
  NOTES_MAX,
  OTHER_ITEMS_MAX,
  PICKUP_AREA_MAX,
  PICKUP_INSTRUCTIONS_MAX,
  DEPARTURE_LOCATION_MAX,
  TRANSPORT_TEXT_MAX,
  STEP_DETAILS_MAX,
  STEP_TITLE_MAX,
  SUMMARY_MAX,
  TITLE_MAX,
  type UpdateTripInput,
} from "@/lib/trips/schemas";
import { useActionError } from "../../use-action-error";
import { useEditorDirty } from "./editor-dirty";

type Keyed<T> = T & { key: string };
type Step = Keyed<{
  day: string;
  time: string;
  title: string;
  details: string;
  /** Spec 0025: an optional activity and its price per person in whole EGP. */
  optional: boolean;
  amount: string;
}>;
type Cost = Keyed<{ label: string; mandatory: boolean; per: "person" | "booking"; amount: string }>;
type Item = Keyed<{ text: string }>;
type InclusionChoice = "included" | "not_included" | "";

type EditorState = {
  title: string;
  slug: string;
  destinationId: string;
  summary: string;
  description: string;
  titleAr: string;
  summaryAr: string;
  descriptionAr: string;
  price: string;
  childPrice: string;
  childMaxAge: string;
  durationMode: "none" | "hours" | "days";
  hours: string;
  days: string;
  nights: string;
  inclusions: Record<InclusionKey, InclusionChoice>;
  includedOther: Item[];
  notIncludedOther: Item[];
  notes: Item[];
  itinerary: Step[];
  extraCosts: Cost[];
  pickupArea: string;
  pickupInstructions: string;
  departureLocation: string;
  transportToDestination: string;
  transportAtDestination: string;
  meetingPointMapUrl: string;
  audience: Audience[];
  minAge: string;
  isFeatured: boolean;
  unlimitedSeats: boolean;
};

type FieldKey =
  | "title"
  | "slug"
  | "destinationId"
  | "summary"
  | "description"
  | "titleAr"
  | "summaryAr"
  | "descriptionAr"
  | "price"
  | "childPrice"
  | "childMaxAge"
  | "duration"
  | "includedOther"
  | "notIncludedOther"
  | "notes"
  | "itinerary"
  | "extraCosts"
  | "pickupArea"
  | "pickupInstructions"
  | "departureLocation"
  | "transportToDestination"
  | "transportAtDestination"
  | "meetingPointMapUrl"
  | "audience"
  | "minAge";

const FIELD_CODES: Record<string, FieldKey> = {
  invalid_title: "title",
  invalid_slug: "slug",
  slug_taken: "slug",
  slug_locked: "slug",
  invalid_destination: "destinationId",
  invalid_summary: "summary",
  invalid_description: "description",
  invalid_title_ar: "titleAr",
  invalid_summary_ar: "summaryAr",
  invalid_description_ar: "descriptionAr",
  invalid_price: "price",
  invalid_child_price: "childPrice",
  child_price_incomplete: "childPrice",
  child_price_above_adult: "childPrice",
  invalid_child_age: "childMaxAge",
  invalid_duration: "duration",
  invalid_included_items: "includedOther",
  invalid_not_included_items: "notIncludedOther",
  invalid_itinerary: "itinerary",
  invalid_step_amount: "itinerary",
  invalid_trip_notes: "notes",
  invalid_extra_costs: "extraCosts",
  invalid_extra_cost_amount: "extraCosts",
  extra_cost_amount_required: "extraCosts",
  invalid_pickup_area: "pickupArea",
  invalid_pickup_instructions: "pickupInstructions",
  invalid_departure_location: "departureLocation",
  invalid_transport_to_destination: "transportToDestination",
  invalid_transport_at_destination: "transportAtDestination",
  invalid_map_url: "meetingPointMapUrl",
  invalid_audience: "audience",
  invalid_min_age: "minAge",
  min_age_above_child_age: "minAge",
};

/** Keys for rows added in the browser; rows loaded from the server use stable index keys. */
const newKey = () => crypto.randomUUID();

function initialState(trip: TripEditorData): EditorState {
  const egp = (piasters: number | undefined | null) =>
    piasters === null || piasters === undefined ? "" : String(piasters / 100);
  return {
    title: trip.title,
    slug: trip.slug,
    destinationId: trip.destination.id,
    summary: trip.summary ?? "",
    description: trip.description ?? "",
    titleAr: trip.title_ar ?? "",
    summaryAr: trip.summary_ar ?? "",
    descriptionAr: trip.description_ar ?? "",
    price: egp(trip.price_per_person_piasters),
    childPrice: egp(trip.child_price_per_person_piasters),
    childMaxAge: trip.child_max_age === null ? "" : String(trip.child_max_age),
    durationMode:
      trip.duration_hours !== null ? "hours" : trip.duration_days !== null ? "days" : "none",
    hours: trip.duration_hours === null ? "" : String(trip.duration_hours),
    days: trip.duration_days === null ? "" : String(trip.duration_days),
    nights: trip.duration_nights === null ? "" : String(trip.duration_nights),
    inclusions: Object.fromEntries(
      INCLUSION_KEYS.map((key) => [key, trip[`incl_${key}`] ?? ""]),
    ) as Record<InclusionKey, InclusionChoice>,
    includedOther: trip.included_other.map((text, index) => ({ key: `in${index}`, text })),
    notIncludedOther: trip.not_included_other.map((text, index) => ({ key: `out${index}`, text })),
    notes: trip.notes.map((text, index) => ({ key: `note${index}`, text })),
    itinerary: trip.itinerary.map((step, index) => ({
      key: `step${index}`,
      day: step.day === undefined ? "" : String(step.day),
      time: step.time ?? "",
      title: step.title,
      details: step.details ?? "",
      optional: step.optional === true,
      amount: egp(step.amount_piasters ?? null),
    })),
    extraCosts: trip.extra_costs.map((cost, index) => ({
      key: `cost${index}`,
      label: cost.label,
      mandatory: cost.mandatory,
      per: cost.per,
      amount: egp(cost.amount_piasters),
    })),
    pickupArea: trip.pickup_area ?? "",
    pickupInstructions: trip.pickup_instructions ?? "",
    departureLocation: trip.departure_location ?? "",
    transportToDestination: trip.transport_to_destination ?? "",
    transportAtDestination: trip.transport_at_destination ?? "",
    meetingPointMapUrl: trip.meeting_point_map_url ?? "",
    audience: audienceList(trip.audience),
    minAge: trip.min_age === null ? "" : String(trip.min_age),
    isFeatured: trip.is_featured,
    unlimitedSeats: trip.unlimited_seats,
  };
}

function toInput(id: string, state: EditorState): UpdateTripInput {
  return {
    id,
    title: state.title,
    slug: state.slug,
    destinationId: state.destinationId,
    summary: state.summary,
    description: state.description,
    titleAr: state.titleAr,
    summaryAr: state.summaryAr,
    descriptionAr: state.descriptionAr,
    pricePerPersonEgp: state.price,
    childPriceEgp: state.childPrice,
    childMaxAge: state.childMaxAge,
    duration: {
      mode: state.durationMode,
      hours: state.hours,
      days: state.days,
      nights: state.nights,
    },
    inclusions: state.inclusions,
    includedOther: state.includedOther.map((item) => item.text),
    notIncludedOther: state.notIncludedOther.map((item) => item.text),
    notes: state.notes.map((item) => item.text),
    itinerary: state.itinerary.map(({ day, time, title, details, optional, amount }) => ({
      day,
      time,
      title,
      details,
      optional,
      // A price stays with its step only while the step is optional.
      amountEgp: optional ? amount : "",
    })),
    extraCosts: state.extraCosts.map(({ label, mandatory, per, amount }) => ({
      label,
      mandatory,
      per,
      amountEgp: amount,
    })),
    pickupArea: state.pickupArea,
    pickupInstructions: state.pickupInstructions,
    departureLocation: state.departureLocation,
    transportToDestination: state.transportToDestination,
    transportAtDestination: state.transportAtDestination,
    meetingPointMapUrl: state.meetingPointMapUrl,
    audience: state.audience,
    minAge: state.minAge,
    isFeatured: state.isFeatured,
    unlimitedSeats: state.unlimitedSeats,
  };
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      <div>
        <h2 id={id} className="text-h2 font-bold text-ink md:text-h2-lg">
          {title}
        </h2>
        {intro && <p className="mt-1 max-w-2xl text-small text-ink-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

const iconButton =
  "inline-flex size-11 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40 disabled:hover:bg-transparent";

/** A field group's error, shown under its heading and announced. */
function GroupError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} role="alert" className="text-small font-semibold text-danger">
      {error}
    </p>
  );
}

// AC-3, AC-4: every editable field, saved together. Long text is plain text (no links or HTML).
export function TripEditor({
  trip,
  destinations,
  slugLocked,
  canFeature = true,
}: {
  trip: TripEditorData;
  destinations: { id: string; name: string }[];
  slugLocked: boolean;
  /** Only admins feature a trip on the home page (owner 2026-12-11). */
  canFeature?: boolean;
}) {
  const t = useTranslations("admin.trips.editor");
  const tTrip = useTranslations("trip.inclusion");
  const tAudience = useTranslations("trip.audience");
  const tReady = useTranslations("admin.trips.readiness");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const { dirty, setDirty } = useEditorDirty();
  const [state, setState] = useState(() => initialState(trip));
  const [result, setResult] = useState<TripActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function update(patch: Partial<EditorState>) {
    setState((current) => ({ ...current, ...patch }));
    setDirty(true);
    setResult(null);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput(trip.id, state);
    startTransition(async () => {
      const outcome = await updateTrip(input);
      setResult(outcome);
      if (outcome.ok) {
        setDirty(false);
        router.refresh();
      }
    });
  }

  const error = result && !result.ok ? result.code : null;
  const errorField = error ? FIELD_CODES[error] : undefined;
  const floor = result && !result.ok && "floor" in result ? result.floor : 0;
  const conflictDate = result && !result.ok && "date" in result ? formatLocalDate(result.date) : "";
  const errorFor = (field: FieldKey) =>
    errorField === field && error ? message(error) : undefined;
  const missing = result && !result.ok && "missing" in result ? result.missing : null;

  function listEditor(
    field: "includedOther" | "notIncludedOther" | "notes",
    label: string,
    options: { hint?: string; max?: number; itemMax?: number } = {},
  ) {
    const items = state[field];
    const max = options.max ?? OTHER_ITEMS_MAX;
    const groupId = `${field}-label`;
    return (
      <fieldset className="flex flex-col gap-3" aria-describedby={`${field}-hint ${field}-error`}>
        <legend id={groupId} className="text-small font-semibold text-ink">
          {label}
        </legend>
        <p id={`${field}-hint`} className="text-small text-ink-muted">
          {options.hint ?? t("otherHint")}
        </p>
        <GroupError id={`${field}-error`} error={errorFor(field)} />
        <ul className="flex flex-col gap-2">
          {items.map((item, index) => (
            <li key={item.key} className="flex items-center gap-2">
              <input
                aria-label={t("item", { number: index + 1 })}
                value={item.text}
                maxLength={options.itemMax ?? OTHER_ITEM_MAX}
                lang="en"
                onChange={(event) =>
                  update({
                    [field]: items.map((other) =>
                      other.key === item.key ? { ...other, text: event.target.value } : other,
                    ),
                  })
                }
                className="min-h-11 w-full rounded-control border border-ink-muted bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              />
              <button
                type="button"
                className={iconButton}
                aria-label={t("removeItem", { number: index + 1 })}
                onClick={() => update({ [field]: items.filter((other) => other.key !== item.key) })}
              >
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
        <div>
          <Button
            variant="secondary"
            disabled={items.length >= max}
            onClick={() => update({ [field]: [...items, { key: newKey(), text: "" }] })}
          >
            {t("addItem")}
          </Button>
        </div>
      </fieldset>
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-8" noValidate>
      <Section id="basics" title={t("basicsTitle")}>
        <div className="grid gap-5 md:grid-cols-2">
          <Field
            label={t("titleLabel")}
            name="title"
            value={state.title}
            maxLength={TITLE_MAX}
            lang="en"
            required
            onChange={(event) => update({ title: event.target.value })}
            error={errorFor("title")}
          />
          <SelectField
            label={t("destination")}
            name="destinationId"
            value={state.destinationId}
            onChange={(event) => update({ destinationId: event.target.value })}
            error={errorFor("destinationId")}
          >
            {destinations.map((destination) => (
              <option key={destination.id} value={destination.id}>
                {destination.name}
              </option>
            ))}
          </SelectField>
          <Field
            label={t("slug")}
            hint={slugLocked ? t("slugHintLocked") : t("slugHintDraft")}
            name="slug"
            value={state.slug}
            maxLength={SLUG_MAX}
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            readOnly={slugLocked}
            onChange={(event) => update({ slug: event.target.value })}
            error={errorFor("slug")}
            className={slugLocked ? "bg-bg text-ink-muted" : ""}
          />
        </div>
        <TextAreaField
          label={t("summary")}
          hint={`${t("summaryHint")} ${state.summary.trim().length} / ${SUMMARY_MAX}`}
          name="summary"
          value={state.summary}
          maxLength={SUMMARY_MAX}
          rows={2}
          lang="en"
          onChange={(event) => update({ summary: event.target.value })}
          error={errorFor("summary")}
        />
        <TextAreaField
          label={t("description")}
          hint={`${t("descriptionHint")} ${state.description.trim().length} / ${DESCRIPTION_MAX}`}
          name="description"
          value={state.description}
          maxLength={DESCRIPTION_MAX}
          rows={8}
          lang="en"
          onChange={(event) => update({ description: event.target.value })}
          error={errorFor("description")}
        />
        <div>
          <label className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="checkbox"
              name="unlimitedSeats"
              checked={state.unlimitedSeats}
              onChange={(event) => update({ unlimitedSeats: event.target.checked })}
              aria-describedby="unlimited-hint"
              className="size-5 accent-primary"
            />
            {t("unlimitedSeats")}
          </label>
          <p id="unlimited-hint" className="text-small text-ink-muted">
            {t("unlimitedSeatsHint")}
          </p>
        </div>
        {canFeature && (
          <div>
            <label className="flex min-h-11 items-center gap-3 text-body text-ink">
              <input
                type="checkbox"
                name="isFeatured"
                checked={state.isFeatured}
                onChange={(event) => update({ isFeatured: event.target.checked })}
                aria-describedby="featured-hint"
                className="size-5 accent-primary"
              />
              {t("featured")}
            </label>
            <p id="featured-hint" className="text-small text-ink-muted">
              {t("featuredHint")}
            </p>
          </div>
        )}
      </Section>

      {/* Spec 0018 AC-11: optional Arabic text for Arabic pages, typed right to left. */}
      <Section id="arabic" title={t("arabicTitle")} intro={t("arabicIntro")}>
        <Field
          label={t("titleArLabel")}
          name="titleAr"
          value={state.titleAr}
          maxLength={TITLE_MAX}
          lang="ar"
          dir="rtl"
          onChange={(event) => update({ titleAr: event.target.value })}
          error={errorFor("titleAr")}
        />
        <TextAreaField
          label={t("summaryArLabel")}
          hint={`${state.summaryAr.trim().length} / ${SUMMARY_MAX}`}
          name="summaryAr"
          value={state.summaryAr}
          maxLength={SUMMARY_MAX}
          rows={2}
          lang="ar"
          dir="rtl"
          onChange={(event) => update({ summaryAr: event.target.value })}
          error={errorFor("summaryAr")}
        />
        <TextAreaField
          label={t("descriptionArLabel")}
          hint={`${state.descriptionAr.trim().length} / ${DESCRIPTION_MAX}`}
          name="descriptionAr"
          value={state.descriptionAr}
          maxLength={DESCRIPTION_MAX}
          rows={8}
          lang="ar"
          dir="rtl"
          onChange={(event) => update({ descriptionAr: event.target.value })}
          error={errorFor("descriptionAr")}
        />
      </Section>

      <Section id="price-duration" title={t("priceTitle")}>
        <div className="grid gap-5 md:grid-cols-2">
          <Field
            label={t("price")}
            hint={t("priceHint")}
            name="price"
            value={state.price}
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            onChange={(event) => update({ price: event.target.value })}
            error={errorFor("price")}
          />
          <fieldset className="flex flex-col gap-3" aria-describedby="duration-error">
            <legend className="text-small font-semibold text-ink">{t("duration")}</legend>
            <div className="flex flex-wrap gap-2">
              {(["none", "hours", "days"] as const).map((mode) => (
                <label
                  key={mode}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3 text-small font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary ${
                    state.durationMode === mode
                      ? "border-primary bg-primary text-surface"
                      : "border-ink-muted/40 bg-surface text-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name="durationMode"
                    value={mode}
                    checked={state.durationMode === mode}
                    onChange={() => update({ durationMode: mode })}
                    className="sr-only"
                  />
                  {mode === "none"
                    ? t("durationNone")
                    : mode === "hours"
                      ? t("durationHours")
                      : t("durationDays")}
                </label>
              ))}
            </div>
            <GroupError id="duration-error" error={errorFor("duration")} />
            {state.durationMode === "hours" && (
              <Field
                label={t("hours")}
                hint={t("hoursHint")}
                name="hours"
                type="number"
                min={0.5}
                max={24}
                step={0.5}
                dir="ltr"
                value={state.hours}
                onChange={(event) => update({ hours: event.target.value })}
              />
            )}
            {state.durationMode === "days" && (
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label={t("days")}
                  hint={t("daysHint")}
                  name="days"
                  type="number"
                  min={1}
                  max={30}
                  dir="ltr"
                  value={state.days}
                  onChange={(event) => update({ days: event.target.value })}
                />
                <Field
                  label={t("nights")}
                  name="nights"
                  type="number"
                  min={0}
                  max={30}
                  dir="ltr"
                  value={state.nights}
                  onChange={(event) => update({ nights: event.target.value })}
                />
              </div>
            )}
          </fieldset>
          <Field
            label={t("childPrice")}
            hint={t("childPriceHint")}
            name="childPrice"
            value={state.childPrice}
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            onChange={(event) => update({ childPrice: event.target.value })}
            error={errorFor("childPrice")}
          />
          <Field
            label={t("childMaxAge")}
            hint={t("childMaxAgeHint")}
            name="childMaxAge"
            value={state.childMaxAge}
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            onChange={(event) => update({ childMaxAge: event.target.value })}
            error={errorFor("childMaxAge")}
          />
        </div>
      </Section>

      <Section id="inclusions" title={t("inclusionsTitle")} intro={t("inclusionsIntro")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {INCLUSION_KEYS.map((key) => (
            <SelectField
              key={key}
              label={tTrip(key)}
              name={`incl_${key}`}
              value={state.inclusions[key]}
              onChange={(event) =>
                update({
                  inclusions: {
                    ...state.inclusions,
                    [key]: event.target.value as InclusionChoice,
                  },
                })
              }
            >
              <option value="">{t("inclusionState.unset")}</option>
              <option value="included">{t("inclusionState.included")}</option>
              <option value="not_included">{t("inclusionState.not_included")}</option>
            </SelectField>
          ))}
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          {listEditor("includedOther", t("includedOther"))}
          {listEditor("notIncludedOther", t("notIncludedOther"))}
        </div>
      </Section>

      {/* Spec 0025: highlighted notes on the trip page. */}
      <Section id="notes" title={t("notesTitle")} intro={t("notesIntro")}>
        {listEditor("notes", t("notesLabel"), {
          hint: t("notesHint", { max: NOTES_MAX, length: NOTE_MAX }),
          max: NOTES_MAX,
          itemMax: NOTE_MAX,
        })}
      </Section>

      <Section id="itinerary" title={t("itineraryTitle")} intro={t("itineraryIntro")}>
        <GroupError id="itinerary-error" error={errorFor("itinerary")} />
        <ol className="flex flex-col gap-4">
          {state.itinerary.map((step, index) => {
            const setStep = (patch: Partial<Step>) =>
              update({
                itinerary: state.itinerary.map((other) =>
                  other.key === step.key ? { ...other, ...patch } : other,
                ),
              });
            const move = (direction: "up" | "down") => {
              const order = moveInOrder(
                state.itinerary.map((other) => other.key),
                step.key,
                direction,
              );
              update({
                itinerary: order.map((key) => state.itinerary.find((other) => other.key === key)!),
              });
            };
            return (
              <li key={step.key} className="rounded-card border border-ink-muted/20 bg-bg p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-body font-semibold text-ink">
                    {t("step", { number: index + 1 })}
                  </h3>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`${t("moveUp")}: ${t("step", { number: index + 1 })}`}
                      disabled={index === 0}
                      onClick={() => move("up")}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`${t("moveDown")}: ${t("step", { number: index + 1 })}`}
                      disabled={index === state.itinerary.length - 1}
                      onClick={() => move("down")}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={t("removeStep", { number: index + 1 })}
                      onClick={() =>
                        update({
                          itinerary: state.itinerary.filter((other) => other.key !== step.key),
                        })
                      }
                    >
                      <CloseIcon />
                    </button>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-[7rem_9rem_minmax(0,1fr)]">
                  <Field
                    id={`step-${step.key}-day`}
                    label={t("stepDay")}
                    name="stepDay"
                    type="number"
                    min={1}
                    max={30}
                    dir="ltr"
                    value={step.day}
                    onChange={(event) => setStep({ day: event.target.value })}
                  />
                  <Field
                    id={`step-${step.key}-time`}
                    label={t("stepTime")}
                    name="stepTime"
                    type="time"
                    dir="ltr"
                    value={step.time}
                    onChange={(event) => setStep({ time: event.target.value })}
                  />
                  <Field
                    id={`step-${step.key}-title`}
                    label={t("stepTitle")}
                    name="stepTitle"
                    maxLength={STEP_TITLE_MAX}
                    lang="en"
                    value={step.title}
                    onChange={(event) => setStep({ title: event.target.value })}
                  />
                </div>
                <div className="mt-4">
                  <TextAreaField
                    id={`step-${step.key}-details`}
                    label={t("stepDetails")}
                    name="stepDetails"
                    maxLength={STEP_DETAILS_MAX}
                    rows={2}
                    lang="en"
                    value={step.details}
                    onChange={(event) => setStep({ details: event.target.value })}
                  />
                </div>
                {/* Spec 0025: an optional activity, paid to the agency on the day. */}
                <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-end">
                  <label className="flex min-h-11 items-center gap-3 text-body text-ink">
                    <input
                      type="checkbox"
                      checked={step.optional}
                      onChange={(event) => setStep({ optional: event.target.checked })}
                      className="size-5 accent-primary"
                    />
                    {t("stepOptional")}
                  </label>
                  {step.optional && (
                    <Field
                      id={`step-${step.key}-amount`}
                      label={t("stepAmount")}
                      hint={t("stepAmountHint")}
                      name="stepAmount"
                      inputMode="numeric"
                      dir="ltr"
                      value={step.amount}
                      onChange={(event) => setStep({ amount: event.target.value })}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div>
          <Button
            variant="secondary"
            disabled={state.itinerary.length >= ITINERARY_MAX}
            onClick={() =>
              update({
                itinerary: [
                  ...state.itinerary,
                  {
                    key: newKey(),
                    day: "",
                    time: "",
                    title: "",
                    details: "",
                    optional: false,
                    amount: "",
                  },
                ],
              })
            }
          >
            {t("addStep")}
          </Button>
        </div>
      </Section>

      <Section id="extra-costs" title={t("extraCostsTitle")} intro={t("extraCostsIntro")}>
        <GroupError id="extra-costs-error" error={errorFor("extraCosts")} />
        <ol className="flex flex-col gap-4">
          {state.extraCosts.map((cost, index) => {
            const setCost = (patch: Partial<Cost>) =>
              update({
                extraCosts: state.extraCosts.map((other) =>
                  other.key === cost.key ? { ...other, ...patch } : other,
                ),
              });
            return (
              <li key={cost.key} className="rounded-card border border-ink-muted/20 bg-bg p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-body font-semibold text-ink">
                    {t("cost", { number: index + 1 })}
                  </h3>
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={t("removeCost", { number: index + 1 })}
                    onClick={() =>
                      update({
                        extraCosts: state.extraCosts.filter((other) => other.key !== cost.key),
                      })
                    }
                  >
                    <CloseIcon />
                  </button>
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_10rem_10rem]">
                  <Field
                    id={`cost-${cost.key}-label`}
                    label={t("costLabel")}
                    name="costLabel"
                    maxLength={EXTRA_COST_LABEL_MAX}
                    lang="en"
                    value={cost.label}
                    onChange={(event) => setCost({ label: event.target.value })}
                  />
                  <SelectField
                    id={`cost-${cost.key}-per`}
                    label={t("costPer")}
                    name="costPer"
                    value={cost.per}
                    onChange={(event) => setCost({ per: event.target.value as Cost["per"] })}
                  >
                    <option value="person">{t("costPerPerson")}</option>
                    <option value="booking">{t("costPerBooking")}</option>
                  </SelectField>
                  <Field
                    id={`cost-${cost.key}-amount`}
                    label={t("costAmount")}
                    hint={t("costAmountHint")}
                    name="costAmount"
                    inputMode="numeric"
                    dir="ltr"
                    value={cost.amount}
                    onChange={(event) => setCost({ amount: event.target.value })}
                  />
                </div>
                <label className="mt-3 flex min-h-11 items-center gap-3 text-body text-ink">
                  <input
                    type="checkbox"
                    checked={cost.mandatory}
                    onChange={(event) => setCost({ mandatory: event.target.checked })}
                    className="size-5 accent-primary"
                  />
                  {t("costMandatory")}
                </label>
              </li>
            );
          })}
        </ol>
        <div>
          <Button
            variant="secondary"
            disabled={state.extraCosts.length >= EXTRA_COSTS_MAX}
            onClick={() =>
              update({
                extraCosts: [
                  ...state.extraCosts,
                  { key: newKey(), label: "", mandatory: false, per: "person", amount: "" },
                ],
              })
            }
          >
            {t("addCost")}
          </Button>
        </div>
      </Section>

      {/* Owner 2026-12-21: where the trip starts, how travelers get there and move around, and the
          meeting point with an optional Google Maps link. The departure time is each date's time. */}
      <Section id="pickup" title={t("transportTitle")} intro={t("transportIntro")}>
        <Field
          label={t("departureLocation")}
          hint={t("departureLocationHint")}
          name="departureLocation"
          value={state.departureLocation}
          maxLength={DEPARTURE_LOCATION_MAX}
          lang="en"
          onChange={(event) => update({ departureLocation: event.target.value })}
          error={errorFor("departureLocation")}
        />
        <TextAreaField
          label={t("transportToDestination")}
          hint={t("transportToDestinationHint")}
          name="transportToDestination"
          value={state.transportToDestination}
          maxLength={TRANSPORT_TEXT_MAX}
          rows={3}
          lang="en"
          onChange={(event) => update({ transportToDestination: event.target.value })}
          error={errorFor("transportToDestination")}
        />
        <TextAreaField
          label={t("transportAtDestination")}
          hint={t("transportAtDestinationHint")}
          name="transportAtDestination"
          value={state.transportAtDestination}
          maxLength={TRANSPORT_TEXT_MAX}
          rows={3}
          lang="en"
          onChange={(event) => update({ transportAtDestination: event.target.value })}
          error={errorFor("transportAtDestination")}
        />
        <Field
          label={t("pickupArea")}
          hint={t("pickupAreaHint")}
          name="pickupArea"
          value={state.pickupArea}
          maxLength={PICKUP_AREA_MAX}
          lang="en"
          onChange={(event) => update({ pickupArea: event.target.value })}
          error={errorFor("pickupArea")}
        />
        <TextAreaField
          label={t("pickupInstructions")}
          hint={t("pickupInstructionsHint")}
          name="pickupInstructions"
          value={state.pickupInstructions}
          maxLength={PICKUP_INSTRUCTIONS_MAX}
          rows={4}
          lang="en"
          onChange={(event) => update({ pickupInstructions: event.target.value })}
          error={errorFor("pickupInstructions")}
        />
        <Field
          label={t("meetingPointMapUrl")}
          hint={t("meetingPointMapUrlHint")}
          name="meetingPointMapUrl"
          inputMode="url"
          dir="ltr"
          autoComplete="off"
          placeholder="https://maps.app.goo.gl/..."
          value={state.meetingPointMapUrl}
          maxLength={MAP_URL_MAX}
          onChange={(event) => update({ meetingPointMapUrl: event.target.value })}
          error={errorFor("meetingPointMapUrl")}
        />
      </Section>

      {/* Owner 2026-12-21: who the trip suits and the youngest age allowed. */}
      <Section id="audience" title={t("audienceTitle")} intro={t("audienceIntro")}>
        <fieldset className="flex flex-col gap-3" aria-describedby="audience-error">
          <legend className="text-small font-semibold text-ink">{t("audienceLabel")}</legend>
          <GroupError id="audience-error" error={errorFor("audience")} />
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {AUDIENCE_VALUES.map((value) => (
              <label
                key={value}
                className="inline-flex min-h-11 items-center gap-2 text-body text-ink"
              >
                <input
                  type="checkbox"
                  name="audience"
                  value={value}
                  checked={state.audience.includes(value)}
                  onChange={(event) =>
                    update({
                      audience: event.target.checked
                        ? audienceList([...state.audience, value])
                        : state.audience.filter((other) => other !== value),
                    })
                  }
                  className="size-5 accent-primary"
                />
                {tAudience(value)}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          label={t("minAge")}
          hint={t("minAgeHint")}
          name="minAge"
          value={state.minAge}
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          onChange={(event) => update({ minAge: event.target.value })}
          error={errorFor("minAge")}
        />
      </Section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-t border-ink-muted/20 bg-surface/95 px-4 py-3 shadow-card backdrop-blur-sm md:mx-0 md:rounded-card md:border">
        {error && !errorField && !missing && (
          <Notice tone="error">{message(error, { floor, date: conflictDate })}</Notice>
        )}
        {errorField && error && <Notice tone="error">{message(error)}</Notice>}
        {missing && (
          <Notice tone="error">
            {tReady("missingIntro")} {missing.map((item) => tReady(`items.${item}`)).join(", ")}
          </Notice>
        )}
        {result?.ok && <Notice tone="success">{t("saved")}</Notice>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-small text-ink-muted" aria-live="polite">
            {dirty ? t("unsaved") : ""}
          </p>
          <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
            {t("save")}
          </Button>
        </div>
      </div>
    </form>
  );
}
