"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { FormState } from "@/lib/actions/result";
import { setAgencyTagline } from "@/lib/admin/actions";
import { AGENCY_TAGLINE_MAX } from "@/lib/admin/schemas";
import { useActionError } from "../../use-action-error";

/** Spec 0005 AC-13: the agency's public title, shown under its name on the home page. */
export function AgencyTaglineForm({ id, tagline }: { id: string; tagline: string | null }) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(setAgencyTagline, null);
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      {state?.ok && <Notice tone="success">{t("agency.taglineSaved")}</Notice>}
      {error && error !== "tagline_too_long" && <Notice tone="error">{message(error)}</Notice>}
      <Field
        label={t("agency.tagline")}
        hint={t("agency.taglineHint", { max: AGENCY_TAGLINE_MAX })}
        name="tagline"
        defaultValue={tagline ?? ""}
        maxLength={AGENCY_TAGLINE_MAX}
        lang="en"
        error={error === "tagline_too_long" ? message(error) : undefined}
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("agency.taglineSave")}
        </Button>
      </div>
    </form>
  );
}
