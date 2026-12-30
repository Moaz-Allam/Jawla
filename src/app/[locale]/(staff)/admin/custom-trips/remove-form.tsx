"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionResult } from "@/lib/actions/result";
import { removeCustomOffer, removeCustomRequest } from "@/lib/custom-trips/admin-actions";
import { REMOVE_REASON_MAX } from "@/lib/custom-trips/groups";
import { useActionError } from "../use-action-error";

/** Spec 0033 AC-24: removes a request or one offer for good, with a reason that only the audit log keeps. */
export function RemoveForm({
  id,
  target,
  name,
}: {
  id: string;
  target: "request" | "offer";
  /** Whose offer, so several buttons on one page have different names. */
  name?: string;
}) {
  const t = useTranslations("admin.ops.customTrips");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const [open, setOpen] = useState(false);
  const { state, pending, onSubmit, ready } = useFormAction<ActionResult | null>(
    target === "offer" ? removeCustomOffer : removeCustomRequest,
    null,
  );
  const label = t(target === "offer" ? "removeOffer" : "removeRequest");

  if (!open) {
    return (
      <Button
        type="button"
        variant="secondary"
        aria-label={name ? `${label}: ${name}` : undefined}
        onClick={() => setOpen(true)}
        disabled={!ready}
      >
        {label}
      </Button>
    );
  }
  return (
    <form method="post" onSubmit={onSubmit} className="flex max-w-xl flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-small text-ink">
        {t(target === "offer" ? "removeOfferBody" : "removeRequestBody")}
      </p>
      <TextAreaField
        label={t("reason")}
        hint={t("reasonHint")}
        name="reason"
        id={`remove-${id}`}
        rows={2}
        maxLength={REMOVE_REASON_MAX}
        required
        error={state && !state.ok ? message(state.code) : undefined}
        dir="auto"
      />
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          variant="destructive"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {label}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
          {t("keep")}
        </Button>
      </div>
    </form>
  );
}
