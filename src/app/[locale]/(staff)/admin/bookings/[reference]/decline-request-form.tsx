"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { declineCancellationRequest, type OpsResult } from "@/lib/admin/operations-actions";
import { CANCEL_REASON_MAX } from "@/lib/admin/operations-schemas";
import { useActionError } from "../../use-action-error";

/**
 * Spec 0019 AC-14: declines a tourist's open cancellation request with a note the tourist sees on
 * the booking page. The database refuses a request that is no longer open (`invalid_state`).
 */
export function DeclineRequestForm({ requestId }: { requestId: string }) {
  const t = useTranslations("admin.ops.requests");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<OpsResult | null>(
    declineCancellationRequest,
    null,
  );
  if (state?.ok) return <Notice tone="success">{t("declined")}</Notice>;
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="requestId" value={requestId} />
      <TextAreaField
        label={t("note")}
        hint={t("noteHint")}
        name="note"
        id={`decline-note-${requestId}`}
        rows={3}
        maxLength={CANCEL_REASON_MAX}
        required
        error={error ? message(error) : undefined}
        dir="auto"
      />
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("decline")}
        </Button>
      </div>
    </form>
  );
}
