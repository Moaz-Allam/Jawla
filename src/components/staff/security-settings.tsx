"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import type { StaffRole } from "@/lib/auth/access";
import { signOutOtherSessions, turnOffTwoStep } from "@/lib/auth/security-actions";

type Props = {
  role: StaffRole;
  twoStepOn: boolean;
  /** Unused recovery codes, or null when two step sign in is off. */
  recoveryLeft: number | null;
  /** Set after a recovery code turned two step sign in off (spec 0023 AC-8). */
  recoveryUsed: boolean;
};

// Spec 0023 AC-7, AC-8, AC-10: two step sign in (on or off for agencies, always on for admins), the
// recovery codes left, and "sign out of all other sessions".
export function SecuritySettings({ role, twoStepOn, recoveryLeft, recoveryUsed }: Props) {
  const t = useTranslations("security");
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState<"off" | "sessions" | null>(null);
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(
    recoveryUsed && !twoStepOn ? { tone: "info", text: t("recoveryUsedOff") } : null,
  );

  async function turnOff() {
    if (!window.confirm(t("turnOffConfirm"))) return;
    setPending("off");
    setNotice(null);
    try {
      const result = await turnOffTwoStep(locale);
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
    return code === "two_step_required" ? t("errors.two_step_required") : t("errors.unexpected");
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
              <Button
                type="button"
                variant="secondary"
                onClick={() => void turnOff()}
                disabled={!hydrated}
                pending={pending === "off"}
              >
                {t("turnOff")}
              </Button>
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
