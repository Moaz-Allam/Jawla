"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { FormState } from "@/lib/actions/result";
import { updateAgencyProfile } from "@/lib/agencies/actions";
import { ABOUT_MAX, FOUNDED_YEAR_MIN, OFFICE_AREA_MAX } from "@/lib/agencies/schemas";
import { useActionError } from "../../use-action-error";

// Spec 0006 AC-7: the agency's public profile (About, office area, founding year). Contact details
// are refused here and by the database (rule 3); each save writes one `agency.updated` audit entry.

const FIELD_ERRORS: Record<string, "about" | "officeArea" | "foundedYear"> = {
  invalid_about: "about",
  contact_in_text: "about",
  invalid_office_area: "officeArea",
  invalid_founded_year: "foundedYear",
};

export function AgencyProfileForm({
  id,
  about,
  officeArea,
  foundedYear,
  maxYear,
}: {
  id: string;
  about: string | null;
  officeArea: string | null;
  foundedYear: number | null;
  /** The current year in Cairo, computed on the server. */
  maxYear: number;
}) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(updateAgencyProfile, null);
  const error = state && !state.ok ? state.code : null;
  const field = error ? FIELD_ERRORS[error] : undefined;
  const errorFor = (name: "about" | "officeArea" | "foundedYear") =>
    error && field === name ? message(error) : undefined;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      {state?.ok && <Notice tone="success">{t("agency.profileSaved")}</Notice>}
      {error && !field && <Notice tone="error">{message(error)}</Notice>}
      <TextAreaField
        label={t("agency.about")}
        hint={t("agency.aboutHint", { max: ABOUT_MAX })}
        name="about"
        defaultValue={about ?? ""}
        maxLength={ABOUT_MAX}
        rows={8}
        lang="en"
        error={errorFor("about")}
      />
      <Field
        label={t("agency.officeArea")}
        hint={t("agency.officeAreaHint", { max: OFFICE_AREA_MAX })}
        name="officeArea"
        defaultValue={officeArea ?? ""}
        maxLength={OFFICE_AREA_MAX}
        lang="en"
        error={errorFor("officeArea")}
      />
      <Field
        label={t("agency.foundedYear")}
        hint={t("agency.foundedYearHint", { min: FOUNDED_YEAR_MIN, max: maxYear })}
        name="foundedYear"
        defaultValue={foundedYear === null ? "" : String(foundedYear)}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        className="max-w-40"
        error={errorFor("foundedYear")}
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("agency.profileSave")}
        </Button>
      </div>
    </form>
  );
}
