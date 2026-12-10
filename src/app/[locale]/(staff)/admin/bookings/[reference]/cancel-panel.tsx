"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { cancelBooking, type CancelOutcome, type OpsResult } from "@/lib/admin/operations-actions";
import { CANCEL_REASON_MAX } from "@/lib/admin/operations-schemas";
import {
  CANCEL_INITIATORS,
  type CancelInitiator,
  refundPercent,
} from "@/lib/bookings/cancellation";
import { useActionError } from "../../use-action-error";

// Spec 0009 AC-11 to AC-13: who cancels, why, and the outcome stated before confirming, computed with
// the database's own rule (`refundPercent`); the percent shown is sent back, and the database refuses
// `outcome_changed` if its own computation differs. A dialog repeats the outcome. Never says
// "refunded": only "refund requested" (rule 8). Spec 0019: with an open request, a customer cancel
// counts from the request's arrival (Terms 16.5), and the reason starts as a neutral line, never the
// tourist's own words (they would stay in the audit log; security review 2026-12-10).

export function CancelPanel({
  cancellable,
  bookingId,
  reference,
  departsAt,
  freeCancellationHours,
  refundAmount,
  alreadyRefunded,
  renderedAt,
  requestAskedAt,
}: {
  /** False once cancelled (or not yet paid); the outcome of a cancel made here still shows. */
  cancellable: boolean;
  bookingId: string;
  reference: string;
  departsAt: string;
  freeCancellationHours: number;
  /** The confirming payment's captured amount, formatted. */
  refundAmount: string;
  alreadyRefunded: boolean;
  /** The server's clock when the page rendered: the same outcome on the server and in the browser. */
  renderedAt: string;
  /** Spec 0019 AC-14: when the open request arrived (the initiator is already "The tourist"). */
  requestAskedAt?: string;
}) {
  const t = useTranslations("admin.ops.cancel");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const dialog = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [initiator, setInitiator] = useState<CancelInitiator>("customer");
  const [fullRefund, setFullRefund] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<OpsResult<CancelOutcome> | null>(
    cancelBooking,
    null,
  );

  // The page's render time; the database checks again with its own clock at submit.
  const now = new Date(renderedAt);
  const rule = { initiator, departsAt, freeCancellationHours, now, askedAt: requestAskedAt };
  const percent = refundPercent({ ...rule, fullRefund });
  const lateCustomer =
    initiator === "customer" && refundPercent({ ...rule, fullRefund: false }) === 0;
  const outcome = alreadyRefunded
    ? t("outcomeAlready")
    : percent === 100
      ? t("outcomeFull", { amount: refundAmount })
      : t("outcomeNone", { hours: freeCancellationHours });

  if (state?.ok) {
    const done = state.data.alreadyRefunded
      ? t("doneAlready")
      : state.data.refund === "requested"
        ? t("doneRequested")
        : state.data.refund === "failed"
          ? t("doneFailed")
          : t("doneNone");
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="success">{done}</Notice>
        {state.data.refundedAfterPayout && <Notice tone="error">{t("doneAfterPayout")}</Notice>}
      </div>
    );
  }
  if (!cancellable) return <p className="text-body text-ink-muted">{t("notCancellable")}</p>;
  const error = state && !state.ok ? state : null;

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="expectedPercent" value={String(percent)} />
      {error && <Notice tone="error">{message(error.code, error.detail)}</Notice>}
      <SelectField
        label={t("initiator")}
        name="initiator"
        id={`cancel-initiator-${bookingId}`}
        value={initiator}
        onChange={(event) => setInitiator(event.target.value as CancelInitiator)}
        className="max-w-sm"
      >
        {CANCEL_INITIATORS.map((option) => (
          <option key={option} value={option}>
            {t(`initiators.${option}`)}
          </option>
        ))}
      </SelectField>
      <Field
        label={t("reason")}
        hint={t("reasonHint")}
        name="reason"
        id={`cancel-reason-${bookingId}`}
        maxLength={CANCEL_REASON_MAX}
        required
        defaultValue={requestAskedAt ? t("fromRequest") : undefined}
        lang="en"
      />
      {lateCustomer && !alreadyRefunded && (
        <label className="flex min-h-11 items-center gap-3 text-body text-ink">
          <input
            type="checkbox"
            name="fullRefund"
            value="on"
            checked={fullRefund}
            onChange={(event) => setFullRefund(event.target.checked)}
            className="size-5 shrink-0 accent-primary"
          />
          {t("fullRefund")}
        </label>
      )}
      <p role="status" className="rounded-control bg-bg px-4 py-3 text-body text-ink">
        {outcome}
      </p>
      <div>
        <Button
          type="button"
          variant="destructive"
          disabled={!ready}
          onClick={() => {
            if (formRef.current?.reportValidity()) dialog.current?.showModal();
          }}
        >
          {t("submit")}
        </Button>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={`cancel-dialog-${bookingId}`}
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-card bg-surface p-6 shadow-card backdrop:bg-ink/40"
      >
        <h2 id={`cancel-dialog-${bookingId}`} className="text-h2 font-bold text-ink">
          {t("confirmTitle", { reference })}
        </h2>
        <p className="mt-3 text-body text-ink">{outcome}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
            {t("confirmBack")}
          </Button>
          <Button
            type="submit"
            variant="destructive"
            pending={pending}
            pendingLabel={tStaff("saving")}
            onClick={() => dialog.current?.close()}
          >
            {t("confirmYes")}
          </Button>
        </div>
      </dialog>
    </form>
  );
}
