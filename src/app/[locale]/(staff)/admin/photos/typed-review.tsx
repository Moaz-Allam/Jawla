"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import { reviewTypedActivity } from "@/lib/trips/standard/actions";

/**
 * Spec 0034: approve or decline one activity an agency typed. Approved words show on that trip's page
 * as they are written, so decline anything with contact details, prices, or words that are not an
 * activity.
 */
export function TypedReview({ id, text }: { id: string; text: string }) {
  const t = useTranslations("admin.photos.typed");
  const message = useActionError();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const decide = (decision: "approved" | "declined") =>
    start(async () => {
      const done = await reviewTypedActivity({ id, decision });
      if (!done.ok) return setResult({ ok: false, text: message(done.code) });
      setResult({
        ok: true,
        text: done.data.published
          ? t("published")
          : done.data.refused
            ? message(done.data.refused.code)
            : t(decision),
      });
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-body font-semibold text-ink" dir="auto">
        {text}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" pending={pending} onClick={() => decide("approved")}>
          {t("approve")}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => decide("declined")}>
          {t("decline")}
        </Button>
      </div>
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.text}</Notice>}
    </div>
  );
}
