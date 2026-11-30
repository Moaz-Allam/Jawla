"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import {
  CODE_LENGTH,
  isSixDigitCode,
  mapTwoStepError,
  normalizeCode,
  qrImageSource,
  setupFriendlyName,
  type TwoStepError,
} from "@/lib/auth/two-step";
import { recordTwoStepSetup } from "@/lib/auth/two-step-actions";
import { createClient } from "@/lib/supabase/client";

// Spec 0011 AC-3 to AC-6: browser side Supabase Auth, with the admin's own session. Setup removes
// pending (unverified) factors, enrolls a new one, shows its QR code and key once, then verifies the
// first code; code mode verifies a code for the existing factor. A correct code raises the session
// to aal2 for its life; the destination is always /admin. The key and code are never stored, logged,
// or sent anywhere but Supabase Auth, and this page is never session recorded.

type Setup = { factorId: string; qr: string; key: string };
type Problem = TwoStepError | "format";

export function TwoStepForm({ mode, brandName }: { mode: "setup" | "code"; brandName: string }) {
  const t = useTranslations("twoStep");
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
        // One authenticator per admin (G2 review L1): remove anything else left, now that the
        // session is aal2. Supabase already drops other pending factors on verify; this also
        // covers any it keeps. The database refuses admin rights with two verified ones.
        const { data: left } = await supabase.auth.mfa.listFactors();
        for (const factor of left?.all ?? []) {
          if (factor.id !== factorId) await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        // The admin layout records the setup again if this call is lost.
        await recordTwoStepSetup().catch(() => undefined);
      }
      router.replace("/admin");
      router.refresh();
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
      ) : (
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
          {problem && problem !== "format" && (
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
