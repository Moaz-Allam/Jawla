"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/config/brand";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import { REPLY_MAX } from "@/lib/reviews/schemas";
import {
  deleteReviewReply,
  type ReviewStaffResult,
  saveReviewReply,
} from "@/lib/reviews/staff-actions";

// Spec 0022 AC-10: the agency's one public reply under a review, from the portal. "Reply" opens the
// box; a saved reply shows with Edit and Delete; a reply Leal hid shows its reason and cannot be
// changed. The server checks the agency and the text again.

const KNOWN = new Set([
  "invalid_reply",
  "contact_details",
  "review_hidden",
  "reply_hidden",
  "reviews_off",
  "not_found",
  "forbidden",
]);

export function ReplyForm({
  reviewId,
  reply,
}: {
  reviewId: string;
  reply: { body: string; hidden: boolean; hiddenReason: string | null } | null;
}) {
  const t = useTranslations("portal.reviews");
  const locale = useLocale() === "ar" ? "ar" : "en";
  const brandName = brand.name[locale];
  const router = useRouter();
  // The result current when the box opened: a newer successful save closes it.
  const [openedAt, setOpenedAt] = useState<ReviewStaffResult | null | undefined>(undefined);
  const [changed, setChanged] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<ReviewStaffResult | null>(
    async (previous, formData) =>
      saveReviewReply(previous, formData).catch(() => ({
        ok: false as const,
        code: "unavailable",
      })),
    null,
  );

  const open = openedAt !== undefined && !(state?.ok && state !== openedAt);

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  if (reply?.hidden) {
    return (
      <div role="status" className="flex flex-col gap-1 rounded-control bg-danger/5 px-4 py-3">
        <p className="text-small font-semibold text-ink">
          {t("replyHidden", { brand: brandName })}
        </p>
        {reply.hiddenReason && (
          <p className="text-body whitespace-pre-line text-ink" dir="auto">
            {reply.hiddenReason}
          </p>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-3">
        {reply && (
          <div className="flex flex-col gap-1 rounded-control bg-muted px-4 py-3">
            <p className="text-small font-semibold text-ink">{t("yourReply")}</p>
            <p className="text-body whitespace-pre-line text-ink" dir="auto">
              {reply.body}
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" onClick={() => setOpenedAt(state)}>
            {reply ? t("edit") : t("reply")}
          </Button>
          {reply && (
            <ConfirmDialog<ReviewStaffResult>
              triggerLabel={t("delete")}
              title={t("deleteTitle")}
              confirmLabel={t("deleteConfirm")}
              cancelLabel={t("cancel")}
              action={async (previous, formData) =>
                deleteReviewReply(previous, formData).catch(() => ({
                  ok: false as const,
                  code: "unavailable",
                }))
              }
              fields={{ reviewId }}
              errorText={t("errors.unavailable")}
              destructive
            >
              <p>{t("deleteBody")}</p>
            </ConfirmDialog>
          )}
        </div>
      </div>
    );
  }

  const code = state && !state.ok && !changed ? state.code : null;
  const message = code
    ? t(`errors.${KNOWN.has(code) ? code : "unavailable"}`, { brand: brandName })
    : null;
  const fieldError = code === "invalid_reply" || code === "contact_details";

  return (
    <form
      noValidate
      onSubmit={(event) => {
        setChanged(false);
        onSubmit(event);
      }}
      onChange={() => setChanged(true)}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="reviewId" value={reviewId} />
      <TextAreaField
        name="body"
        label={t("replyLabel")}
        hint={t("replyHint")}
        defaultValue={reply?.body}
        maxLength={REPLY_MAX}
        rows={4}
        required
        error={fieldError ? (message ?? undefined) : undefined}
        dir="auto"
      />
      {message && !fieldError && <Notice tone="error">{message}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={pending} pendingLabel={t("saving")} disabled={!ready}>
          {t("save")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setOpenedAt(undefined)}
          disabled={pending}
        >
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
