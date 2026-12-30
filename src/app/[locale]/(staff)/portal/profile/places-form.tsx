"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionResult } from "@/lib/actions/result";
import { saveMyPlaces } from "@/lib/custom-trips/agency-actions";
import type { AgencyPlace } from "@/lib/custom-trips/queries";

// "Places we work in" (spec 0033 AC-6): the places this agency gets custom trip requests for. A place
// with a live trip always counts, so it is ticked for good; one that was also added keeps being sent, so
// saving never drops it.

export function PlacesForm({ places }: { places: AgencyPlace[] }) {
  const t = useTranslations("portal.profile.places");
  const tStaff = useTranslations("staff");
  const { state, pending, onSubmit, ready } = useFormAction<ActionResult | null>(
    saveMyPlaces,
    null,
  );
  const code = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-2.5">
        <legend className="sr-only">{t("title")}</legend>
        {places.map((place) => (
          <label
            key={place.id}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control border border-ink-muted/40 px-3.5 py-2 text-body text-ink has-checked:border-primary has-checked:bg-primary/5 has-checked:font-semibold has-disabled:cursor-default"
          >
            <input
              type="checkbox"
              name="place"
              value={place.id}
              defaultChecked={place.fromTrips || place.added}
              disabled={place.fromTrips}
              className="size-4 accent-primary"
            />
            {place.fromTrips && place.added && (
              <input type="hidden" name="place" value={place.id} />
            )}
            <span lang={place.lang}>{place.name}</span>
            {place.fromTrips && (
              <span className="text-small font-normal text-ink-muted">({t("fromTrips")})</span>
            )}
          </label>
        ))}
      </fieldset>
      {code && (
        <Notice tone="error">
          {t.has(`errors.${code}`)
            ? t(`errors.${code}`)
            : tStaff.has(`errors.${code}`)
              ? tStaff(`errors.${code}`)
              : tStaff("errors.unexpected")}
        </Notice>
      )}
      {state?.ok && !pending && <Notice tone="success">{t("saved")}</Notice>}
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
