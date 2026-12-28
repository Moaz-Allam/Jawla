"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { CheckIcon, CrossCircleIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import { setTripStatus, type TripActionResult } from "@/lib/trips/actions";
import type { TripStatus } from "@/lib/trips/queries";
import { READINESS_ITEMS, type ReadinessItem } from "@/lib/trips/readiness";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { useActionError } from "../../use-action-error";
import { useEditorDirty } from "./editor-dirty";

type State = TripActionResult<{ status: "published" | "unpublished" }> | null;

// AC-6: the readiness checklist from the saved trip, and the allowed status moves. The database
// makes the final call; a refusal brings back the list of what is missing.
export function StatusPanel({
  tripId,
  status,
  missing,
  firstPublished,
  hiddenByAdmin = false,
  viewer = "admin",
  inForm = false,
  old = false,
}: {
  tripId: string;
  status: TripStatus;
  missing: ReadinessItem[];
  firstPublished: string | null;
  /** Owner 2026-12-11: an admin hid the trip; only an admin publishes it again. */
  hiddenByAdmin?: boolean;
  viewer?: "admin" | "agency";
  /** Spec 0031: the trip is published from its form, so this panel only takes it down. */
  inForm?: boolean;
  /** Its page is from before the form, so taking it down is one way for an agency. */
  old?: boolean;
}) {
  const t = useTranslations("admin.trips.readiness");
  const brandName = brand.name[useLocale() as AppLocale];
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const { dirty } = useEditorDirty();
  const { state, pending, onSubmit, ready } = useFormAction<State>(setTripStatus, null);

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  const refusedMissing = state && !state.ok && "missing" in state ? state.missing : null;
  const shownMissing = refusedMissing ?? missing;
  // Owner 2026-12-11: an admin also hides an unpublished trip, so the agency cannot publish it.
  const canHide = viewer === "admin" && status === "unpublished" && !hiddenByAdmin;
  const target = status === "published" ? "unpublished" : "published";
  const label =
    status === "published"
      ? viewer === "admin"
        ? t("hide")
        : t("unpublish")
      : status === "unpublished"
        ? t("republish")
        : t("publish");
  const lockedByAdmin = viewer === "agency" && hiddenByAdmin;
  const blocked = target === "published" && (shownMissing.length > 0 || dirty || lockedByAdmin);

  return (
    <section
      aria-labelledby="publishing"
      className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card"
    >
      <h2 id="publishing" className="text-h2 font-bold text-ink">
        {t("title")}
      </h2>
      {firstPublished && (
        <p className="text-small text-ink-muted">{t("firstPublished", { date: firstPublished })}</p>
      )}
      {status === "published" && !inForm && <p className="text-small text-ink">{t("liveNote")}</p>}
      {status === "published" && viewer === "admin" && (
        <p className="text-small text-ink-muted">{t("hideNote")}</p>
      )}
      {old && status === "published" && viewer === "agency" && (
        <Notice tone="info">{t("unpublishOld")}</Notice>
      )}
      {hiddenByAdmin && (
        <Notice tone="error">
          {viewer === "admin" ? t("hiddenAdmin") : t("hiddenAgency", { brand: brandName })}
        </Notice>
      )}

      {inForm ? (
        target === "published" && <p className="text-small text-ink">{t("inForm")}</p>
      ) : shownMissing.length === 0 ? (
        <p className="flex items-center gap-2 text-small font-semibold text-success">
          <CheckIcon className="size-5" />
          {t("ready")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-small font-semibold text-ink">{t("missingIntro")}</p>
          <ul className="flex flex-col gap-1.5">
            {READINESS_ITEMS.map((item) => {
              const isMissing = shownMissing.includes(item);
              return (
                <li
                  key={item}
                  className={`flex items-center gap-2 text-small ${isMissing ? "font-semibold text-danger" : "text-ink-muted"}`}
                >
                  {isMissing ? (
                    <CrossCircleIcon className="size-5" />
                  ) : (
                    <CheckIcon className="size-5 text-success" />
                  )}
                  {t(`items.${item}`)}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {state?.ok && (
        <Notice tone="success">
          {state.data.status === "published" ? t("published") : t("unpublished")}
        </Notice>
      )}
      {state && !state.ok && !refusedMissing && <Notice tone="error">{message(state.code)}</Notice>}
      {dirty && target === "published" && !inForm && <Notice tone="info">{t("saveFirst")}</Notice>}

      {!(inForm && target === "published") && (
        <form method="post" onSubmit={onSubmit}>
          <input type="hidden" name="id" value={tripId} />
          <input type="hidden" name="status" value={target} />
          <Button
            type="submit"
            variant={target === "published" ? "primary" : "secondary"}
            disabled={!ready || blocked}
            pending={pending}
            pendingLabel={tStaff("saving")}
            className="w-full"
          >
            {label}
          </Button>
        </form>
      )}
      {canHide && (
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={tripId} />
          <input type="hidden" name="status" value="unpublished" />
          <p className="text-small text-ink-muted">{t("hideNote")}</p>
          <Button
            type="submit"
            variant="secondary"
            disabled={!ready}
            pending={pending}
            pendingLabel={tStaff("saving")}
            className="w-full"
          >
            {t("hide")}
          </Button>
        </form>
      )}
    </section>
  );
}
