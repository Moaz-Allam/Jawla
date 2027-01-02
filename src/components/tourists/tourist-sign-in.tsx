"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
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
import { SetPasswordStep } from "./set-password-step";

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
//
// Sign in page layout (owner 2026-12-31): the email and password form comes first. Under it,
// "Forgot password? Continue with code" and "Don't have an account? Sign up" both open the code steps
// (a code still creates the account on first use, so both reach the same server action); after the
// code, the page offers to add a password ("signup") or set a new one ("reset"), and either can be
// skipped. Settings' `confirm` mode is unchanged: it starts at the code steps and never offers that.

/** Why the code steps were opened: a new account, or a way back in without the password. */
type CodePurpose = "signup" | "reset";
type Step =
  | { name: "email"; purpose: CodePurpose }
  | { name: "password" }
  | { name: "code"; email: string; purpose: CodePurpose }
  | { name: "setPassword"; email: string; purpose: CodePurpose };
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
  google = false,
  frame,
}: {
  locale: AppLocale;
  siteKey: string | null;
  next: string;
  confirm?: { email: string };
  /** Spec 0037: "Continue with Google" shows only when the server has the Google settings. */
  google?: boolean;
  /**
   * The sign in page (owner 2026-12-31): the page's heading follows the step, "Sign in" or "Create an
   * account", never both; `notice` goes under it and `footer` at the end of the card.
   */
  frame?: { notice?: ReactNode; footer?: ReactNode };
}) {
  const t = useTranslations("myBookings");
  const ts = useTranslations("signIn");
  const tp = useTranslations("touristAccount.settings.password");
  const router = useRouter();
  const hydrated = useHydrated();
  const [step, setStep] = useState<Step>(
    confirm ? { name: "email", purpose: "reset" } : { name: "password" },
  );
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
  function switchTo(name: "password" | CodePurpose) {
    setError(null);
    setPassword("");
    setToken("");
    setStep(name === "password" ? { name: "password" } : { name: "email", purpose: name });
  }

  const purpose: CodePurpose = step.name === "password" ? "reset" : step.purpose;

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
        setStep({ name: "code", email: normalized, purpose });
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

  async function signIn(address: string, purposeOfCode: CodePurpose) {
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
      // The sign in page's password step comes next; it sets the saved currency when it leaves.
      const confirmed = await confirmTouristSession({ deferCurrency: !confirm });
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
      // The session is a fresh code sign in, which is what saving a password needs (spec 0029).
      setStep({ name: "setPassword", email: address, purpose: purposeOfCode });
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
    if (step.name === "code") void signIn(step.email, step.purpose);
  }

  const turnstileReady = Boolean(siteKey) && token !== "";
  const emailField = (
    <Field
      name="email"
      type="email"
      label={t("emailLabel")}
      hint={step.name === "email" && step.purpose === "reset" ? t("emailHint") : undefined}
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

  /** On the sign in page, the heading and its line follow the step; Settings has neither. */
  const framed = (body: ReactNode) => {
    if (!frame) return body;
    const creating = step.name !== "password" && step.purpose === "signup";
    const intro =
      step.name === "password"
        ? ts("intro")
        : step.name === "email"
          ? t(`passwordSignIn.${step.purpose}.intro`)
          : null;
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
            {creating ? ts("createTitle") : ts("title")}
          </h1>
          {intro && <p className="text-body text-ink-muted">{intro}</p>}
        </div>
        {frame.notice}
        <section className="flex flex-col gap-5 rounded-card bg-muted p-5 md:p-8">
          {body}
          {frame.footer}
        </section>
      </div>
    );
  };

  if (step.name === "setPassword") {
    return framed(
      <SetPasswordStep locale={locale} email={step.email} purpose={step.purpose} next={next} />,
    );
  }

  /** A line of plain text with a text button after it ("Don't have an account? Sign up"). */
  const promptLine = (prompt: string, label: string, onClick: () => void, spacing = "") => (
    <p className={`flex flex-wrap items-center gap-x-1.5 text-small text-ink-muted ${spacing}`}>
      <span>{prompt}</span>
      <button
        type="button"
        disabled={!hydrated || pending}
        onClick={onClick}
        className={textButton}
      >
        {label}
      </button>
    </p>
  );

  // Spec 0037: a plain link, so the server sets the flow cookie and sends the browser to Google.
  const googleHref = `/api/auth/google/start?${new URLSearchParams({ locale, next }).toString()}`;
  const googleChoice =
    google && !confirm && (step.name === "password" || step.purpose === "signup") ? (
      <div className="flex flex-col gap-4">
        <a
          href={googleHref}
          className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-control border border-ink/15 bg-surface px-5 text-body font-semibold text-ink hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Image
            src="/images/brand/google-g.png"
            alt=""
            width={20}
            height={20}
            unoptimized
            className="size-5 shrink-0"
          />
          {t("passwordSignIn.continueWithGoogle")}
        </a>
        <p className="flex items-center gap-3 text-small text-ink-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-ink/15" />
          {t("passwordSignIn.or")}
          <span className="h-px flex-1 bg-ink/15" />
        </p>
      </div>
    ) : null;

  return framed(
    <div className="flex flex-col gap-5">
      {step.name !== "code" && googleChoice}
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
          {!frame && (
            <p className="text-small text-ink-muted">{t(`passwordSignIn.${step.purpose}.intro`)}</p>
          )}
          {emailField}
          <Button
            type="submit"
            pending={pending}
            disabled={!hydrated || !turnstileReady}
            className="w-full sm:w-fit"
          >
            {t("sendCode")}
          </Button>
          {promptLine(
            t(
              step.purpose === "signup"
                ? "passwordSignIn.haveAccount"
                : "passwordSignIn.remembered",
            ),
            t("passwordSignIn.backToPassword"),
            () => switchTo("password"),
          )}
        </form>
      ) : step.name === "password" ? (
        <div className="flex flex-col gap-4">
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
              autoComplete="current-password"
              maxLength={200}
              required
              dir="ltr"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={error?.code === "invalid_credentials" ? errorText(error) : undefined}
            />
            {promptLine(
              t("passwordSignIn.forgot"),
              t("passwordSignIn.continueWithCode"),
              () => switchTo("reset"),
              "-my-3",
            )}
            <Button
              type="submit"
              pending={pending}
              disabled={!hydrated || !turnstileReady}
              className="w-full sm:w-fit"
            >
              {t("signIn")}
            </Button>
          </form>
          <div className="flex flex-col gap-1">
            {promptLine(t("passwordSignIn.noAccount"), t("passwordSignIn.signUp"), () =>
              switchTo("signup"),
            )}
          </div>
        </div>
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
                  setStep({ name: "email", purpose: step.purpose });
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

      {/* One widget for every step but the last, so "Send a new code" has a fresh token too. */}
      {siteKey && (
        <TurnstileWidget
          siteKey={siteKey}
          action={step.name === "password" ? "tourist_password_sign_in" : "tourist_sign_in"}
          locale={locale}
          onToken={setToken}
          resetKey={resetKey}
        />
      )}
    </div>,
  );
}
