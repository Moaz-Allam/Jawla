"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { FormState } from "@/lib/actions/result";
import { saveAgencyVerification } from "@/lib/verification/actions";
import { needsUncheckedConfirmation } from "@/lib/verification/logic";
import {
  NOTES_MAX,
  VERIFICATION_STATUSES,
  type VerificationStatus,
} from "@/lib/verification/schemas";
import { useActionError } from "../../use-action-error";

// Spec 0006 slice 08b, AC-15, AC-16, AC-19: the record's status and internal notes. Choosing Approved
// with unchecked items shows a confirmation tick (it is not blocked); choosing Suspended says what it
// does, with the agency's upcoming confirmed bookings. A Suspended save also re syncs the login's
// ban, so saving again after `ban_sync_failed` finishes the job.

export function VerificationForm({
  agencyId,
  status,
  notes,
  checked,
  total,
  upcomingBookings,
}: {
  agencyId: string;
  status: VerificationStatus;
  notes: string | null;
  checked: number;
  total: number;
  upcomingBookings: number;
}) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const [selected, setSelected] = useState<VerificationStatus>(status);
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ status: string }>>(
    saveAgencyVerification,
    null,
  );
  const error = state && !state.ok ? state.code : null;
  const askConfirm = needsUncheckedConfirmation({ from: status, to: selected, checked });

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="agencyId" value={agencyId} />
      {state?.ok && <Notice tone="success">{t("verification.saved")}</Notice>}
      {error && error !== "invalid_notes" && error !== "unchecked_items" && (
        <Notice tone="error">
          {/* Saving again re syncs the block (AC-19); the Access form's retry button is not shown here. */}
          {error === "ban_sync_failed" ? t("verification.banSyncFailed") : message(error)}
        </Notice>
      )}
      <SelectField
        label={t("verification.status")}
        name="status"
        id={`verification-status-${agencyId}`}
        value={selected}
        onChange={(event) => setSelected(event.target.value as VerificationStatus)}
        className="max-w-sm"
      >
        {VERIFICATION_STATUSES.map((option) => (
          <option key={option} value={option}>
            {t(`verification.statuses.${option}`)}
          </option>
        ))}
      </SelectField>

      {askConfirm && (
        <label className="flex items-start gap-3 text-small text-ink">
          <input
            type="checkbox"
            name="confirmUnchecked"
            value="on"
            aria-invalid={error === "unchecked_items" || undefined}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span>
            {t("verification.confirmUnchecked", { count: total - checked })}
            {error === "unchecked_items" && (
              <span className="block font-semibold text-danger">{message(error)}</span>
            )}
          </span>
        </label>
      )}

      {selected === "suspended" && (
        <Notice tone="info">{t("verification.suspendWarning", { count: upcomingBookings })}</Notice>
      )}

      <TextAreaField
        label={t("verification.notes")}
        hint={t("verification.notesHint", { max: NOTES_MAX })}
        name="notes"
        id={`verification-notes-${agencyId}`}
        defaultValue={notes ?? ""}
        maxLength={NOTES_MAX}
        rows={4}
        lang="en"
        error={error === "invalid_notes" ? message(error) : undefined}
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("verification.save")}
        </Button>
      </div>
    </form>
  );
}
