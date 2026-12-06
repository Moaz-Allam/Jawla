"use client";

import { useFormAction } from "@/components/ui/use-form-action";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { FormState } from "@/lib/actions/result";
import { createStaffUser } from "@/lib/admin/actions";
import { useActionError } from "../use-action-error";
import { TemporaryPassword } from "./temporary-password";

type Created = { userId: string; email: string; temporaryPassword: string };

const FIELD_CODES: Record<string, string> = {
  invalid_email: "email",
  email_in_use: "email",
  tourist_account: "email",
  invalid_display_name: "displayName",
  invalid_phone: "phone",
  agency_required: "agencyId",
  agency_has_login: "agencyId",
  agency_disabled: "agencyId",
};

// AC-6, AC-7: one form for agency logins and admins. The temporary password is shown once.
export function CreateStaffForm({
  agencies,
  preselectedAgencyId,
}: {
  agencies: { id: string; name: string }[];
  preselectedAgencyId: string | null;
}) {
  const t = useTranslations("admin.staff");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<FormState<Created>>(
    createStaffUser,
    null,
  );
  const [role, setRole] = useState<"agency" | "admin">("agency");
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  if (state?.ok && dismissedFor !== state.data.userId) {
    return (
      <TemporaryPassword
        email={state.data.email}
        password={state.data.temporaryPassword}
        onDone={() => setDismissedFor(state.data.userId)}
      />
    );
  }

  const error = state && !state.ok ? state.code : null;
  const fieldError = (name: string) =>
    error && FIELD_CODES[error] === name ? message(error) : undefined;

  return (
    <form
      method="post"
      onSubmit={onSubmit}
      className="grid gap-4 md:grid-cols-2"
      key={dismissedFor ?? "new"}
    >
      {error && !FIELD_CODES[error] && (
        <Notice tone="error" className="md:col-span-2">
          {message(error)}
        </Notice>
      )}
      <SelectField
        label={t("role")}
        name="role"
        value={role}
        onChange={(event) => setRole(event.target.value === "admin" ? "admin" : "agency")}
      >
        <option value="agency">{t("roles.agency")}</option>
        <option value="admin">{t("roles.admin")}</option>
      </SelectField>
      {role === "agency" ? (
        agencies.length > 0 ? (
          <SelectField
            label={t("agency")}
            name="agencyId"
            defaultValue={
              agencies.some((a) => a.id === preselectedAgencyId) ? (preselectedAgencyId ?? "") : ""
            }
            required
            error={fieldError("agencyId")}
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
        ) : (
          <p className="self-end text-small text-ink-muted">{t("noAgencyAvailable")}</p>
        )
      ) : (
        <input type="hidden" name="agencyId" value="" />
      )}
      <Field
        label={t("email")}
        name="email"
        type="email"
        required
        dir="ltr"
        autoComplete="off"
        className="ph-no-capture"
        error={fieldError("email")}
      />
      <Field
        label={t("displayName")}
        name="displayName"
        required
        maxLength={80}
        autoComplete="off"
        error={fieldError("displayName")}
      />
      <Field
        label={t("phone")}
        name="phone"
        type="tel"
        dir="ltr"
        maxLength={20}
        autoComplete="off"
        className="ph-no-capture"
        error={fieldError("phone")}
      />
      <div className="flex items-end">
        <Button
          type="submit"
          pending={pending}
          pendingLabel={tStaff("saving")}
          disabled={!ready || (role === "agency" && agencies.length === 0)}
        >
          {t("create")}
        </Button>
      </div>
    </form>
  );
}
