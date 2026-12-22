"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";
import { TurnstileWidget } from "@/components/checkout/turnstile-widget";
import { Button, buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { Link } from "@/i18n/navigation";
import { resetStaffPassword, type ResetResult } from "@/lib/auth/reset-actions";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/schemas";

type Failure = Extract<ResetResult, { ok: false }>;

// Spec 0023 AC-6: reads `#token=` once, then removes it from the address bar and history so it is
// not left on screen or in a shared link.
export function ResetForm({
  siteKey,
  turnstileAction,
}: {
  siteKey: string | null;
  /** From the server page: the Turnstile module is server only. */
  turnstileAction: string;
}) {
  const t = useTranslations("staffReset.reset");
  const locale = useLocale();
  const [botToken, setBotToken] = useState("");
  const [botKey, setBotKey] = useState(0);
  // undefined: not read yet; null: no token in the link.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<Failure | null>(null);

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    // Reading the fragment needs the browser, so this runs once after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(value && value.length > 0 ? value : null);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    setError(null);
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      setError({ ok: false, code: "weak_password" });
      return;
    }
    if (password !== confirm) {
      setError({ ok: false, code: "mismatch" });
      return;
    }
    setPending(true);
    try {
      const result = await resetStaffPassword({
        token,
        password,
        confirm,
        turnstileToken: botToken,
        locale,
      });
      if (result.ok) setDone(true);
      else setError(result);
    } catch {
      setError({ ok: false, code: "unavailable" });
    } finally {
      // A Turnstile token works once: the next try gets a fresh one.
      setBotToken("");
      setBotKey((key) => key + 1);
      setPending(false);
    }
  }

  const askAgain = (
    <Link href="/login/forgot" className={buttonClasses("secondary")}>
      {t("askAgain")}
    </Link>
  );

  if (token === undefined) return null;
  if (done) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="success">{t("done")}</Notice>
        <div>
          <Link href="/login" className={buttonClasses("primary")}>
            {t("signIn")}
          </Link>
        </div>
      </div>
    );
  }
  if (token === null || error?.code === "expired") {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="error">{token === null ? t("missing") : t("errors.expired")}</Notice>
        <div>{askAgain}</div>
      </div>
    );
  }

  const minutes = Math.max(1, error?.minutes ?? 1);
  const fieldError =
    error?.code === "weak_password" || error?.code === "mismatch"
      ? t(`errors.${error.code}`)
      : undefined;
  return (
    <form method="post" onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      <p className="text-body text-ink-muted">{t("intro")}</p>
      {error && !fieldError && (
        <Notice tone="error">
          {error.code === "rate_limited"
            ? t("errors.rate_limited", { count: minutes, minutes })
            : t(`errors.${error.code}`)}
        </Notice>
      )}
      <PasswordField
        label={t("password")}
        name="password"
        autoComplete="new-password"
        dir="ltr"
        minLength={PASSWORD_MIN}
        maxLength={PASSWORD_MAX}
        required
        className="ph-no-capture"
        error={error?.code === "weak_password" ? fieldError : undefined}
      />
      <PasswordField
        label={t("confirm")}
        name="confirm"
        autoComplete="new-password"
        dir="ltr"
        maxLength={PASSWORD_MAX}
        required
        className="ph-no-capture"
        error={error?.code === "mismatch" ? fieldError : undefined}
      />
      {siteKey && (
        <TurnstileWidget
          siteKey={siteKey}
          action={turnstileAction}
          locale={locale}
          onToken={setBotToken}
          resetKey={botKey}
        />
      )}
      <Button
        type="submit"
        disabled={Boolean(siteKey) && botToken === ""}
        pending={pending}
        pendingLabel={t("saving")}
      >
        {t("submit")}
      </Button>
    </form>
  );
}
