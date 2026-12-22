"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { getPathname, Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { StaffRole } from "@/lib/auth/access";
import {
  CODE_LENGTH,
  isSixDigitCode,
  mapTwoStepError,
  normalizeCode,
  qrImageSource,
  setupFriendlyName,
  type TwoStepError,
} from "@/lib/auth/two-step";
import { spendRecoveryCode } from "@/lib/auth/security-actions";
import { recordTwoStepSetup } from "@/lib/auth/two-step-actions";
import { createClient } from "@/lib/supabase/client";

// Spec 0011 AC-3 to AC-6, spec 0023 AC-7 and AC-8: browser side Supabase Auth, with the staff
// member's own session. Setup removes pending (unverified) factors, enrolls a new one, shows its QR
// code and key once, then verifies the first code and goes on to the recovery codes; code mode
// verifies a code for the existing factor and goes home, or takes a recovery code instead. A correct
// code raises the session to aal2 for its life. The key and codes are never stored, logged, or sent
// anywhere but Supabase Auth and our database, and this page is never session recorded.

type Setup = { factorId: string; qr: string; key: string };
type Problem = TwoStepError | "format" | "recovery_wrong" | "recovery_rate_limited";

export function TwoStepForm({
  mode,
  role,
  brandName,
}: {
  mode: "setup" | "code";
  role: StaffRole;
  brandName: string;
}) {
  const t = useTranslations("twoStep");
  const locale = useLocale() as AppLocale;
  const [useRecovery, setUseRecovery] = useState(false);
  const router = useRouter();
  const hydrated = useHydrated();
  const started = useRef(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [setupFailed, setSetupFailed] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (mode !== "setup" || started.current) return;
    started.current = true;
    void (async () => {
      const supabase = createClient();
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) {
        if (mapTwoStepError(listError, "setup") === "signed_out") return setProblem("signed_out");
        return setSetupFailed(true);
      }
      for (const factor of factors.all) {
        if (factor.factor_type === "totp" && factor.status === "unverified") {
          // A factor another tab already removed is fine.
          await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: setupFriendlyName(brandName, new Date()),
      });
      if (error) return setSetupFailed(true);
      setSetup({ factorId: data.id, qr: qrImageSource(data.totp.qr_code), key: data.totp.secret });
    })().catch(() => setSetupFailed(true));
  }, [mode, brandName]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = normalizeCode(String(new FormData(event.currentTarget).get("code") ?? ""));
    if (!isSixDigitCode(code)) return setProblem("format");
    setPending(true);
    setProblem(null);
    try {
      const supabase = createClient();
      let factorId = setup?.factorId;
      if (mode === "code") {
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) return setProblem(mapTwoStepError(error, mode));
        factorId = data.totp.find((factor) => factor.status === "verified")?.id;
      }
      if (!factorId) return setProblem("unexpected");
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) return setProblem(mapTwoStepError(error, mode));
      if (mode === "setup") {
        // One authenticator per login (G2 review L1): remove anything else left, now that the
        // session is aal2. Supabase already drops other pending factors on verify; this also
        // covers any it keeps. The database refuses admin rights with two verified ones.
        const { data: left } = await supabase.auth.mfa.listFactors();
        for (const factor of left?.all ?? []) {
          if (factor.id !== factorId) await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        // The admin layout and the password and security page record the setup again if this call
        // is lost.
        await recordTwoStepSetup(locale).catch(() => undefined);
        router.replace("/account/recovery-codes");
      } else {
        router.replace(role === "admin" ? "/admin" : "/portal");
      }
      router.refresh();
    } catch {
      setProblem("unexpected");
    } finally {
      setPending(false);
    }
  }

  async function onRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("recovery") ?? "").trim();
    if (code.length === 0) return setProblem("recovery_wrong");
    setPending(true);
    setProblem(null);
    try {
      const result = await spendRecoveryCode(code, locale);
      if (!result.ok) {
        return setProblem(
          result.code === "wrong"
            ? "recovery_wrong"
            : result.code === "rate_limited"
              ? "recovery_rate_limited"
              : "unexpected",
        );
      }
      // The authenticator is gone: an admin sets up a new one at once; an agency lands on its
      // account page, which says two step sign in is now off. A full load reads the new state.
      window.location.assign(
        role === "admin"
          ? getPathname({ href: "/account/two-step", locale: "en" })
          : `${getPathname({ href: "/account/password", locale })}?twoStep=off`,
      );
    } catch {
      setProblem("unexpected");
    } finally {
      setPending(false);
    }
  }

  if (problem === "signed_out") {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="error">{t("errors.signed_out")}</Notice>
        <div>
          <Link href="/login" className={buttonClasses("primary")}>
            {t("signInAgain")}
          </Link>
        </div>
      </div>
    );
  }
  if (mode === "setup" && setupFailed) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <Notice tone="error">{t("errors.unexpected")}</Notice>
        <StartAgain label={t("startAgain")} />
      </div>
    );
  }
  if (mode === "setup" && !setup) {
    return (
      <p className="mt-6 text-body text-ink-muted" role="status">
        {t("preparing")}
      </p>
    );
  }

  return (
    <div className="mt-6 flex flex-col gap-5">
      {setup && (
        <div className="flex flex-col gap-3 ph-no-capture" data-ph-mask>
          <p className="text-body text-ink">{t("scan")}</p>
          {/* An image of the SVG, never inserted as HTML (rule 11). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={setup.qr}
            alt={t("qrAlt")}
            width={192}
            height={192}
            className="size-48 rounded-control border border-ink-muted bg-surface p-2"
          />
          <p className="text-small text-ink-muted">{t("keyLabel")}</p>
          <code
            className="w-fit rounded-control bg-bg px-3 py-2 text-small break-all text-ink"
            dir="ltr"
            data-testid="two-step-key"
          >
            {setup.key}
          </code>
        </div>
      )}
      {problem === "replaced" ? (
        <div className="flex flex-col gap-4">
          <Notice tone="error">{t("errors.replaced")}</Notice>
          <StartAgain label={t("startAgain")} />
        </div>
      ) : mode === "code" && useRecovery ? (
        <form method="post" onSubmit={onRecovery} className="flex flex-col gap-4">
          {problem && problem !== "recovery_wrong" && (
            <Notice tone="error">{t(`errors.${problem}`)}</Notice>
          )}
          {role === "admin" && (
            <p className="text-small text-ink-muted">{t("recoveryAdminNote")}</p>
          )}
          <Field
            label={t("recoveryCode")}
            hint={t("recoveryHint")}
            name="recovery"
            autoComplete="off"
            maxLength={32}
            dir="ltr"
            required
            className="ph-no-capture"
            error={problem === "recovery_wrong" ? t("errors.recovery_wrong") : undefined}
          />
          <Button type="submit" disabled={!hydrated} pending={pending} pendingLabel={t("checking")}>
            {t("recoverySubmit")}
          </Button>
          <SwitchLink
            label={t("useCode")}
            onClick={() => {
              setProblem(null);
              setUseRecovery(false);
            }}
          />
        </form>
      ) : (
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
          {problem && problem !== "format" && !problem.startsWith("recovery_") && (
            <Notice tone="error">{t(`errors.${problem}`)}</Notice>
          )}
          <Field
            label={t("code")}
            hint={t("codeHint")}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={CODE_LENGTH + 2}
            dir="ltr"
            required
            className="ph-no-capture"
            error={problem === "format" ? t("errors.format") : undefined}
          />
          <Button type="submit" disabled={!hydrated} pending={pending} pendingLabel={t("checking")}>
            {t("submit")}
          </Button>
          {mode === "code" && (
            <SwitchLink
              label={t("useRecovery")}
              onClick={() => {
                setProblem(null);
                setUseRecovery(true);
              }}
            />
          )}
        </form>
      )}
    </div>
  );
}

function StartAgain({ label }: { label: string }) {
  return (
    <div>
      <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
        {label}
      </Button>
    </div>
  );
}

function SwitchLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-2"
    >
      {label}
    </button>
  );
}
