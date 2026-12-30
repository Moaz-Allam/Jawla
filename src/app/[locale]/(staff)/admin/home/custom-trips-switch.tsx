"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionResult } from "@/lib/actions/result";
import { setCustomTrips } from "@/lib/custom-trips/admin-actions";
import { CUSTOM_TRIPS_MODES, type CustomTripsMode } from "@/lib/custom-trips/schemas";
import { useActionError } from "../use-action-error";

/** Spec 0033 AC-25: Custom trips off, in test with one agency, or on. */
export function CustomTripsSwitch({
  mode,
  testAgencyId,
  agencies,
}: {
  mode: CustomTripsMode;
  testAgencyId: string | null;
  agencies: { id: string; name: string }[];
}) {
  const t = useTranslations("admin.homePage.customTrips");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<ActionResult | null>(
    setCustomTrips,
    null,
  );

  return (
    <form method="post" onSubmit={onSubmit} className="flex max-w-xl flex-col gap-4">
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-small font-semibold text-ink">{t("mode")}</legend>
        {CUSTOM_TRIPS_MODES.map((value) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 text-body">
            <input
              type="radio"
              name="mode"
              value={value}
              defaultChecked={value === mode}
              className="size-4 accent-primary"
            />
            {t(`modes.${value}`)}
          </label>
        ))}
      </fieldset>
      <SelectField name="testAgencyId" label={t("agency")} defaultValue={testAgencyId ?? ""}>
        <option value="">{t("noAgency")}</option>
        {agencies.map((agency) => (
          <option key={agency.id} value={agency.id}>
            {agency.name}
          </option>
        ))}
      </SelectField>
      {state && !state.ok && <Notice tone="error">{message(state.code)}</Notice>}
      {state?.ok && !pending && <Notice tone="success">{t("saved")}</Notice>}
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
