"use client";

import { type ReactNode, useId, useState } from "react";
import { MinusIcon, PlusIcon } from "@/components/ui/icons";
import { plainDigits } from "@/lib/digits";
import { containsContact } from "@/lib/agencies/contact";
import { typedText } from "@/lib/trips/standard/answers";
import { formatNumber } from "@/lib/trips/format";
import { PRICE_CURRENCIES, type PriceCurrency } from "@/lib/trips/standard/lists";
import { useMinutesText, useTripForm } from "./context";

// The trip form's controls (spec 0031): big targets for a phone, one question each, and no text field.

export type Choice = { value: string; label: string };

const choiceClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-ink-muted/40 bg-surface px-3.5 py-2 text-body text-ink transition-colors hover:border-primary has-checked:border-primary has-checked:bg-primary/5 has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary has-disabled:cursor-default has-disabled:opacity-70";

/** One answer out of a list, shown whole: no menu to open. */
export function PickOne({
  label,
  hint,
  choices,
  value,
  onChange,
  small = false,
}: {
  label: ReactNode;
  hint?: ReactNode;
  choices: Choice[];
  value: string | undefined;
  onChange: (value: string) => void;
  /** A follow up inside another question. */
  small?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <Legend small={small} label={label} hint={hint} />
      <div className="flex flex-wrap gap-2.5">
        {choices.map((choice) => (
          <label key={choice.value} className={choiceClass}>
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
              className="size-4 accent-primary outline-none"
            />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PickSeveral({
  label,
  hint,
  choices,
  values,
  locked = [],
  full = false,
  onToggle,
  small = false,
}: {
  label: ReactNode;
  hint?: ReactNode;
  choices: Choice[];
  values: readonly string[];
  /** Ticked for good. */
  locked?: readonly string[];
  /** No more fit: only what is ticked can change. */
  full?: boolean;
  onToggle: (value: string) => void;
  small?: boolean;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <Legend small={small} label={label} hint={hint} />
      <div className="flex flex-wrap gap-2.5">
        {choices.map((choice) => (
          <label key={choice.value} className={choiceClass}>
            <input
              type="checkbox"
              checked={values.includes(choice.value)}
              disabled={values.includes(choice.value) ? locked.includes(choice.value) : full}
              onChange={() => onToggle(choice.value)}
              className="size-4 accent-primary outline-none"
            />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Legend({ label, hint, small }: { label: ReactNode; hint?: ReactNode; small: boolean }) {
  return (
    <legend data-ask={small ? undefined : ""} className="mb-3 flex flex-col gap-1 p-0">
      <span className={small ? "text-small font-semibold text-ink" : questionClass}>{label}</span>
      {hint && <span className="text-small text-ink-muted">{hint}</span>}
    </legend>
  );
}

/**
 * How a question is asked above its control. The wrapper with `data-ask` holds the ask and its hint: the
 * trip helper (spec 0038) says both in its own message and keeps these for screen readers only.
 */
export const questionClass = "text-body font-bold text-ink md:text-h3";

/** A whole number. An answer outside the range is not kept, and the range is said. */
export function NumberInput({
  label,
  hint,
  unit,
  value,
  range,
  step,
  onChange,
  small = false,
  currency,
}: {
  label: string;
  hint?: string;
  unit: string;
  value: number | undefined;
  range: { min: number; max: number };
  /** Shows less and more buttons that move by this much. */
  step?: number;
  onChange: (value: number | undefined) => void;
  small?: boolean;
  /** Spec 0039: the unit is a choice of currency, in place of `unit`. */
  currency?: {
    value: PriceCurrency;
    onChange: (currency: PriceCurrency) => void;
  };
}) {
  const { w, locale } = useTripForm();
  const id = useId();
  // What is typed, kept while it is not (yet) an answer.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? (value === undefined ? "" : String(value));
  const outside = typed !== null && typed !== "";

  const change = (text: string) => {
    const number = /^\d+$/.test(text) ? Number(text) : null;
    const valid = number !== null && number >= range.min && number <= range.max;
    setTyped(valid ? null : text);
    onChange(valid ? number : undefined);
  };
  const move = (by: number) => {
    const from = value ?? (by > 0 ? range.min - by : range.max - by);
    change(String(Math.min(range.max, Math.max(range.min, from + by))));
  };
  const button =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-ink-muted/40 bg-surface text-primary hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";

  return (
    <div className="flex flex-col gap-3">
      <div data-ask={small ? undefined : ""} className="flex flex-col gap-1">
        <label htmlFor={id} className={small ? "text-small font-semibold text-ink" : questionClass}>
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-small text-ink-muted">
            {hint}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {step && (
          <button
            type="button"
            aria-label={`${w("form.less")}: ${label}`}
            disabled={value !== undefined && value <= range.min}
            onClick={() => move(-step)}
            className={button}
          >
            <MinusIcon />
          </button>
        )}
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          value={shown}
          onChange={(event) => change(plainDigits(event.target.value))}
          aria-invalid={outside || undefined}
          aria-describedby={
            [hint ? `${id}-hint` : "", outside ? `${id}-range` : ""].join(" ").trim() || undefined
          }
          className="min-h-11 w-28 rounded-field border border-ink-muted bg-surface px-3 text-center text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger"
        />
        {step && (
          <button
            type="button"
            aria-label={`${w("form.more")}: ${label}`}
            disabled={value !== undefined && value >= range.max}
            onClick={() => move(step)}
            className={button}
          >
            <PlusIcon />
          </button>
        )}
        {currency ? (
          <select
            aria-label={w("form.currencyOf", { price: label })}
            value={currency.value}
            onChange={(event) => currency.onChange(event.target.value as PriceCurrency)}
            className="min-h-11 rounded-field border border-ink-muted bg-surface px-2 text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
          >
            {PRICE_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-small text-ink-muted">{unit}</span>
        )}
      </div>
      {outside && (
        <p id={`${id}-range`} role="alert" className="text-small font-semibold text-danger">
          {w("form.between", {
            min: formatNumber(range.min, locale),
            max: formatNumber(range.max, locale),
          })}
        </p>
      )}
    </div>
  );
}

/** How long something takes, as hours and minutes; the answer is one number of minutes. */
export function DurationInput({
  label,
  hint,
  value,
  range,
  onChange,
  small = false,
}: {
  label: string;
  hint?: string;
  /** In minutes. */
  value: number | undefined;
  range: { min: number; max: number };
  onChange: (value: number | undefined) => void;
  small?: boolean;
}) {
  const { w } = useTripForm();
  const minutesText = useMinutesText();
  const id = useId();
  // What is typed, kept until both fields are left: "90 minutes" then reads as 1 hour 30.
  const [typed, setTyped] = useState<{ hours: string; minutes: string } | null>(null);
  const shown =
    typed ??
    (value === undefined
      ? { hours: "", minutes: "" }
      : { hours: String(Math.floor(value / 60)), minutes: String(value % 60) });
  const read = ({ hours, minutes }: { hours: string; minutes: string }) => {
    if (hours === "" && minutes === "") return null;
    if (!/^\d*$/.test(hours + minutes)) return Number.NaN;
    return Number(hours) * 60 + Number(minutes);
  };
  const valid = (total: number | null): total is number =>
    total !== null && total >= range.min && total <= range.max;
  const total = typed ? read(typed) : (value ?? null);
  const outside = total !== null && !valid(total);

  const change = (next: { hours: string; minutes: string }) => {
    setTyped(next);
    const minutes = read(next);
    onChange(valid(minutes) ? minutes : undefined);
  };

  return (
    <fieldset
      className="flex min-w-0 flex-col gap-3"
      aria-describedby={outside ? `${id}-range` : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !outside) setTyped(null);
      }}
    >
      <Legend small={small} label={label} hint={hint} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {(["hours", "minutes"] as const).map((unit) => (
          <label key={unit} className="flex items-center gap-2 text-small text-ink-muted">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              value={shown[unit]}
              onChange={(event) => change({ ...shown, [unit]: plainDigits(event.target.value) })}
              aria-invalid={outside || undefined}
              className="min-h-11 w-16 rounded-field border border-ink-muted bg-surface px-3 text-center text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger"
            />
            {w(`form.${unit}`)}
          </label>
        ))}
      </div>
      {outside && (
        <p id={`${id}-range`} role="alert" className="text-small font-semibold text-danger">
          {w("form.between", { min: minutesText(range.min), max: minutesText(range.max) })}
        </p>
      )}
    </fieldset>
  );
}

export function TimeInput({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <div data-ask="" className="flex flex-col gap-1">
        <label htmlFor={id} className={questionClass}>
          {label}
        </label>
        <p id={`${id}-hint`} className="text-small text-ink-muted">
          {hint}
        </p>
      </div>
      <input
        id={id}
        type="time"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value.slice(0, 5) || undefined)}
        aria-describedby={`${id}-hint`}
        className="min-h-11 w-40 rounded-field border border-ink-muted bg-surface px-3 text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
      />
    </div>
  );
}

/**
 * Spec 0035: a short text in the agency's own words, saved when it leaves the field. One line, with no
 * phone number, email or link: the server refuses the same.
 */
export function OwnTextInput({
  label,
  hint,
  value,
  range,
  invalid,
  small = false,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string | undefined;
  range: { min: number; max: number };
  invalid: string;
  small?: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState(false);
  // A new value from outside (another stop moved into this place, a reload) replaces what is typed.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value ?? "");
    setError(false);
  }
  const commit = () => {
    const text = typedText(draft);
    if (text === (value ?? "")) return setError(false);
    if (text === "") {
      setError(false);
      return onChange(undefined);
    }
    const ok = text.length >= range.min && text.length <= range.max && !containsContact(text);
    setError(!ok);
    if (ok) {
      setDraft(text);
      onChange(text);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div data-ask={small ? undefined : ""} className="flex flex-col gap-2">
        <label htmlFor={id} className={small ? "text-small font-semibold text-ink" : questionClass}>
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-small text-ink-muted">
            {hint}
          </p>
        )}
      </div>
      <input
        id={id}
        type="text"
        dir="auto"
        value={draft}
        maxLength={range.max}
        aria-describedby={
          [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") ||
          undefined
        }
        aria-invalid={error}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="min-h-11 min-w-0 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      {error && (
        <p id={`${id}-error`} className="text-small font-semibold text-danger" role="alert">
          {invalid}
        </p>
      )}
    </div>
  );
}
