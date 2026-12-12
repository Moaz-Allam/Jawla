"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { HIDE_REASON_MAX } from "@/lib/reviews/schemas";
import {
  hideReview,
  restoreReview,
  type ReviewStaffResult,
  setReviewsEnabled,
} from "@/lib/reviews/staff-actions";
import { useActionError } from "../use-action-error";

/**
 * Spec 0022 AC-11: hide a review or a reply with a reason (the traveller, or the agency for a reply,
 * sees it), or restore it. Never for being negative: the hint says so. The database audits both.
 */
export function ModerationForm({
  reviewId,
  target,
  hidden,
}: {
  reviewId: string;
  target: "review" | "reply";
  hidden: boolean;
}) {
  const t = useTranslations("admin.reviews");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const [open, setOpen] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<ReviewStaffResult | null>(
    hidden ? restoreReview : hideReview,
    null,
  );
  if (state?.ok) return <Notice tone="success">{hidden ? t("restored") : t("hidden")}</Notice>;
  const error = state && !state.ok ? state.code : null;

  if (hidden) {
    return (
      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-2">
        <input type="hidden" name="reviewId" value={reviewId} />
        <input type="hidden" name="target" value={target} />
        {error && <Notice tone="error">{message(error)}</Notice>}
        <div>
          <Button
            type="submit"
            variant="secondary"
            disabled={!ready}
            pending={pending}
            pendingLabel={tStaff("saving")}
          >
            {target === "reply" ? t("restoreReply") : t("restore")}
          </Button>
        </div>
      </form>
    );
  }

  if (!open) {
    return (
      <div>
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          {target === "reply" ? t("hideReply") : t("hide")}
        </Button>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="reviewId" value={reviewId} />
      <input type="hidden" name="target" value={target} />
      <TextAreaField
        label={t("reason")}
        hint={target === "reply" ? t("reasonHintReply") : t("reasonHint")}
        name="reason"
        id={`hide-${target}-${reviewId}`}
        rows={3}
        maxLength={HIDE_REASON_MAX}
        required
        error={error ? message(error) : undefined}
        dir="auto"
      />
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          variant="destructive"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {target === "reply" ? t("hideReply") : t("hide")}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

/** Spec 0022: the reviews switch (off until the owner turns it on after the G3 wipe). */
export function ReviewsSwitch({ enabled }: { enabled: boolean }) {
  const t = useTranslations("admin.reviews");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<ReviewStaffResult | null>(
    setReviewsEnabled,
    null,
  );
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      <p className="text-body text-ink">{enabled ? t("switch.on") : t("switch.off")}</p>
      {error && <Notice tone="error">{message(error)}</Notice>}
      <div>
        <Button
          type="submit"
          variant={enabled ? "secondary" : "primary"}
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {enabled ? t("switch.turnOff") : t("switch.turnOn")}
        </Button>
      </div>
    </form>
  );
}
