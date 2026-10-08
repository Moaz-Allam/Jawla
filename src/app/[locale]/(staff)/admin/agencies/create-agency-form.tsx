"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import type { FormState } from "@/lib/actions/result";
import { createAgency } from "@/lib/admin/actions";
import { SLUG_MAX, slugify } from "@/lib/admin/schemas";
import { useActionError } from "../use-action-error";

const FIELD_CODES: Record<string, "slug" | "name" | "nameAr"> = {
  invalid_slug: "slug",
  slug_taken: "slug",
  invalid_name: "name",
};

// AC-5: the slug is prefilled from the name until the admin edits it; the server trims, lowercases,
// and validates it again.
export function CreateAgencyForm() {
  const t = useTranslations("admin.agencies");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ id: string }>>(
    createAgency,
    null,
  );
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  useEffect(() => {
    if (state?.ok) router.push(`/admin/agencies/${state.data.id}`);
  }, [state, router]);

  const error = state && !state.ok ? state.code : null;
  const fieldWithError = error ? FIELD_CODES[error] : undefined;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
      {error && !fieldWithError && (
        <Notice tone="error" className="md:col-span-2">
          {message(error)}
        </Notice>
      )}
      <Field
        label={t("name")}
        name="name"
        required
        maxLength={120}
        autoComplete="off"
        onChange={(event) => {
          if (!slugEdited) setSlug(slugify(event.target.value));
        }}
        error={fieldWithError === "name" ? message(error!) : undefined}
      />
      <Field
        label={t("nameAr")}
        hint={t("nameArHint")}
        name="nameAr"
        maxLength={120}
        dir="rtl"
        lang="ar"
        autoComplete="off"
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
        error={fieldWithError === "slug" ? message(error!) : undefined}
      />
      <div className="flex items-end">
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("create")}
        </Button>
      </div>
    </form>
  );
}
