"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";
import { TurnstileWidget } from "@/components/checkout/turnstile-widget";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { useHydrated } from "@/components/ui/use-hydrated";
import { brand } from "@/config/brand";
import { getPathname, Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { signInStaff, type StaffSignInResult } from "@/lib/auth/sign-in-actions";

type SignInFailure = Extract<StaffSignInResult, { ok: false }>;

// Spec 0023 AC-1 to AC-3: sign in runs on the server, so failed attempts count per email and lock
// it for a while. The server then routes by role from /staff.
export function LoginForm({
  siteKey,
  turnstileAction,
}: {
  siteKey: string | null;
  /** From the server page: the Turnstile module is server only. */
  turnstileAction: string;
}) {
  const t = useTranslations("login");
  const locale = useLocale() as AppLocale;
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<SignInFailure | null>(null);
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
      const result: StaffSignInResult = await signInStaff({
        email,
        password,
        turnstileToken: token,
        locale,
      }).catch(() => ({ ok: false, code: "unreachable" }) as const);
      if (!result.ok) {
        // A Turnstile token works once: the next attempt gets a fresh one.
        setToken("");
        setResetKey((key) => key + 1);
        setError(result);
        return;
      }
      // A full page load, not a client transition: the server then reads the new session cookies
      // for the whole /staff → role home redirect chain, with no cached render racing it.
      window.location.assign(getPathname({ href: "/staff", locale }));
    });
  }

  return (
    <form method="post" onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      {error && <Notice tone="error">{message(t, error, brand.name[locale])}</Notice>}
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
      <PasswordField
        label={t("password")}
        name="password"
        autoComplete="current-password"
        dir="ltr"
        required
        className="ph-no-capture"
      />
      <div className="-mt-1 flex justify-end">
        <Link
          href="/login/forgot"
          className="text-small font-semibold text-primary underline underline-offset-2"
        >
          {t("forgot")}
        </Link>
      </div>
      {siteKey && (
        <TurnstileWidget
          siteKey={siteKey}
          action={turnstileAction}
          locale={locale}
          onToken={setToken}
          resetKey={resetKey}
        />
      )}
      <Button
        type="submit"
        disabled={!ready || (Boolean(siteKey) && token === "")}
        pending={pending}
        pendingLabel={t("submitting")}
        className="mt-2"
      >
        {t("submit")}
      </Button>
    </form>
  );
}

function message(
  t: ReturnType<typeof useTranslations<"login">>,
  error: SignInFailure,
  brandName: string,
) {
  const minutes = Math.max(1, error.minutes ?? 1);
  if (error.code === "locked") return t("errors.locked", { count: minutes, minutes });
  if (error.code === "rate_limited" && error.minutes) {
    return t("errors.rate_limited_for", { count: minutes, minutes });
  }
  return t(`errors.${error.code}`, { brand: brandName });
}
