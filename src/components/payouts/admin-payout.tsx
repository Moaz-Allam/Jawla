import { getTranslations } from "next-intl/server";
import { platform } from "@/config/platform";
import { formatCairo } from "@/lib/admin/audit-format";
import { changedRecently, type PayoutDetails } from "@/lib/payouts/view";
import { PayoutAccount, PayoutSummary } from "./payout-summary";

// Spec 0028: where to pay an agency, as admins see it at settlement. Admin is English only.

/** "Changed on ...", while a replaced number is new, so the admin checks before paying; or null. */
async function changedWarning(details: PayoutDetails): Promise<string | null> {
  if (!changedRecently(details, new Date(), platform.payoutChangeWarningDays)) return null;
  const t = await getTranslations({ locale: "en", namespace: "admin.payout" });
  return t("changed", { date: formatCairo(details.savedAt) });
}

/** The compact form, under the agency's name in the settlements list. */
export async function PayoutCell({ details }: { details: PayoutDetails | null | undefined }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.payout" });
  if (!details) return <span className="font-semibold text-danger">{t("missing")}</span>;
  const tMethod = await getTranslations({ locale: "en", namespace: "portal.payout" });
  const warning = await changedWarning(details);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-ink-muted">
        {details.provider ? (
          <span dir="auto">{details.provider}</span>
        ) : (
          tMethod(`methods.${details.method}`)
        )}
      </span>
      <PayoutAccount details={details} />
      <span dir="auto" data-ph-mask className="ph-no-capture">
        {details.accountName}
      </span>
      {warning && <span className="font-semibold text-danger">{warning}</span>}
    </div>
  );
}

/** The full form for a booking's settlement, the agency page, and an agency's settlement list. */
export async function PayoutBlock({ details }: { details: PayoutDetails | null | undefined }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.payout" });
  if (!details) return <p className="text-body text-ink-muted">{t("missingBody")}</p>;
  const warning = await changedWarning(details);
  return (
    <div className="flex flex-col gap-3">
      <PayoutSummary details={details} locale="en" />
      {warning ? (
        <p className="text-small font-semibold text-danger">{warning}</p>
      ) : (
        <p className="text-small text-ink-muted">
          {t("saved", { date: formatCairo(details.savedAt) })}
        </p>
      )}
    </div>
  );
}
