"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { TurnstileWidget } from "@/components/checkout/turnstile-widget";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { useHydrated } from "@/components/ui/use-hydrated";
import type { AppLocale } from "@/i18n/routing";
import { track } from "@/lib/observability/analytics";
import { createClient } from "@/lib/supabase/client";
import { confirmTouristSession, requestTouristCode } from "@/lib/tourists/actions";
import { signInTouristWithPassword } from "@/lib/tourists/password-actions";
import {
  EMAIL_MAX_LENGTH,
  normalizeSignInCode,
  normalizeTouristEmail,
  SIGN_IN_VERIFY_TYPE,
} from "@/lib/tourists/sign-in";

// Sign in (spec 0012 AC-2, AC-5; on `/sign-in` since spec 0016 AC-3): email and a managed Turnstile
// check, then the 8 digit
// code from the email, checked by Supabase Auth in the browser (its own per address limit applies to
// the real visitor, and @supabase/ssr writes the session cookies). The server then keeps the session
// only when it is a tourist's. Inputs are masked in session replay (maskAllInputs) and the email shown
// back is wrapped in data-ph-mask; nothing typed goes to analytics. Signed in, it goes to `next`,
// which the page already made safe (a same-site path with its locale prefix).
//
// Spec 0029 part B: "Use a password instead" switches to an email and password form, checked on the
// server (the lock, and the same answer for every email). With `confirm`, the same code steps
// confirm the signed in account's own email in Settings before its password changes: the email is
// fixed, nothing counts as a sign in, and the page refreshes instead of leaving.

type Step = { name: "email" } | { name: "password" } | { name: "code"; email: string };
type ErrorCode =
  | "invalid_credentials"
  | "locked"
  | "invalid_email"
  | "invalid_code"
  | "bot_check_failed"
  | "rate_limited"
  | "busy"
  | "verify_limited"
  | "unavailable";

const textButton =
  "inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";

export function TouristSignIn({
  locale,
  siteKey,
  next,
  confirm,
}: {
  locale: AppLocale;
  siteKey: string | null;
  next: string;
  confirm?: { email: string };
}) {
  const t = useTranslations("myBookings");
  const tp = useTranslations("touristAccount.settings.password");
  const router = useRouter();
  const hydrated = useHydrated();
  const [step, setStep] = useState<Step>({ name: "email" });
  const [email, setEmail] = useState(confirm?.email ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ code: ErrorCode; minutes?: number } | null>(null);
  // Bumped on every code sent, so "Send a new code" shows its notice afresh.
  const [sends, setSends] = useState(0);

  const errorText = (value: { code: ErrorCode; minutes?: number }) => {
    const minutes = value.minutes ?? 1;
    switch (value.code) {
      case "rate_limited":
        return t("errors.rate_limited", { count: minutes, minutes });
      case "locked":
        return t("passwordSignIn.errors.locked", { count: minutes, minutes });
      case "invalid_credentials":
        return t("passwordSignIn.errors.invalid_credentials");
      default:
        return t(`errors.${value.code}`);
    }
  };

  /** Between the code and password forms: the typed email stays; the check runs again (its action
   * differs), so the old token goes. */
  function switchTo(name: "email" | "password") {
    setError(null);
    setPassword("");
    setToken("");
    setStep(name === "email" ? { name: "email" } : { name: "password" });
  }

  async function sendCode(address: string) {
    setError(null);
    const normalized = normalizeTouristEmail(address);
    if (!normalized) {
      setError({ code: "invalid_email" });
      return;
    }
    setPending(true);
    try {
      const result = await requestTouristCode({
        email: normalized,
        turnstileToken: token,
        locale,
      });
      if (result.ok) {
        track("tourist_code_requested", { locale });
        setCode("");
        setStep({ name: "code", email: normalized });
        setSends((count) => count + 1);
      } else {
        setError({ code: result.code, minutes: result.minutes });
      }
    } catch {
      setError({ code: "unavailable" });
    } finally {
      // A Turnstile token works once: every request gets a fresh one.
      setResetKey((key) => key + 1);
      setPending(false);
    }
  }

  async function signIn(address: string) {
    setError(null);
    const normalized = normalizeSignInCode(code);
    if (!normalized) {
      setError({ code: "invalid_code" });
      return;
    }
    setPending(true);
    try {
      const supabase = createClient();
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: address,
        token: normalized,
        type: SIGN_IN_VERIFY_TYPE,
      });
      if (verifyError) {
        setError({ code: verifyError.status === 429 ? "verify_limited" : "invalid_code" });
        return;
      }
      const confirmed = await confirmTouristSession();
      if (!confirmed.ok) {
        await supabase.auth.signOut({ scope: "local" });
        setError({ code: "invalid_code" });
        return;
      }
      if (confirm) {
        router.refresh();
        return;
      }
      track("tourist_signed_in", { method: "code" });
      router.replace(next);
    } catch {
      setError({ code: "unavailable" });
    } finally {
      setPending(false);
    }
  }

  async function signInWithPassword() {
    setError(null);
    const normalized = normalizeTouristEmail(email);
    if (!normalized) {
      setError({ code: "invalid_email" });
      return;
    }
    if (password === "") {
      setError({ code: "invalid_credentials" });
      return;
    }
    setPending(true);
    try {
      const result = await signInTouristWithPassword({
        email: normalized,
        password,
        turnstileToken: token,
      });
      if (result.ok) {
        track("tourist_signed_in", { method: "password" });
        router.replace(next);
        return;
      }
      setPassword("");
      setError({ code: result.code, minutes: result.minutes });
    } catch {
      setError({ code: "unavailable" });
    } finally {
      setResetKey((key) => key + 1);
      setPending(false);
    }
  }

  function onSubmitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void signInWithPassword();
  }

  function onSubmitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendCode(email);
  }

  function onSubmitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name === "code") void signIn(step.email);
  }

  const turnstileReady = Boolean(siteKey) && token !== "";
  const emailField = (
    <Field
      name="email"
      type="email"
      label={t("emailLabel")}
      hint={step.name === "password" ? undefined : t("emailHint")}
      autoComplete={step.name === "password" ? "username" : "email"}
      inputMode="email"
      maxLength={EMAIL_MAX_LENGTH}
      required
      dir="ltr"
      value={email}
      onChange={(event) => setEmail(event.target.value)}
      error={error?.code === "invalid_email" ? errorText(error) : undefined}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      {step.name === "email" && confirm ? (
        <Button
          type="button"
          onClick={() => void sendCode(confirm.email)}
          pending={pending}
          disabled={!hydrated || !turnstileReady}
          className="w-full px-5 sm:w-fit"
        >
          {tp("confirmStart")}
        </Button>
      ) : step.name === "email" ? (
        <form onSubmit={onSubmitEmail} noValidate className="flex flex-col gap-4">
          {emailField}
          <Button
            type="submit"
            pending={pending}
            disabled={!hydrated || !turnstileReady}
            className="w-full sm:w-fit"
          >
            {t("sendCode")}
          </Button>
          <button
            type="button"
            disabled={!hydrated || pending}
            onClick={() => switchTo("password")}
            className={textButton}
          >
            {t("passwordSignIn.usePassword")}
          </button>
        </form>
      ) : step.name === "password" ? (
        <form
          onSubmit={onSubmitPassword}
          noValidate
          data-ph-mask
          className="ph-no-capture flex flex-col gap-4"
        >
          {emailField}
          <PasswordField
            name="password"
            label={t("passwordSignIn.label")}
            hint={t("passwordSignIn.hint")}
            autoComplete="current-password"
            maxLength={200}
            required
            dir="ltr"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={error?.code === "invalid_credentials" ? errorText(error) : undefined}
          />
          <Button
            type="submit"
            pending={pending}
            disabled={!hydrated || !turnstileReady}
            className="w-full sm:w-fit"
          >
            {t("signIn")}
          </Button>
          <button
            type="button"
            disabled={!hydrated || pending}
            onClick={() => switchTo("email")}
            className={textButton}
          >
            {t("passwordSignIn.useCode")}
          </button>
        </form>
      ) : (
        <form onSubmit={onSubmitCode} noValidate className="flex flex-col gap-4">
          <Notice key={sends} tone="info">
            {t("sent")}
          </Notice>
          <p className="text-small text-ink-muted">
            {t("sentTo")}{" "}
            <span data-ph-mask dir="ltr" className="font-semibold break-all text-ink">
              {step.email}
            </span>
          </p>
          <Field
            name="code"
            label={t("codeLabel")}
            hint={t("codeHint")}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={24}
            required
            dir="ltr"
            className="font-semibold tracking-[0.3em]"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={error?.code === "invalid_code" ? errorText(error) : undefined}
          />
          <Button type="submit" pending={pending} disabled={!hydrated} className="w-full sm:w-fit">
            {confirm ? tp("confirm") : t("signIn")}
          </Button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              disabled={pending || !turnstileReady}
              onClick={() => void sendCode(step.email)}
              className={textButton}
            >
              {t("newCode")}
            </button>
            {!confirm && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setError(null);
                  setCode("");
                  setEmail(step.email);
                  setStep({ name: "email" });
                }}
                className={textButton}
              >
                {t("differentEmail")}
              </button>
            )}
          </div>
        </form>
      )}

      {error && !["invalid_email", "invalid_code", "invalid_credentials"].includes(error.code) && (
        <Notice tone="error">{errorText(error)}</Notice>
      )}

      {/* One widget for both steps, so "Send a new code" has a fresh token too. */}
      {siteKey && (
        <TurnstileWidget
          siteKey={siteKey}
          action={step.name === "password" ? "tourist_password_sign_in" : "tourist_sign_in"}
          locale={locale}
          onToken={setToken}
          resetKey={resetKey}
        />
      )}
    </div>
  );
}
