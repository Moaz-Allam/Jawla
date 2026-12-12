"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import type { FormState } from "@/lib/actions/result";
import { deleteTrip } from "@/lib/trips/actions";
import { useActionError } from "../../use-action-error";

// AC-7: only a never published draft can be deleted, with its media and files.
export function DeleteTripPanel({
  tripId,
  wasPublished,
  backPath = "/admin/trips",
}: {
  tripId: string;
  wasPublished: boolean;
  /** Where to go once the draft is gone. */
  backPath?: string;
}) {
  const t = useTranslations("admin.trips.danger");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(deleteTrip, null);

  useEffect(() => {
    if (state?.ok) router.push(backPath);
  }, [state, router, backPath]);

  return (
    <section
      aria-labelledby="delete-trip"
      className="flex flex-col gap-3 rounded-card border border-danger/30 bg-surface p-5 md:p-6"
    >
      <h2 id="delete-trip" className="text-h2 font-bold text-ink md:text-h2-lg">
        {t("title")}
      </h2>
      {wasPublished ? (
        <p className="text-body text-ink-muted">{t("lockedBody")}</p>
      ) : (
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
          <p className="text-body text-ink-muted">{t("body")}</p>
          <input type="hidden" name="id" value={tripId} />
          <label className="flex items-start gap-3 text-body text-ink">
            <input
              type="checkbox"
              name="confirm"
              value="yes"
              required
              className="mt-1 size-5 accent-danger"
            />
            {t("confirm")}
          </label>
          {state && !state.ok && <Notice tone="error">{message(state.code)}</Notice>}
          <div>
            <Button
              type="submit"
              variant="destructive"
              disabled={!ready}
              pending={pending}
              pendingLabel={tStaff("saving")}
            >
              {t("delete")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
