"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link } from "@/i18n/navigation";
import { createRecoveryCodes } from "@/lib/auth/security-actions";

// Spec 0023 AC-8: the codes live only in this component's state, never in storage or a URL.
export function RecoveryCodes({ home }: { home: "/admin" | "/portal" }) {
  const t = useTranslations("recoveryCodes");
  const locale = useLocale();
  const hydrated = useHydrated();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<"two_step_required" | "unexpected" | null>(null);

  async function create() {
    setPending(true);
    setError(null);
    try {
      const result = await createRecoveryCodes(locale);
      if (result.ok) setCodes(result.data.codes);
      else setError(result.code === "two_step_required" ? "two_step_required" : "unexpected");
    } catch {
      setError("unexpected");
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!codes) return;
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    if (!codes) return;
    const url = URL.createObjectURL(new Blob([`${codes.join("\n")}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = t("fileName");
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!codes) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        {error && <Notice tone="error">{t(`errors.${error}`)}</Notice>}
        <Button
          type="button"
          onClick={() => void create()}
          disabled={!hydrated}
          pending={pending}
          pendingLabel={t("creating")}
        >
          {t("create")}
        </Button>
        <div>
          <Link href={home} className={buttonClasses("secondary")}>
            {t("later")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-col gap-4">
      <Notice tone="info">{t("warning")}</Notice>
      <ol
        className="grid grid-cols-2 gap-2 rounded-control bg-bg p-4 tracking-wide text-body text-ink ph-no-capture"
        dir="ltr"
        data-ph-mask
        data-testid="recovery-codes"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" onClick={() => void copy()}>
          {t("copy")}
        </Button>
        <Button type="button" variant="secondary" onClick={download}>
          {t("download")}
        </Button>
      </div>
      {copied && (
        <p className="text-small text-ink-muted" role="status">
          {t("copied")}
        </p>
      )}
      <div>
        <Link href={home} className={buttonClasses("primary")}>
          {t("continue")}
        </Link>
      </div>
    </div>
  );
}
