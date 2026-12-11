"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { useRouter } from "@/i18n/navigation";
import type { FormState } from "@/lib/actions/result";
import { SLUG_MAX, slugify } from "@/lib/admin/schemas";
import { createTrip } from "@/lib/trips/actions";
import { TITLE_MAX } from "@/lib/trips/schemas";
import { useActionError } from "../../use-action-error";

type Option = { id: string; name: string };

const FIELD_CODES: Record<string, "agencyId" | "destinationId" | "title" | "slug"> = {
  invalid_agency: "agencyId",
  agency_disabled: "agencyId",
  invalid_destination: "destinationId",
  invalid_title: "title",
  invalid_slug: "slug",
  slug_taken: "slug",
};

// AC-2: the slug is prefilled from the title until the admin edits it; the server trims, lowercases,
// and validates it again.
export function CreateTripForm({
  agencies,
  destinations,
  basePath = "/admin/trips",
}: {
  /** Empty for an agency login: its trips are always its own (owner 2026-12-11). */
  agencies: Option[];
  destinations: Option[];
  /** Where the new trip's editor lives: `<basePath>/<id>`. */
  basePath?: string;
}) {
  const t = useTranslations("admin.trips.create");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ id: string }>>(
    createTrip,
    null,
  );
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  useEffect(() => {
    if (state?.ok) router.push(`${basePath}/${state.data.id}`);
  }, [state, router, basePath]);

  const error = state && !state.ok ? state.code : null;
  const fieldWithError = error ? FIELD_CODES[error] : undefined;
  const errorFor = (name: string) =>
    fieldWithError === name && error ? message(error) : undefined;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-5 md:grid-cols-2">
      {error && !fieldWithError && (
        <Notice tone="error" className="md:col-span-2">
          {message(error)}
        </Notice>
      )}
      {agencies.length > 0 && (
        <SelectField
          label={t("agency")}
          hint={t("agencyHint")}
          name="agencyId"
          required
          defaultValue=""
          error={errorFor("agencyId")}
        >
          <option value="" disabled>
            {t("agencyPlaceholder")}
          </option>
          {agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.name}
            </option>
          ))}
        </SelectField>
      )}
      <SelectField
        label={t("destination")}
        name="destinationId"
        required
        defaultValue=""
        error={errorFor("destinationId")}
      >
        <option value="" disabled>
          {t("destinationPlaceholder")}
        </option>
        {destinations.map((destination) => (
          <option key={destination.id} value={destination.id}>
            {destination.name}
          </option>
        ))}
      </SelectField>
      <Field
        label={t("titleLabel")}
        hint={t("titleHint")}
        name="title"
        required
        maxLength={TITLE_MAX}
        autoComplete="off"
        lang="en"
        onChange={(event) => {
          if (!slugEdited) setSlug(slugify(event.target.value));
        }}
        error={errorFor("title")}
      />
      <Field
        label={t("slug")}
        hint={t("slugHint")}
        name="slug"
        required
        maxLength={SLUG_MAX}
        value={slug}
        onChange={(event) => {
          setSlugEdited(true);
          setSlug(event.target.value);
        }}
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        error={errorFor("slug")}
      />
      <div className="md:col-span-2">
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
