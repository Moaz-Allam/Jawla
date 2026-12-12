"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import { deleteReview, type ReviewState, saveReview } from "@/lib/reviews/actions";
import { COMMENT_MAX } from "@/lib/reviews/schemas";
import { formatNumber } from "@/lib/trips/format";
import { Stars } from "./stars";

// Spec 0022 AC-4: the booking page's review. `StarInput` is five radio buttons drawn as stars (a
// native radio group: arrow keys move, each star is labelled "4 stars", the choice is written
// beside them, and the row follows the page direction). `ReviewForm` posts or saves the review;
// `OwnReview` shows it with Edit and Delete while the edit window lasts. The server checks access
// again and decides everything; once saved, the page reloads to show it. The comment is masked from
// session replay.

const STAR_PATH = "M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z";

const KNOWN = new Set([
  "invalid_rating",
  "invalid_comment",
  "contact_details",
  "reviews_off",
  "booking_not_reviewable",
  "review_window_closed",
  "review_final",
  "review_hidden",
  "review_limit",
  "rate_limited",
  "not_found",
]);

export function StarInput({
  name,
  defaultValue = 0,
  error,
}: {
  name: string;
  defaultValue?: number;
  error?: string;
}) {
  const t = useTranslations("booking.review");
  const locale = useLocale() === "ar" ? "ar" : "en";
  const [value, setValue] = useState(defaultValue);
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const errorId = useId();

  return (
    <fieldset
      className="flex flex-col gap-1"
      aria-describedby={error ? errorId : undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className="mb-1 text-small font-semibold text-ink">{t("rating")}</legend>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((star) => (
            <label
              key={star}
              className="flex size-11 cursor-pointer items-center justify-center"
              onMouseEnter={() => setHover(star)}
            >
              <input
                type="radio"
                name={name}
                value={star}
                checked={value === star}
                onChange={() => setValue(star)}
                className="peer sr-only"
              />
              <span className="sr-only">
                {t("stars", { count: star, number: formatNumber(star, locale) })}
              </span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
                className={`size-8 rounded-control peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary ${
                  star <= shown ? "text-accent" : "text-ink-faint"
                }`}
              >
                <path
                  d={STAR_PATH}
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth={1}
                  strokeLinejoin="round"
                />
              </svg>
            </label>
          ))}
        </div>
        <p className="text-small text-ink" aria-live="polite">
          {value ? t("chosen", { number: formatNumber(value, locale) }) : t("choose")}
        </p>
      </div>
      {error && (
        <p id={errorId} className="text-small text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function ReviewForm({
  reference,
  initial,
  onCancel,
  onSaved,
}: {
  reference: string;
  /** Editing: the review as it is now. */
  initial?: { rating: number; comment: string };
  onCancel?: () => void;
  /** Editing: closes the form once the change is saved, so the review shows as it now is. */
  onSaved?: () => void;
}) {
  const t = useTranslations("booking.review");
  const router = useRouter();
  const [changed, setChanged] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<ReviewState>(
    async (previous, formData) =>
      saveReview(previous, formData).catch(() => ({ ok: false as const, code: "unavailable" })),
    null,
  );

  useEffect(() => {
    if (!state?.ok) return;
    router.refresh();
    onSaved?.();
  }, [state, router, onSaved]);

  const code = state && !state.ok && !changed ? state.code : null;
  const message = code ? t(`errors.${KNOWN.has(code) ? code : "unavailable"}`) : null;
  const fieldCode = code === "invalid_comment" || code === "contact_details" ? code : null;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        setChanged(false);
        onSubmit(event);
      }}
      onChange={() => setChanged(true)}
      data-ph-mask
      className="ph-no-capture flex flex-col gap-4"
    >
      <input type="hidden" name="reference" value={reference} />
      <StarInput
        name="rating"
        defaultValue={initial?.rating}
        error={code === "invalid_rating" ? (message ?? undefined) : undefined}
      />
      <TextAreaField
        name="comment"
        label={t("comment")}
        hint={t("commentHint")}
        defaultValue={initial?.comment}
        maxLength={COMMENT_MAX}
        rows={5}
        required
        error={fieldCode ? (message ?? undefined) : undefined}
        dir="auto"
      />
      <p className="text-small text-ink-muted">{t("publicNote")}</p>
      {message && !fieldCode && code !== "invalid_rating" && (
        <Notice tone="error">{message}</Notice>
      )}
      {state?.ok && <Notice tone="success">{initial ? t("saved") : t("posted")}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          pending={pending}
          pendingLabel={t("posting")}
          disabled={!ready || state?.ok === true}
        >
          {initial ? t("save") : t("post")}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

export function OwnReview({
  reference,
  review,
  canEdit,
  editableUntil,
  verified,
}: {
  reference: string;
  review: { rating: number; comment: string; reviewerName: string | null; edited: boolean };
  canEdit: boolean;
  /** "Verified booking · Travelled March 2027", as the review shows publicly. */
  verified: string;
  /** "12 Jan 2027", while the edit window lasts. */
  editableUntil: string | null;
}) {
  const t = useTranslations("booking.review");
  const reviews = useTranslations("reviews");
  const locale = useLocale() === "ar" ? "ar" : "en";
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const closeSaved = useCallback(() => {
    setEditing(false);
    setSaved(true);
  }, []);

  if (editing && canEdit) {
    return (
      <ReviewForm
        reference={reference}
        initial={{ rating: review.rating, comment: review.comment }}
        onCancel={() => setEditing(false)}
        onSaved={closeSaved}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {saved && <Notice tone="success">{t("saved")}</Notice>}
      <div className="flex flex-col gap-2 rounded-control bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Stars
            value={review.rating}
            label={reviews("outOf", { rating: formatNumber(review.rating, locale) })}
          />
          <p className="text-body font-semibold text-ink" dir="auto">
            {review.reviewerName ?? reviews("verifiedTraveller")}
          </p>
          {review.edited && <p className="text-small text-ink-muted">{reviews("edited")}</p>}
        </div>
        <p className="text-small text-ink-muted">{verified}</p>
        <p className="text-body whitespace-pre-line text-ink" dir="auto">
          {review.comment}
        </p>
      </div>
      {canEdit && editableUntil ? (
        <>
          <p className="text-small text-ink-muted">{t("editableUntil", { date: editableUntil })}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setSaved(false);
                setEditing(true);
              }}
            >
              {t("edit")}
            </Button>
            <ConfirmDialog<NonNullable<ReviewState>>
              triggerLabel={t("delete")}
              title={t("deleteTitle")}
              confirmLabel={t("deleteConfirm")}
              cancelLabel={t("cancel")}
              action={async (previous, formData) =>
                deleteReview(previous, formData).catch(() => ({
                  ok: false as const,
                  code: "unavailable",
                }))
              }
              fields={{ reference }}
              errorText={t("deleteFailed")}
              destructive
            >
              <p>{t("deleteBody")}</p>
            </ConfirmDialog>
          </div>
        </>
      ) : (
        <p className="text-small text-ink-muted">{t("final")}</p>
      )}
    </div>
  );
}
