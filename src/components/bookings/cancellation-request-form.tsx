"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import {
  type CancellationRequestState,
  requestCancellation,
} from "@/lib/bookings/cancellation-request-actions";
import { CANCELLATION_REASON_MAX } from "@/lib/bookings/schemas";

// The booking page's cancellation request (spec 0019 AC-13): a reason and "Request cancellation".
// The server checks access again and decides everything; once sent, the page reloads to show the
// open request. The reason is masked from session replay and never shown back.

const KNOWN = new Set([
  "invalid_reason",
  "booking_not_cancellable",
  "request_pending",
  "too_many_requests",
  "not_found",
]);

export function CancellationRequestForm({ reference }: { reference: string }) {
  const t = useTranslations("booking.cancelRequest");
  const router = useRouter();
  const [changed, setChanged] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<CancellationRequestState>(
    async (previous, formData) =>
      requestCancellation(previous, formData).catch(() => ({
        ok: false as const,
        code: "unavailable",
      })),
    null,
  );

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  const code = state && !state.ok ? state.code : null;
  const error = code && !changed ? t(`errors.${KNOWN.has(code) ? code : "unavailable"}`) : null;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        setChanged(false);
        onSubmit(event);
      }}
      onChange={() => setChanged(true)}
      data-ph-mask
      className="ph-no-capture flex flex-col gap-3"
    >
      <input type="hidden" name="reference" value={reference} />
      <TextAreaField
        name="reason"
        label={t("reason")}
        hint={t("reasonHint")}
        maxLength={CANCELLATION_REASON_MAX}
        required
        error={code === "invalid_reason" && !changed ? (error ?? undefined) : undefined}
        dir="auto"
      />
      {error && code !== "invalid_reason" && <Notice tone="error">{error}</Notice>}
      {state?.ok && <Notice tone="success">{t("sent")}</Notice>}
      <div>
        <Button
          type="submit"
          variant="secondary"
          pending={pending}
          pendingLabel={t("sending")}
          disabled={!ready || state?.ok === true}
        >
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
