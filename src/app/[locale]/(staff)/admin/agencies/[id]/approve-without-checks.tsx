"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { FormState } from "@/lib/actions/result";
import { approveAgencyWithoutChecks } from "@/lib/verification/actions";
import { useActionError } from "../../use-action-error";

// Owner 2026-12-22: approve an agency without its five requirement checks. A confirm box first;
// the database records the approval as without checks and marks no requirement checked.

export function ApproveWithoutChecks({ agencyId }: { agencyId: string }) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ approved: true }>>(
    approveAgencyWithoutChecks,
    null,
  );

  return (
    <form
      method="post"
      onSubmit={onSubmit}
      aria-labelledby={`approve-without-checks-${agencyId}`}
      className="mt-6 flex flex-col gap-3 rounded-control border border-ink-muted/20 p-4"
    >
      <input type="hidden" name="agencyId" value={agencyId} />
      <h3 id={`approve-without-checks-${agencyId}`} className="text-body font-bold text-ink">
        {t("verification.withoutChecks.title")}
      </h3>
      <p className="max-w-2xl text-small text-ink-muted">{t("verification.withoutChecks.intro")}</p>
      {state?.ok && <Notice tone="success">{t("verification.withoutChecks.done")}</Notice>}
      {state && !state.ok && <Notice tone="error">{message(state.code)}</Notice>}
      <label className="flex min-h-11 items-center gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          required
          className="size-5 shrink-0 accent-primary"
        />
        {t("verification.withoutChecks.confirm")}
      </label>
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("verification.withoutChecks.button")}
        </Button>
      </div>
    </form>
  );
}
