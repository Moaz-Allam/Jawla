"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { CloseIcon, PlusIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { Stepper } from "@/components/ui/stepper";
import { useFormAction } from "@/components/ui/use-form-action";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { type CustomRequestState, sendCustomRequest } from "@/lib/custom-trips/actions";
import type { Named } from "@/lib/custom-trips/queries";
import { GROUP_RULES, GROUP_TYPES, type GroupType } from "@/lib/custom-trips/groups";
import { formatTripDate } from "@/lib/departures/time";
import { formatNumber } from "@/lib/trips/format";

// The custom trip request (spec 0033 AC-2 to AC-4): taps where a list can answer, one date, and a few
// words of the customer's own. What the group decides (a couple is two adults) is not asked. The server
// and the database check everything again; every refused answer is marked and the first one gets focus.

const limits = platform.customTrips;

type Choice = { value: string; label: string };

export function RequestForm({
  locale,
  options,
  cities,
  stays,
  currencies,
  currency,
  firstDate,
  lastDate,
}: {
  locale: AppLocale;
  options: { places: Named[]; activities: Named[] };
  cities: Choice[];
  stays: Choice[];
  currencies: Choice[];
  /** The currency the visitor reads prices in. */
  currency: string;
  firstDate: string;
  lastDate: string;
}) {
  const t = useTranslations("customTrips");
  const formRef = useRef<HTMLFormElement>(null);
  const { state, pending, onSubmit, ready } = useFormAction<CustomRequestState>(
    sendCustomRequest,
    null,
  );
  // Answers touched since the last send: their old error no longer applies.
  // Kept while a new send is on its way, so a corrected answer does not turn red again.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    setTouched(new Set());
  }
  const [nights, setNights] = useState("");
  const [group, setGroup] = useState<GroupType | null>(null);
  const [adults, setAdults] = useState(2);
  const [ages, setAges] = useState<string[]>([]);
  const [own, setOwn] = useState<{ key: number; text: string }[]>([]);
  const nextKey = useRef(0);

  const number = (value: number) => formatNumber(value, locale);
  const touch = (name: string) => setTouched((names) => new Set(names).add(name));
  const fields = state && !state.ok ? (state.fields ?? {}) : {};
  const message = (code: string) =>
    t.has(`errors.${code}`)
      ? t(`errors.${code}`, {
          lead: number(limits.leadDays),
          min: number(limits.ownActivities.minLength),
          max: number(limits.ownActivities.maxLength),
          number: number(
            code === "too_many_requests"
              ? limits.requestsPerDay
              : code === "too_many_activities"
                ? limits.maxActivities
                : limits.maxPeople,
          ),
        })
      : t("errors.unavailable");
  /** The error of an answer (`childAges.1` for the second age), until that answer changes. */
  const errorOf = (path: string, name = path) =>
    fields[path] && !touched.has(name) ? message(fields[path]) : undefined;

  useEffect(() => {
    if (!state || state.ok) return;
    const first = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-invalid="true"]',
    );
    // Centred, so the sticky header never covers it.
    first?.scrollIntoView({ block: "center" });
    first?.focus({ preventScroll: true });
  }, [state]);

  const rule = group ? GROUP_RULES[group] : null;
  const shownAdults = rule?.adults ?? adults;
  const shownAges = rule?.children ? ages : [];
  const people = shownAdults + shownAges.length;
  const sleepsOver = Number(nights) > 0;

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={onSubmit}
      onChange={(event) => touch((event.target as unknown as HTMLInputElement).name)}
      data-ph-mask
      className="ph-no-capture flex flex-col gap-4"
    >
      <input type="hidden" name="locale" value={locale} />

      <Part title={t("form.when")}>
        <Field
          name="tripDate"
          type="date"
          label={t("form.date")}
          hint={t("form.dateHint", {
            first: formatTripDate(firstDate, locale),
            last: formatTripDate(lastDate, locale),
          })}
          min={firstDate}
          max={lastDate}
          required
          error={errorOf("tripDate")}
        />
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink">
          <input type="checkbox" name="flexible" className="size-5 accent-primary" />
          {t("form.flexible", { days: number(limits.flexibleDays) })}
        </label>
        <SelectField
          name="nights"
          label={t("form.length")}
          required
          value={nights}
          onChange={(event) => setNights(event.target.value)}
          error={errorOf("nights")}
        >
          <option value="">{t("form.choose")}</option>
          <option value="0">{t("form.sameDay")}</option>
          {Array.from({ length: limits.maxNights }, (_, index) => index + 1).map((count) => (
            <option key={count} value={count}>
              {t("form.nights", { count, number: number(count) })}
            </option>
          ))}
        </SelectField>
      </Part>

      <Part title={t("form.where")}>
        <SelectField
          name="city"
          label={t("form.city")}
          hint={t("form.cityHint")}
          required
          defaultValue=""
          error={errorOf("city")}
        >
          <option value="">{t("form.choose")}</option>
          {cities.map((city) => (
            <option key={city.value} value={city.value}>
              {city.label}
            </option>
          ))}
        </SelectField>
        <Picks
          name="place"
          label={t("form.places")}
          hint={t("form.placesHint")}
          items={options.places}
          error={
            state && !state.ok && state.code === "no_agency" && !touched.has("place")
              ? message("no_agency")
              : errorOf("destinationIds", "place")
          }
        />
      </Part>

      <Part title={t("form.who")}>
        <Choices
          name="groupType"
          label={t("form.group")}
          choices={GROUP_TYPES.map((type) => ({ value: type, label: t(`group.${type}`) }))}
          error={errorOf("groupType")}
          onPick={(value) => {
            setGroup(value as GroupType);
            // Children named before a change of group come back with the family: never past the limit.
            if (GROUP_RULES[value as GroupType].children) {
              setAdults((count) => Math.min(count, limits.maxPeople - ages.length));
            }
            touch("adults");
          }}
        />
        <input type="hidden" name="adults" value={shownAdults} />
        <div
          tabIndex={-1}
          data-invalid={errorOf("adults") ? true : undefined}
          className="flex flex-col gap-5 outline-none"
        >
          {rule?.adults != null ? (
            <p className="text-body text-ink">
              {t(group === "solo" ? "form.soloFixed" : "form.coupleFixed")}
            </p>
          ) : (
            rule && (
              <Stepper
                id="request-adults"
                label={t("form.adults")}
                value={adults}
                locale={locale}
                canDecrease={adults > 1}
                canIncrease={people < limits.maxPeople}
                decreaseLabel={t("form.fewer", { label: t("form.adults") })}
                increaseLabel={t("form.more", { label: t("form.adults") })}
                onChange={(value) => {
                  setAdults(value);
                  touch("adults");
                }}
              />
            )
          )}
          {rule?.children && (
            <>
              <Stepper
                id="request-children"
                label={t("form.children")}
                hint={t("form.childrenHint", { age: number(limits.maxChildAge) })}
                value={ages.length}
                locale={locale}
                canDecrease={ages.length > 0}
                canIncrease={people < limits.maxPeople}
                decreaseLabel={t("form.fewer", { label: t("form.children") })}
                increaseLabel={t("form.more", { label: t("form.children") })}
                onChange={(count) => {
                  setAges((old) => (count > old.length ? [...old, ""] : old.slice(0, count)));
                  touch("adults");
                }}
              />
              {ages.length > 0 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {ages.map((age, index) => (
                    <SelectField
                      key={index}
                      id={`request-age-${index}`}
                      name="childAge"
                      label={t("form.childAge", { number: number(index + 1) })}
                      required
                      value={age}
                      onChange={(event) =>
                        setAges((old) =>
                          old.map((value, at) => (at === index ? event.target.value : value)),
                        )
                      }
                      error={age === "" ? errorOf(`childAges.${index}`, "none") : undefined}
                    >
                      <option value="">{t("form.choose")}</option>
                      {Array.from({ length: limits.maxChildAge + 1 }, (_, value) => (
                        <option key={value} value={value}>
                          {value === 0 ? t("form.underOne") : number(value)}
                        </option>
                      ))}
                    </SelectField>
                  ))}
                </div>
              )}
            </>
          )}
          <p className="text-small text-ink-muted">
            {t("form.peopleMax", { number: number(limits.maxPeople) })}
          </p>
          <ErrorLine text={errorOf("adults")} />
        </div>
      </Part>

      <Part title={t("form.what")}>
        <Picks
          name="activity"
          label={t("form.activities")}
          hint={t("form.activitiesHint")}
          items={options.activities}
          error={touched.has("ownActivity") ? undefined : errorOf("activities", "activity")}
        />
        <div
          tabIndex={-1}
          data-invalid={errorOf("ownActivities", "ownActivity") ? true : undefined}
          className="flex flex-col gap-3 outline-none"
        >
          <div>
            <p className="text-small font-semibold text-ink">{t("form.own")}</p>
            <p className="text-small text-ink-muted">
              {t("form.ownHint", { number: number(limits.ownActivities.max) })}
            </p>
          </div>
          {own.map((idea, index) => (
            <div key={idea.key} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Field
                  id={`request-own-${idea.key}`}
                  name="ownActivity"
                  label={t("form.ownLabel", { number: number(index + 1) })}
                  maxLength={limits.ownActivities.maxLength}
                  value={idea.text}
                  autoFocus
                  dir="auto"
                  autoComplete="off"
                  onChange={(event) =>
                    setOwn((old) =>
                      old.map((item) =>
                        item.key === idea.key ? { ...item, text: event.target.value } : item,
                      ),
                    )
                  }
                  error={errorOf(`ownActivities.${index}`, "ownActivity")}
                />
              </div>
              <button
                type="button"
                aria-label={t("form.removeOwn", { number: number(index + 1) })}
                onClick={() => {
                  setOwn((old) => old.filter((item) => item.key !== idea.key));
                  touch("ownActivity");
                }}
                className="mt-7 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <CloseIcon />
              </button>
            </div>
          ))}
          <ErrorLine text={errorOf("ownActivities", "ownActivity")} />
          {own.length < limits.ownActivities.max && (
            <Button
              variant="secondary"
              className="w-full px-5 sm:w-fit"
              disabled={!ready}
              onClick={() => setOwn((old) => [...old, { key: nextKey.current++, text: "" }])}
            >
              <PlusIcon />
              {t("form.addOwn")}
            </Button>
          )}
        </div>
      </Part>

      <Part title={t("form.extras")} hint={t("form.extrasHint")}>
        {sleepsOver && (
          <SelectField name="stay" label={t("form.stay")} defaultValue="" error={errorOf("stay")}>
            <option value="">{t("form.noPreference")}</option>
            {stays.map((stay) => (
              <option key={stay.value} value={stay.value}>
                {stay.label}
              </option>
            ))}
          </SelectField>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            name="budget"
            label={t("form.budget")}
            hint={t("form.budgetHint")}
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            dir="ltr"
            className="rtl:text-end"
            error={errorOf("budget") ?? errorOf("budgetCurrency", "budget")}
          />
          <SelectField name="budgetCurrency" label={t("form.currency")} defaultValue={currency}>
            {currencies.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </SelectField>
        </div>
      </Part>

      {state && !state.ok && !pending && <Notice tone="error">{message(state.code)}</Notice>}
      <Button
        type="submit"
        disabled={!ready}
        pending={pending}
        pendingLabel={t("form.sending")}
        className="w-full sm:w-fit sm:px-8"
      >
        {t("form.send")}
      </Button>
    </form>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 rounded-card bg-muted p-5 md:p-8">
      <div>
        <h2 id={id} className="text-h3 font-semibold text-ink">
          {title}
        </h2>
        {hint && <p className="text-small text-ink-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const chip =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-ink-muted/40 bg-surface px-3.5 py-2 text-small text-ink transition-colors hover:border-primary has-checked:border-primary has-checked:bg-primary/5 has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary";

function Group({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <fieldset
      tabIndex={-1}
      data-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      className="flex min-w-0 flex-col outline-none"
    >
      <legend className="mb-2.5 p-0">
        <span className="block text-small font-semibold text-ink">{label}</span>
        {hint && <span className="block text-small text-ink-muted">{hint}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">{children}</div>
      <ErrorLine id={`${id}-error`} text={error} />
    </fieldset>
  );
}

function ErrorLine({ id, text }: { id?: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <p id={id} className="mt-1.5 text-small font-semibold text-danger">
      {text}
    </p>
  );
}

function Choices({
  name,
  label,
  choices,
  error,
  onPick,
}: {
  name: string;
  label: string;
  choices: Choice[];
  error?: string;
  onPick: (value: string) => void;
}) {
  return (
    <Group label={label} error={error}>
      {choices.map((choice) => (
        <label key={choice.value} className={chip}>
          <input
            type="radio"
            name={name}
            value={choice.value}
            onChange={() => onPick(choice.value)}
            className="size-4 accent-primary outline-none"
          />
          {choice.label}
        </label>
      ))}
    </Group>
  );
}

function Picks({
  name,
  label,
  hint,
  items,
  error,
}: {
  name: string;
  label: string;
  hint: string;
  items: Named[];
  error?: string;
}) {
  return (
    <Group label={label} hint={hint} error={error}>
      {items.map((item) => (
        <label key={item.id} className={chip}>
          <input
            type="checkbox"
            name={name}
            value={item.id}
            className="size-4 accent-primary outline-none"
          />
          <span lang={item.lang}>{item.name}</span>
        </label>
      ))}
    </Group>
  );
}
