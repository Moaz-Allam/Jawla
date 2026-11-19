"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { FormState } from "@/lib/actions/result";
import { updateOwnProfile } from "@/lib/auth/actions";

// AC-11: an agency user changes only their own display name and phone.
export function ProfileForm({ displayName, phone }: { displayName: string; phone: string | null }) {
  const t = useTranslations("portal.account");
  const tStaff = useTranslations("staff");
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(updateOwnProfile, null);
  const error = state && !state.ok ? state.code : null;
  const isFieldError = error === "invalid_display_name" || error === "invalid_phone";

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      {state?.ok && <Notice tone="success">{t("saved")}</Notice>}
      {error && !isFieldError && (
        <Notice tone="error">
          {tStaff.has(`errors.${error}`) ? tStaff(`errors.${error}`) : tStaff("errors.unexpected")}
        </Notice>
      )}
      <Field
        label={t("displayName")}
        name="displayName"
        defaultValue={displayName}
        required
        maxLength={80}
        autoComplete="name"
        error={error === "invalid_display_name" ? t("errors.invalid_display_name") : undefined}
      />
      <Field
        label={t("phone")}
        hint={t("phoneHint")}
        name="phone"
        type="tel"
        defaultValue={phone ?? ""}
        maxLength={20}
        dir="ltr"
        autoComplete="tel"
        className="ph-no-capture"
        error={error === "invalid_phone" ? t("errors.invalid_phone") : undefined}
      />
      <div>
        <Button
          type="submit"
          disabled={!ready}
          variant="secondary"
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
