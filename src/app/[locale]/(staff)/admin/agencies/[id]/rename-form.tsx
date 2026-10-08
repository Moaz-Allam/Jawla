"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { FormState } from "@/lib/actions/result";
import { updateAgency } from "@/lib/admin/actions";
import { useActionError } from "../../use-action-error";

export function RenameAgencyForm({
  id,
  name,
  nameAr,
}: {
  id: string;
  name: string;
  nameAr: string | null;
}) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(updateAgency, null);
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="id" value={id} />
      {state?.ok && (
        <Notice tone="success" className="md:col-span-2">
          {t("agency.saved")}
        </Notice>
      )}
      {error && error !== "invalid_name" && (
        <Notice tone="error" className="md:col-span-2">
          {message(error)}
        </Notice>
      )}
      <Field
        label={t("agencies.name")}
        name="name"
        defaultValue={name}
        required
        maxLength={120}
        error={error === "invalid_name" ? message(error) : undefined}
      />
      <Field
        label={t("agencies.nameAr")}
        hint={t("agencies.nameArHint")}
        name="nameAr"
        defaultValue={nameAr ?? ""}
        maxLength={120}
        dir="rtl"
        lang="ar"
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("agency.save")}
        </Button>
      </div>
    </form>
  );
}
