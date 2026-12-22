"use client";

import { useTranslations } from "next-intl";
import { type InputHTMLAttributes, type ReactNode, useState } from "react";

// Spec 0023 AC-1: a password input with a "Show password" button. The button switches only the
// input's type; the value, name, and autocomplete hints stay the same. `aria-pressed` tells screen
// readers whether the password is shown, and the label always says what pressing does.

const control =
  "w-full rounded-field border border-ink-muted bg-surface px-3 pe-12 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: string;
  name: string;
  hint?: ReactNode;
  error?: string;
  id?: string;
};

export function PasswordField({ label, name, hint, error, id, className = "", ...input }: Props) {
  const t = useTranslations("password");
  const [shown, setShown] = useState(false);
  const fieldId = id ?? `field-${name}`;
  const describedBy =
    [hint ? `${fieldId}-hint` : null, error ? `${fieldId}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-small font-semibold text-ink">
        {label}
      </label>
      {/* The same direction as the input, so `pe-12` and the button's `end-0` are the same side. */}
      <div className="relative" dir={input.dir}>
        <input
          id={fieldId}
          name={name}
          type={shown ? "text" : "password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className={`${control} min-h-11 ${className}`}
          {...input}
        />
        <button
          type="button"
          onClick={() => setShown((value) => !value)}
          aria-pressed={shown}
          aria-controls={fieldId}
          aria-label={t("show")}
          title={shown ? t("hide") : t("show")}
          className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-field text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
        >
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {hint && (
        <p id={`${fieldId}-hint`} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-error`} className="text-small font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Eye() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOff() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.8 17.8 0 0 1-3.2 4.2" />
      <path d="M6.6 6.6C3.8 8.5 2 12 2 12s3.5 7 10 7a10.5 10.5 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}
