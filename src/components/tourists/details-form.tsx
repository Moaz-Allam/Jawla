"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { type DetailsActionState, saveDetails } from "@/lib/tourists/details-actions";

// Settings "Your details" (spec 0019 AC-11): the name, phone, and nationality the next checkout fills
// in, with the checkout's labels, rules, and messages. Stored through the tourist's own session.
// Inputs are masked from session replay.

type Country = { code: string; name: string };

export function DetailsForm({
  saved,
  countries,
  commonCountries,
  labels,
}: {
  saved: { fullName: string; phone: string; nationality: string } | null;
  countries: Country[];
  commonCountries: Country[];
  labels: {
    fullName: string;
    phone: string;
    phoneHint: string;
    nationality: string;
    nationalityPlaceholder: string;
    nationalityCommon: string;
    nationalityAll: string;
    save: string;
    saved: string;
    /** Messages by result code (`invalid_name`, `invalid_phone`, ...); `unavailable` otherwise. */
    errors: Record<string, string>;
  };
}) {
  const [changed, setChanged] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<DetailsActionState>(saveDetails, null);
  const fields = state && !state.ok ? (state.fields ?? {}) : {};
  const message = (code: string | undefined) =>
    code ? (labels.errors[code] ?? labels.errors.unavailable) : undefined;
  const fieldError = (key: string) => (changed ? undefined : message(fields[key]));
  const formError =
    state && !state.ok && Object.keys(fields).length === 0 ? message(state.code) : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        setChanged(false);
        onSubmit(event);
      }}
      onChange={() => setChanged(true)}
      data-ph-mask
      className="ph-no-capture flex flex-col gap-4"
    >
      <Field
        name="fullName"
        label={labels.fullName}
        autoComplete="name"
        maxLength={120}
        required
        defaultValue={saved?.fullName ?? ""}
        error={fieldError("fullName")}
        dir="auto"
      />
      <Field
        name="phone"
        type="tel"
        label={labels.phone}
        hint={labels.phoneHint}
        autoComplete="tel"
        inputMode="tel"
        maxLength={24}
        required
        defaultValue={saved?.phone ?? ""}
        error={fieldError("phone")}
        dir="ltr"
      />
      <SelectField
        name="nationality"
        label={labels.nationality}
        required
        defaultValue={saved?.nationality ?? ""}
        error={fieldError("nationality")}
      >
        <option value="">{labels.nationalityPlaceholder}</option>
        {commonCountries.length > 0 && (
          <optgroup label={labels.nationalityCommon}>
            {commonCountries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label={labels.nationalityAll}>
          {countries.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </optgroup>
      </SelectField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={pending} disabled={!ready} className="px-5">
          {labels.save}
        </Button>
        {state?.ok && !changed && !pending && <Notice tone="success">{labels.saved}</Notice>}
      </div>
      {formError && <Notice tone="error">{formError}</Notice>}
    </form>
  );
}
