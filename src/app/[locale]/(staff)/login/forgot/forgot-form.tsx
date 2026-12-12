"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { TurnstileWidget } from "@/components/checkout/turnstile-widget";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requestStaffReset, type ResetRequestResult } from "@/lib/auth/reset-actions";

type Failure = Extract<ResetRequestResult, { ok: false }>;

// Spec 0023 AC-4: the answer is the same for every email; the server sends the link only to a staff
// account with access.
export function ForgotForm({
  siteKey,
  turnstileAction,
}: {
  siteKey: string | null;
  /** From the server page: the Turnstile module is server only. */
  turnstileAction: string;
}) {
  const t = useTranslations("staffReset.forgot");
  const locale = useLocale() as AppLocale;
  const hydrated = useHydrated();
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<Failure | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "")
      .trim()
      .toLowerCase();
    setError(null);
    if (!email.includes("@")) {
      setError({ ok: false, code: "invalid_email" });
      return;
    }
    setPending(true);
    try {
      const result = await requestStaffReset({ email, turnstileToken: token, locale });
      if (result.ok) setSent(true);
      else setError(result);
    } catch {
      setError({ ok: false, code: "unavailable" });
    } finally {
      // A Turnstile token works once: every request gets a fresh one.
      setResetKey((key) => key + 1);
      setPending(false);
    }
  }

  const back = (
    <Link
      href="/login"
      className="text-small font-semibold text-primary underline underline-offset-2"
    >
      {t("back")}
    </Link>
  );

  if (sent) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="success">
          {t("sent", { minutes: platform.staffPasswordReset.linkMinutes })}
        </Notice>
        <div>{back}</div>
      </div>
    );
  }

  const minutes = Math.max(1, error?.minutes ?? 1);
  return (
    <form method="post" onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
      {error && error.code !== "invalid_email" && (
        <Notice tone="error">
          {error.code === "rate_limited"
            ? t("errors.rate_limited", { count: minutes, minutes })
            : t(`errors.${error.code}`)}
        </Notice>
      )}
      <Field
        label={t("email")}
        name="email"
        type="email"
        autoComplete="username"
        inputMode="email"
        dir="ltr"
        required
        className="ph-no-capture"
        error={error?.code === "invalid_email" ? t("errors.invalid_email") : undefined}
      />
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
        disabled={!hydrated || (Boolean(siteKey) && token === "")}
        pending={pending}
        pendingLabel={t("sending")}
      >
        {t("submit")}
      </Button>
      <div>{back}</div>
    </form>
  );
}
