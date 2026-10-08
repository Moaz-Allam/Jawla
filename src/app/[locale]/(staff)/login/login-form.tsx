"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { brand } from "@/config/brand";
import { getPathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { mapSignInError, type SignInErrorCode } from "@/lib/auth/sign-in-errors";
import { createClient } from "@/lib/supabase/client";

// AC-1, AC-2: sign in runs in the browser against Supabase Auth, so its per visitor rate limits
// apply. The server then routes by role from /staff.
export function LoginForm() {
  const t = useTranslations("login");
  const locale = useLocale() as AppLocale;
  const [error, setError] = useState<SignInErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const ready = useHydrated();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "")
      .trim()
      .toLowerCase();
    const password = String(form.get("password") ?? "");
    setError(null);

    startTransition(async () => {
      const { error: signInError } = await createClient().auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) {
        setError(mapSignInError(signInError));
        return;
      }
      // A full page load, not a client transition: the server then reads the new session cookies
      // for the whole /staff → role home redirect chain, with no cached render racing it.
      window.location.assign(getPathname({ href: "/staff", locale }));
    });
  }

  return (
    <form method="post" onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      {error && <Notice tone="error">{t(`errors.${error}`, { brand: brand.name[locale] })}</Notice>}
      <Field
        label={t("email")}
        name="email"
        type="email"
        autoComplete="username"
        inputMode="email"
        dir="ltr"
        required
        className="ph-no-capture"
      />
      <Field
        label={t("password")}
        name="password"
        type="password"
        autoComplete="current-password"
        dir="ltr"
        required
        className="ph-no-capture"
      />
      <Button
        type="submit"
        disabled={!ready}
        pending={pending}
        pendingLabel={t("submitting")}
        className="mt-2"
      >
        {t("submit")}
      </Button>
    </form>
  );
}
