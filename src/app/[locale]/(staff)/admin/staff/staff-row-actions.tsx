"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { FormState } from "@/lib/actions/result";
import { issueTemporaryPassword, setStaffDisabled } from "@/lib/admin/actions";
import { AccessToggleForm } from "../access-toggle-form";
import { useActionError } from "../use-action-error";
import { TemporaryPassword } from "./temporary-password";

type Issued = { email: string; temporaryPassword: string };

/** Per account actions (AC-7, AC-10): issue a temporary password, disable or enable. */
export function StaffRowActions({
  userId,
  displayName,
  isDisabled,
  isSelf,
}: {
  userId: string;
  displayName: string;
  isDisabled: boolean;
  isSelf: boolean;
}) {
  const t = useTranslations("admin.staff");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const {
    state: issued,
    pending: issuing,
    onSubmit: issueSubmit,
    ready,
  } = useFormAction<FormState<Issued>>(issueTemporaryPassword, null);
  const [confirmingIssue, setConfirmingIssue] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (issued?.ok && dismissed !== issued.data.temporaryPassword) {
    return (
      <TemporaryPassword
        email={issued.data.email}
        password={issued.data.temporaryPassword}
        onDone={() => {
          setDismissed(issued.data.temporaryPassword);
          setConfirmingIssue(false);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {issued && !issued.ok && <Notice tone="error">{message(issued.code)}</Notice>}

      {confirmingIssue ? (
        <form method="post" onSubmit={issueSubmit} className="flex flex-col gap-2">
          <input type="hidden" name="userId" value={userId} />
          <p className="text-small text-ink">{t("issueConfirm", { name: displayName })}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={!ready}
              pending={issuing}
              pendingLabel={tStaff("saving")}
            >
              {t("issuePassword")}
            </Button>
            <Button variant="secondary" onClick={() => setConfirmingIssue(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setConfirmingIssue(true)}>
            {t("issuePassword")}
          </Button>
        </div>
      )}

      {!isSelf && (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-control px-1 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {isDisabled ? t("enable") : t("disable")}
          </summary>
          <div className="mt-2">
            <AccessToggleForm
              action={setStaffDisabled}
              hidden={{ userId }}
              isDisabled={isDisabled}
              idPrefix={`staff-${userId}`}
              labels={{
                disable: t("disable"),
                enable: t("enable"),
                reason: t("reason"),
                confirm: t("confirmDisable", { name: displayName }),
                disabledDone: t("disabledDone"),
                enabledDone: t("enabledDone"),
              }}
            />
          </div>
        </details>
      )}
    </div>
  );
}
