"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { useFormAction } from "@/components/ui/use-form-action";
import type { AppLocale } from "@/i18n/routing";
import {
  type PasswordChangeState,
  removeTouristPassword,
  saveTouristPassword,
} from "@/lib/tourists/password-actions";
import { TouristSignIn } from "./tourist-sign-in";

// Settings "Password" (spec 0029 part B): add, change, or remove an optional password. Every change
// needs an emailed code typed a few minutes ago (`confirmed`, decided on the server), so a session
// left open or copied cannot change it; without one, the code steps come first. The server decides
// again on every save. Nothing typed is recorded.

export function PasswordSection({
  locale,
  siteKey,
  email,
  hasPassword,
  confirmed,
}: {
  locale: AppLocale;
  siteKey: string | null;
  email: string;
  hasPassword: boolean;
  confirmed: boolean;
}) {
  const t = useTranslations("touristAccount.settings");
  const [edited, setEdited] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<PasswordChangeState>(
    saveTouristPassword,
    null,
  );

  const code = state && !state.ok ? state.code : null;
  const minutes = state && !state.ok ? (state.minutes ?? 1) : 1;
  // The page still says "confirmed" when the few minutes ran out while the form was open.
  const askForCode = !confirmed || code === "code_needed";

  if (askForCode) {
    return (
      <div className="flex flex-col gap-4">
        {state?.ok && <Notice tone="success">{t(`password.${state.change}`)}</Notice>}
        {code === "code_needed" ? (
          <Notice tone="info">{t("password.errors.code_needed")}</Notice>
        ) : (
          <p className="text-small text-ink">
            {t(hasPassword ? "password.confirmFirstSet" : "password.confirmFirst")}
          </p>
        )}
        <TouristSignIn locale={locale} siteKey={siteKey} next="" confirm={{ email }} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        noValidate
        onSubmit={(event) => {
          setEdited(false);
          onSubmit(event);
        }}
        onChange={() => setEdited(true)}
        data-ph-mask
        className="ph-no-capture flex flex-col gap-4"
      >
        <input type="hidden" name="locale" value={locale} />
        {/* Lets a password manager save the new password under the right account. */}
        <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
        <PasswordField
          name="newPassword"
          label={t("password.newLabel")}
          hint={t("password.newHint")}
          autoComplete="new-password"
          required
          dir="ltr"
          error={
            code === "weak_password" && !edited ? t("password.errors.weak_password") : undefined
          }
        />
        <PasswordField
          name="confirmPassword"
          label={t("password.repeatLabel")}
          autoComplete="new-password"
          required
          dir="ltr"
          error={code === "mismatch" && !edited ? t("password.errors.mismatch") : undefined}
        />
        <p className="text-small text-ink-muted">{t("password.othersNote")}</p>
        <Button type="submit" pending={pending} disabled={!ready} className="w-full px-5 sm:w-fit">
          {t(hasPassword ? "password.change" : "password.add")}
        </Button>
        {code === "rate_limited" && (
          <Notice tone="error">
            {t("password.errors.rate_limited", { count: minutes, minutes })}
          </Notice>
        )}
        {code === "unavailable" && <Notice tone="error">{t("errors.unavailable")}</Notice>}
      </form>
      {hasPassword && (
        <ConfirmDialog
          triggerLabel={t("password.remove")}
          title={t("password.removeTitle")}
          confirmLabel={t("password.remove")}
          cancelLabel={t("cancel")}
          action={removeTouristPassword}
          fields={{ locale }}
          errorText={t("errors.unavailable")}
        >
          <p>{t("password.removeBody")}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
