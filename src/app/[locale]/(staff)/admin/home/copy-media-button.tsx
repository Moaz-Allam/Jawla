"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { copyOldMediaToR2 } from "@/lib/media/legacy-actions";
import { useActionError } from "../use-action-error";

// Spec 0027: copies the files the site uses from the old Supabase bucket to R2, once, after the
// move. Running it again copies nothing.
export function CopyMediaButton() {
  const t = useTranslations("admin.homePage");
  const message = useActionError();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; text: string } | null>(
    null,
  );

  async function run() {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await copyOldMediaToR2();
      if (!result.ok) {
        setFeedback({ tone: "error", text: message(result.code) });
        return;
      }
      const { checked, copied, present, missing, failed } = result.data;
      setFeedback({
        tone: failed > 0 ? "error" : "success",
        text: t("copyMediaResult", { checked, copied, present, missing, failed }),
      });
    } catch {
      setFeedback({ tone: "error", text: message("unexpected") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <Button type="button" variant="secondary" onClick={run} disabled={busy}>
        {busy ? t("copyMediaBusy") : t("copyMedia")}
      </Button>
      {feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null}
    </div>
  );
}
