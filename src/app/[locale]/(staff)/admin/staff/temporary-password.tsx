"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Shows a temporary password exactly once (AC-6, AC-7). Masked in session replay and excluded from
 * analytics capture (AC-16); it is never stored, so once dismissed it is gone.
 */
export function TemporaryPassword({
  email,
  password,
  onDone,
}: {
  email: string;
  password: string;
  onDone: () => void;
}) {
  const t = useTranslations("admin.staff.temporaryPassword");
  const [copied, setCopied] = useState(false);

  return (
    <div
      role="status"
      className="ph-no-capture flex flex-col gap-3 rounded-card border border-accent bg-accent/10 p-4"
      data-ph-mask
    >
      <p className="text-body font-semibold text-ink">{t("title", { email })}</p>
      <p className="text-small text-ink">{t("body")}</p>
      <code
        dir="ltr"
        className="self-start rounded-control border border-ink-muted/40 bg-surface px-3 py-2 font-mono text-h2 tracking-wider text-ink select-all"
      >
        {password}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? t("copied") : t("copy")}
        </Button>
        <Button onClick={onDone}>{t("done")}</Button>
      </div>
    </div>
  );
}
