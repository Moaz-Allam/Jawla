"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { FormState } from "@/lib/actions/result";
import { SLUG_MAX, slugify } from "@/lib/admin/schemas";
import {
  createDestination,
  renameDestination,
  setDestinationImageCredit,
} from "@/lib/content/actions";
import {
  DESTINATION_NAME_MAX,
  IMAGE_CREDIT_MAX,
  IMAGE_CREDIT_URL_MAX,
} from "@/lib/content/schemas";
import { useActionError } from "../use-action-error";

// Spec 0005 AC-13 (takes over spec 0003 AC-24): add a destination and rename one.

const NAME_CODES = new Set(["invalid_name", "name_taken"]);
const NAME_AR_CODES = new Set(["invalid_name_ar", "name_ar_taken"]);
const SLUG_CODES = new Set(["invalid_slug", "slug_taken"]);

export function CreateDestinationForm() {
  const t = useTranslations("admin.destinations");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<{ id: string }>>(
    createDestination,
    null,
  );
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2">
      {state?.ok && (
        <Notice tone="success" className="md:col-span-2">
          {t("added")}
        </Notice>
      )}
      {error && !NAME_CODES.has(error) && !NAME_AR_CODES.has(error) && !SLUG_CODES.has(error) && (
        <Notice tone="error" className="md:col-span-2">
          {message(error)}
        </Notice>
      )}
      <Field
        id="destination-new-name"
        label={t("name")}
        name="name"
        value={name}
        maxLength={DESTINATION_NAME_MAX}
        lang="en"
        required
        onChange={(event) => {
          setName(event.target.value);
          if (!slugEdited) setSlug(slugify(event.target.value));
        }}
        error={error && NAME_CODES.has(error) ? message(error) : undefined}
      />
      {/* Spec 0018 AC-11: the optional Arabic name, typed right to left. */}
      <Field
        id="destination-new-name-ar"
        label={t("nameAr")}
        hint={t("nameArHint")}
        name="nameAr"
        maxLength={DESTINATION_NAME_MAX}
        lang="ar"
        dir="rtl"
        error={error && NAME_AR_CODES.has(error) ? message(error) : undefined}
      />
      <Field
        id="destination-new-slug"
        label={t("slug")}
        hint={t("slugHint")}
        name="slug"
        value={slug}
        maxLength={SLUG_MAX}
        dir="ltr"
        spellCheck={false}
        autoComplete="off"
        required
        onChange={(event) => {
          setSlug(event.target.value);
          setSlugEdited(true);
        }}
        error={error && SLUG_CODES.has(error) ? message(error) : undefined}
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("add")}
        </Button>
      </div>
    </form>
  );
}

export function RenameDestinationForm({
  id,
  name,
  nameAr,
}: {
  id: string;
  name: string;
  nameAr: string | null;
}) {
  const t = useTranslations("admin.destinations");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(renameDestination, null);
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      {state?.ok && <Notice tone="success">{t("renamed")}</Notice>}
      {error && !NAME_CODES.has(error) && !NAME_AR_CODES.has(error) && (
        <Notice tone="error">{message(error)}</Notice>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field
            id={`destination-${id}-name`}
            label={t("rename")}
            name="name"
            defaultValue={name}
            maxLength={DESTINATION_NAME_MAX}
            lang="en"
            required
            error={error && NAME_CODES.has(error) ? message(error) : undefined}
          />
        </div>
        <div className="min-w-56 flex-1">
          <Field
            id={`destination-${id}-name-ar`}
            label={t("nameAr")}
            name="nameAr"
            defaultValue={nameAr ?? ""}
            maxLength={DESTINATION_NAME_MAX}
            lang="ar"
            dir="rtl"
            error={error && NAME_AR_CODES.has(error) ? message(error) : undefined}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("renameSave")}
        </Button>
      </div>
    </form>
  );
}

const CREDIT_CODES = new Set(["invalid_image_credit"]);
const CREDIT_URL_CODES = new Set(["invalid_image_credit_url"]);

/** Spec 0026: the credit shown over a destination's photo, and its optional source link. */
export function ImageCreditForm({
  id,
  credit,
  creditUrl,
}: {
  id: string;
  credit: string | null;
  creditUrl: string | null;
}) {
  const t = useTranslations("admin.destinations");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState>(
    setDestinationImageCredit,
    null,
  );
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      {state?.ok && <Notice tone="success">{t("creditSaved")}</Notice>}
      {error && !CREDIT_CODES.has(error) && !CREDIT_URL_CODES.has(error) && (
        <Notice tone="error">{message(error)}</Notice>
      )}
      <Field
        id={`destination-${id}-credit`}
        label={t("credit")}
        hint={t("creditHint")}
        name="credit"
        defaultValue={credit ?? ""}
        maxLength={IMAGE_CREDIT_MAX}
        dir="auto"
        error={error && CREDIT_CODES.has(error) ? message(error) : undefined}
      />
      <Field
        id={`destination-${id}-credit-url`}
        label={t("creditUrl")}
        hint={t("creditUrlHint")}
        name="creditUrl"
        type="url"
        defaultValue={creditUrl ?? ""}
        maxLength={IMAGE_CREDIT_URL_MAX}
        dir="ltr"
        spellCheck={false}
        autoComplete="off"
        error={error && CREDIT_URL_CODES.has(error) ? message(error) : undefined}
      />
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!ready}
          pending={pending}
          pendingLabel={tStaff("saving")}
        >
          {t("creditSave")}
        </Button>
      </div>
    </form>
  );
}
