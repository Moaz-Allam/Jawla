"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { Link, useRouter } from "@/i18n/navigation";
import type { FormState } from "@/lib/actions/result";
import { changeOwnPassword } from "@/lib/auth/actions";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/schemas";

const FIELD_CODES = new Set(["wrong_current_password", "same_as_current", "weak_password"]);
const ACCOUNT_CODES = new Set([
  "wrong_current_password",
  "same_as_current",
  "weak_password",
  "rate_limited",
]);

export function PasswordForm({ email }: { email: string }) {
  const t = useTranslations("account");
  const tStaff = useTranslations("staff");
  const locale = useLocale();
  const router = useRouter();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ wasForced: boolean }>>(
    changeOwnPassword,
    null,
  );

  // After a forced change, continue straight to the user's home.
  useEffect(() => {
    if (state?.ok && state.data.wasForced) router.replace("/staff");
  }, [state, router]);

  const error = state && !state.ok ? state.code : null;
  // Field errors show under their field; everything else in the notice above the form.
  const message =
    error && !FIELD_CODES.has(error)
      ? ACCOUNT_CODES.has(error)
        ? t(`errors.${error}`)
        : tStaff.has(`errors.${error}`)
          ? tStaff(`errors.${error}`)
          : tStaff("errors.unexpected")
      : null;

  if (state?.ok && !state.data.wasForced) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="success">{t("saved")}</Notice>
        <div>
          <Link href="/staff" className={buttonClasses("primary")}>
            {t("continue")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
      {message && <Notice tone="error">{message}</Notice>}
      {/* Lets password managers attach the new password to the right account. */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <input type="hidden" name="locale" value={locale} />
      <PasswordField
        label={t("currentPassword")}
        hint={t("currentPasswordHint")}
        name="currentPassword"
        autoComplete="current-password"
        dir="ltr"
        required
        className="ph-no-capture"
        error={error === "wrong_current_password" ? t("errors.wrong_current_password") : undefined}
      />
      <PasswordField
        label={t("newPassword")}
        hint={t("newPasswordHint")}
        name="newPassword"
        autoComplete="new-password"
        dir="ltr"
        minLength={PASSWORD_MIN}
        maxLength={PASSWORD_MAX}
        required
        className="ph-no-capture"
        error={
          error === "weak_password" || error === "same_as_current"
            ? t(`errors.${error}`)
            : undefined
        }
      />
      <Button
        type="submit"
        disabled={!ready}
        pending={pending}
        pendingLabel={tStaff("saving")}
        className="mt-2"
      >
        {t("submit")}
      </Button>
    </form>
  );
}
