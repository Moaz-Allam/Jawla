"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import type { StaffRole } from "@/lib/auth/access";
import { signOutOtherSessions, turnOffTwoStep } from "@/lib/auth/security-actions";
import { CODE_LENGTH, isSixDigitCode, normalizeCode } from "@/lib/auth/two-step";

type Props = {
  role: StaffRole;
  twoStepOn: boolean;
  /** Unused recovery codes, or null when two step sign in is off. */
  recoveryLeft: number | null;
  /** Set after a recovery code turned two step sign in off (spec 0023 AC-8). */
  recoveryUsed: boolean;
};

// Spec 0023 AC-7, AC-8, AC-10: two step sign in (on or off for agencies, always on for admins), the
// recovery codes left, and "sign out of all other sessions". Turning two step sign in off takes a
// code from the authenticator (spec 0023 follow up), so an open session alone cannot do it.
export function SecuritySettings({ role, twoStepOn, recoveryLeft, recoveryUsed }: Props) {
  const t = useTranslations("security");
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState<"off" | "sessions" | null>(null);
  const [codeError, setCodeError] = useState(false);
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(
    recoveryUsed && !twoStepOn ? { tone: "info", text: t("recoveryUsedOff") } : null,
  );

  async function turnOff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = normalizeCode(String(new FormData(form).get("code") ?? ""));
    setNotice(null);
    if (!isSixDigitCode(code)) return setCodeError(true);
    setCodeError(false);
    setPending("off");
    try {
      const result = await turnOffTwoStep(code, locale);
      form.reset();
      if (result.ok) {
        setNotice({ tone: "success", text: t("turnedOff") });
        router.refresh();
      } else {
        setNotice({ tone: "error", text: failure(result.code) });
      }
    } catch {
      setNotice({ tone: "error", text: t("errors.unexpected") });
    } finally {
      setPending(null);
    }
  }

  async function endOthers() {
    setPending("sessions");
    setNotice(null);
    try {
      const result = await signOutOtherSessions();
      if (result.ok) {
        setNotice({
          tone: "success",
          text: t("signedOutOthers", { count: result.data.ended }),
        });
      } else {
        setNotice({ tone: "error", text: failure(result.code) });
      }
    } catch {
      setNotice({ tone: "error", text: t("errors.unexpected") });
    } finally {
      setPending(null);
    }
  }

  function failure(code: string) {
    switch (code) {
      case "two_step_required":
      case "invalid_code":
      case "rate_limited":
      case "signed_out":
        return t(`errors.${code}`);
      default:
        return t("errors.unexpected");
    }
  }

  return (
    <section
      className="mt-8 rounded-card bg-surface p-6 shadow-card md:p-8"
      aria-labelledby="security-title"
    >
      <h2 id="security-title" className="text-h3 font-bold text-primary">
        {t("title")}
      </h2>
      {notice && (
        <Notice tone={notice.tone} className="mt-4">
          {notice.text}
        </Notice>
      )}

      <div className="mt-6 flex flex-col gap-3">
        <h3 className="text-body font-semibold text-ink">{t("twoStepTitle")}</h3>
        <p className="text-body text-ink-muted" data-testid="two-step-status">
          {role === "admin" ? t("twoStepAdmin") : twoStepOn ? t("twoStepOn") : t("twoStepOff")}
        </p>
        {role === "agency" && (
          <div>
            {twoStepOn ? (
              <form
                method="post"
                onSubmit={(event) => void turnOff(event)}
                className="flex flex-col gap-3"
              >
                <p className="text-body text-ink-muted">{t("turnOffIntro")}</p>
                <Field
                  label={t("turnOffCode")}
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={CODE_LENGTH + 2}
                  dir="ltr"
                  required
                  className="ph-no-capture"
                  error={codeError ? t("errors.format") : undefined}
                />
                <div>
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={!hydrated}
                    pending={pending === "off"}
                  >
                    {t("turnOff")}
                  </Button>
                </div>
              </form>
            ) : (
              <Link href="/account/two-step" className={buttonClasses("primary")}>
                {t("turnOn")}
              </Link>
            )}
          </div>
        )}
      </div>

      {twoStepOn && recoveryLeft !== null && (
        <div className="mt-6 flex flex-col gap-3 border-t border-ink-muted/20 pt-6">
          <h3 className="text-body font-semibold text-ink">{t("recoveryTitle")}</h3>
          <p className="text-body text-ink-muted">{t("recoveryLeft", { count: recoveryLeft })}</p>
          <div>
            <Link href="/account/recovery-codes" className={buttonClasses("secondary")}>
              {t("recoveryCreate")}
            </Link>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 border-t border-ink-muted/20 pt-6">
        <h3 className="text-body font-semibold text-ink">{t("sessionsTitle")}</h3>
        <p className="text-body text-ink-muted">{t("sessionsIntro")}</p>
        <div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void endOthers()}
            disabled={!hydrated}
            pending={pending === "sessions"}
          >
            {t("signOutOthers")}
          </Button>
        </div>
      </div>
    </section>
  );
}
