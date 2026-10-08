"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { ActionResult, FormState } from "@/lib/actions/result";
import { useActionError } from "./use-action-error";

type ToggleAction = (
  previous: unknown,
  formData: FormData,
) => Promise<ActionResult<{ disabled: boolean }>>;

/**
 * Disable (required reason + confirmation) or enable an agency or a staff account (AC-9, AC-10).
 * `already_disabled` and `ban_sync_failed` are shown as notices; running it again finishes the job.
 */
export function AccessToggleForm({
  action,
  hidden,
  isDisabled,
  idPrefix,
  labels,
}: {
  action: ToggleAction;
  hidden: Record<string, string>;
  isDisabled: boolean;
  idPrefix: string;
  labels: {
    disable: string;
    enable: string;
    reason: string;
    reasonHint?: string;
    confirm: string;
    disabledDone: string;
    enabledDone: string;
  };
}) {
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const {
    state,
    pending,
    onSubmit: formSubmit,
    ready,
  } = useFormAction<FormState<{ disabled: boolean }>>(action, null);
  const tAdmin = useTranslations("admin");
  // The state last asked for. After ban_sync_failed the page already shows the new state, so the
  // toggle would flip it back; retry mode posts the same request again instead (AC-9).
  const [requested, setRequested] = useState<"true" | "false" | null>(null);
  const error = state && !state.ok ? state.code : null;
  const retrying = error === "ban_sync_failed" && requested !== null;
  const value = retrying ? requested : isDisabled ? "false" : "true";

  return (
    <form
      method="post"
      onSubmit={(event) => {
        setRequested(value);
        formSubmit(event);
      }}
      className="flex flex-col gap-3"
    >
      {Object.entries(hidden).map(([name, hiddenValue]) => (
        <input key={name} type="hidden" name={name} value={hiddenValue} />
      ))}
      <input type="hidden" name="disabled" value={value} />

      {state?.ok && (
        <Notice tone="success">
          {state.data.disabled ? labels.disabledDone : labels.enabledDone}
        </Notice>
      )}
      {error && error !== "reason_required" && error !== "confirm_required" && (
        <Notice tone={error === "already_disabled" ? "info" : "error"}>{message(error)}</Notice>
      )}

      {!isDisabled && !retrying && (
        <>
          <TextAreaField
            id={`${idPrefix}-reason`}
            label={labels.reason}
            hint={labels.reasonHint}
            name="reason"
            maxLength={500}
            rows={2}
            required
            error={error === "reason_required" ? message(error) : undefined}
          />
          <label className="flex items-start gap-3 text-small text-ink">
            <input
              type="checkbox"
              name="confirm"
              value="yes"
              required
              aria-invalid={error === "confirm_required" || undefined}
              className="mt-0.5 size-5 shrink-0 accent-danger"
            />
            <span>
              {labels.confirm}
              {error === "confirm_required" && (
                <span className="block font-semibold text-danger">{message(error)}</span>
              )}
            </span>
          </label>
        </>
      )}

      <div>
        {retrying ? (
          <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
            {tAdmin("retrySync")}
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={!ready}
            variant={isDisabled ? "primary" : "destructive"}
            pending={pending}
            pendingLabel={tStaff("saving")}
          >
            {isDisabled ? labels.enable : labels.disable}
          </Button>
        )}
      </div>
    </form>
  );
}
