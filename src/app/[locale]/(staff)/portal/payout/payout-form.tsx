"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import { useFormAction } from "@/components/ui/use-form-action";
import { Link } from "@/i18n/navigation";
import { savePayoutDetails, type SavePayoutResult } from "@/lib/payouts/actions";
import {
  needsProvider,
  PAYOUT_METHODS,
  PAYOUT_NAME_MAX,
  PAYOUT_PROVIDER_MAX,
  type PayoutMethod,
} from "@/lib/payouts/schemas";

/** Which field each refusal belongs to; anything else shows above the form. */
const FIELD_OF: Record<string, string> = {
  invalid_payout_method: "method",
  invalid_payout_provider: "provider",
  invalid_payout_name: "accountName",
  invalid_payout_account: "account",
  payout_account_mismatch: "accountAgain",
  wrong_current_password: "currentPassword",
};

// Spec 0028: pick a way to be paid, the number twice (a mobile number has no check digit), the name
// on the account, and the login's password again.
export function PayoutForm({ savedAt }: { savedAt: string | null }) {
  const t = useTranslations("portal.payout");
  const tStaff = useTranslations("staff");
  const locale = useLocale();
  const { state, pending, onSubmit, ready } = useFormAction<SavePayoutResult | null>(
    savePayoutDetails,
    null,
  );
  const code = state && !state.ok ? state.code : null;
  const general =
    code && !FIELD_OF[code]
      ? t.has(`errors.${code}`)
        ? t(`errors.${code as "rate_limited"}`)
        : tStaff.has(`errors.${code}`)
          ? tStaff(`errors.${code as "unexpected"}`)
          : tStaff("errors.unexpected")
      : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-5">
      <input type="hidden" name="locale" value={locale} />
      {/* New fields after each save, so the typed number and password never stay on screen. */}
      <PayoutFields key={savedAt ?? "first"} code={code} />
      {/* Beside the button that was pressed: on a phone the top of the form is out of sight. */}
      {state?.ok && <Notice tone="success">{t(`saved.${state.data.outcome}`)}</Notice>}
      {general && <Notice tone="error">{general}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {savedAt ? t("saveChange") : t("save")}
        </Button>
        {savedAt && (
          <Link href="/portal" className={buttonClasses("secondary")}>
            {t("toDashboard")}
          </Link>
        )}
      </div>
    </form>
  );
}

function PayoutFields({ code }: { code: string | null }) {
  const t = useTranslations("portal.payout");
  const [method, setMethod] = useState<PayoutMethod>("instapay");
  const errorFor = (field: string) => {
    if (!code || FIELD_OF[code] !== field) return undefined;
    return code === "invalid_payout_account"
      ? t(`errors.account.${method}`)
      : t(`errors.${code as "invalid_payout_name"}`);
  };

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-small font-semibold text-ink">{t("method")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PAYOUT_METHODS.map((option) => (
            <label
              key={option}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-field border border-ink-muted bg-surface px-3 py-2 text-body text-ink has-checked:border-primary has-checked:bg-primary/5 has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-primary"
            >
              <input
                type="radio"
                name="method"
                value={option}
                checked={method === option}
                onChange={() => setMethod(option)}
                className="size-5 accent-primary"
              />
              {t(`methods.${option}`)}
            </label>
          ))}
        </div>
        {errorFor("method") && (
          <p className="text-small font-semibold text-danger">{errorFor("method")}</p>
        )}
      </fieldset>

      {needsProvider(method) && (
        <Field
          label={t(`fields.${method === "bank" ? "bankName" : "walletName"}`)}
          hint={method === "wallet" ? t("fields.walletHint") : undefined}
          name="provider"
          required
          maxLength={PAYOUT_PROVIDER_MAX}
          autoComplete="off"
          error={errorFor("provider")}
        />
      )}
      {/* A new method starts with empty numbers (`key`): an IBAN never lands in a wallet field. */}
      <Field
        key={`account-${method}`}
        label={t(`accountLabel.${method}`)}
        hint={t(`accountHint.${method}`)}
        name="account"
        required
        maxLength={60}
        dir="ltr"
        inputMode={method === "vodafone_cash" || method === "wallet" ? "tel" : "text"}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        data-ph-mask
        className="ph-no-capture"
        error={errorFor("account")}
      />
      <Field
        key={`again-${method}`}
        label={t(`accountAgain.${method}`)}
        name="accountAgain"
        required
        maxLength={60}
        dir="ltr"
        inputMode={method === "vodafone_cash" || method === "wallet" ? "tel" : "text"}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        data-ph-mask
        className="ph-no-capture"
        error={errorFor("accountAgain")}
      />
      <Field
        label={t("fields.accountName")}
        hint={t("fields.accountNameHint")}
        name="accountName"
        required
        maxLength={PAYOUT_NAME_MAX}
        dir="auto"
        autoComplete="off"
        data-ph-mask
        className="ph-no-capture"
        error={errorFor("accountName")}
      />
      <PasswordField
        label={t("fields.password")}
        hint={t("fields.passwordHint")}
        name="currentPassword"
        required
        autoComplete="current-password"
        error={errorFor("currentPassword")}
      />
    </>
  );
}
