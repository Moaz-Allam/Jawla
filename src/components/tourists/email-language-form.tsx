"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { AppLocale } from "@/i18n/routing";
import { type AccountActionState, saveEmailLanguage } from "@/lib/tourists/account-actions";

// Settings: the account's email language (spec 0016 AC-5), English or Arabic, each labelled in its own
// language. Stored through the tourist's own session; sign in emails use it (AC-6).

const CHOICES = ["en", "ar"] as const;

export function EmailLanguageForm({
  locale,
  current,
  labels,
}: {
  /** The page's language, for where an expired session's sign in comes back to. */
  locale: AppLocale;
  current: AppLocale;
  labels: {
    legend: string;
    en: string;
    ar: string;
    save: string;
    saved: string;
    invalid: string;
    unavailable: string;
  };
}) {
  const [choice, setChoice] = useState<AppLocale>(current);
  const [changed, setChanged] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<AccountActionState>(
    saveEmailLanguage,
    null,
  );

  return (
    <form
      onSubmit={(event) => {
        setChanged(false);
        onSubmit(event);
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="locale" value={locale} />
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{labels.legend}</legend>
        <div className="flex flex-wrap gap-2">
          {CHOICES.map((option) => (
            <label
              key={option}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-ink/15 bg-surface px-4 text-body text-ink has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
            >
              <input
                type="radio"
                name="emailLocale"
                value={option}
                checked={choice === option}
                onChange={() => {
                  setChoice(option);
                  setChanged(true);
                }}
                className="size-4 accent-primary focus-visible:outline-none"
              />
              <span lang={option}>{labels[option]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={pending} disabled={!ready} className="px-5">
          {labels.save}
        </Button>
        {state?.ok && !changed && !pending && <Notice tone="success">{labels.saved}</Notice>}
      </div>
      {state && !state.ok && (
        <Notice tone="error">
          {state.code === "invalid" ? labels.invalid : labels.unavailable}
        </Notice>
      )}
    </form>
  );
}
