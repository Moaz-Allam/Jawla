"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { type OpsResult, updateSettlements } from "@/lib/admin/operations-actions";
import {
  HOLD_REASON_MAX,
  PAYOUT_REFERENCE_MAX,
  SETTLEMENT_ACTIONS,
  type SettlementAction,
} from "@/lib/admin/operations-schemas";
import { useActionError } from "./use-action-error";

// Spec 0009 AC-8, AC-9: process, settle (one reference and date), hold (one reason), or release, for
// the settlements picked on the list (checkboxes outside the form point at it with `form=`) or the
// one on a booking page (`ids`). The database does the whole batch or nothing and names the first
// failing booking. Nothing here moves money (rule 6).

export function SettlementActionForm({
  formId,
  ids,
  actions = SETTLEMENT_ACTIONS,
  today,
  empty = false,
}: {
  /** The list shows no rows: only the result of an action applied here still shows. */
  empty?: boolean;
  formId: string;
  /** The settlement on a booking page; the list page sends its checked boxes instead. */
  ids?: string[];
  actions?: readonly SettlementAction[];
  /** Today in Cairo (YYYY-MM-DD), the default and latest payout date. */
  today: string;
}) {
  const t = useTranslations("admin.ops.settlement");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const [action, setAction] = useState<SettlementAction>(actions[0] ?? "process");
  const { state, pending, onSubmit, ready } = useFormAction<OpsResult<{ count: number }> | null>(
    updateSettlements,
    null,
  );
  const error = state && !state.ok ? state : null;

  if (empty) {
    return state?.ok ? (
      <Notice tone="success">{t("done", { count: state.data.count })}</Notice>
    ) : null;
  }

  return (
    <form id={formId} method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      {ids?.map((id) => (
        <input key={id} type="hidden" name="ids" value={id} />
      ))}
      <p className="text-small text-ink-muted">{t("noMoney")}</p>
      {state?.ok && <Notice tone="success">{t("done", { count: state.data.count })}</Notice>}
      {error && <Notice tone="error">{message(error.code, error.detail)}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t("action")}
          name="action"
          id={`${formId}-action`}
          value={action}
          onChange={(event) => setAction(event.target.value as SettlementAction)}
        >
          {actions.map((option) => (
            <option key={option} value={option}>
              {t(`actions.${option}`)}
            </option>
          ))}
        </SelectField>
        {action === "settle" && (
          <>
            <Field
              label={t("payoutReference")}
              name="reference"
              id={`${formId}-reference`}
              maxLength={PAYOUT_REFERENCE_MAX}
              autoComplete="off"
              required
            />
            <Field
              label={t("paidOn")}
              name="paidOn"
              id={`${formId}-paid-on`}
              type="date"
              defaultValue={today}
              max={today}
              required
            />
          </>
        )}
        {action === "hold" && (
          <Field
            label={t("reasonLabel")}
            name="reason"
            id={`${formId}-reason`}
            maxLength={HOLD_REASON_MAX}
            required
          />
        )}
      </div>
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("apply")}
        </Button>
      </div>
    </form>
  );
}
