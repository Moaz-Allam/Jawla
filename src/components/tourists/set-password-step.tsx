"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { useFormAction } from "@/components/ui/use-form-action";
import type { AppLocale } from "@/i18n/routing";
import { applySavedTouristCurrency } from "@/lib/tourists/actions";
import { type PasswordChangeState, saveTouristPassword } from "@/lib/tourists/password-actions";

// The sign in page's last step after an emailed code (owner 2026-12-31): "Sign up" offers to add a
// password, "Forgot password? Continue with code" offers a new one. Both can be skipped. It saves
// through Settings' own `saveTouristPassword`, which decides on the server again (a code typed in the
// last few minutes, the length rules, the change limit), so this page adds no new way to set a
// password. Nothing typed is recorded.

export function SetPasswordStep({
  locale,
  email,
  purpose,
  next,
}: {
  locale: AppLocale;
  email: string;
  purpose: "signup" | "reset";
  next: string;
}) {
  const t = useTranslations("myBookings.passwordSignIn.setPassword");
  const ts = useTranslations("touristAccount.settings");
  const router = useRouter();
  const [edited, setEdited] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<PasswordChangeState>(
    saveTouristPassword,
    null,
  );

  const [skipping, setSkipping] = useState(false);
  const leaving = skipping || state?.ok === true;

  // Saved: the account's saved currency becomes this browser's (spec 0036), then on to `next`.
  useEffect(() => {
    if (!state?.ok) return;
    void applySavedTouristCurrency().finally(() => router.replace(next));
  }, [state, router, next]);

  function skip() {
    setSkipping(true);
    void applySavedTouristCurrency().finally(() => router.replace(next));
  }

  const code = state && !state.ok ? state.code : null;
  const minutes = state && !state.ok ? (state.minutes ?? 1) : 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-body font-semibold text-ink">{t(`${purpose}.title`)}</h2>
        <p className="text-small text-ink-muted">{t(`${purpose}.intro`)}</p>
      </div>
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
          label={ts("password.newLabel")}
          hint={ts("password.newHint")}
          autoComplete="new-password"
          required
          dir="ltr"
          error={
            code === "weak_password" && !edited ? ts("password.errors.weak_password") : undefined
          }
        />
        <PasswordField
          name="confirmPassword"
          label={ts("password.repeatLabel")}
          autoComplete="new-password"
          required
          dir="ltr"
          error={code === "mismatch" && !edited ? ts("password.errors.mismatch") : undefined}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            type="submit"
            pending={pending || leaving}
            disabled={!ready}
            className="w-full px-5 sm:w-fit"
          >
            {t("save")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!ready || pending || leaving}
            onClick={skip}
            className="w-full px-5 sm:w-fit"
          >
            {t("skip")}
          </Button>
        </div>
        {code === "rate_limited" && (
          <Notice tone="error">
            {ts("password.errors.rate_limited", { count: minutes, minutes })}
          </Notice>
        )}
        {code === "code_needed" && <Notice tone="error">{t("codeExpired")}</Notice>}
        {code === "unavailable" && <Notice tone="error">{ts("errors.unavailable")}</Notice>}
      </form>
    </div>
  );
}
