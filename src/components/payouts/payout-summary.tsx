import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { accountGroups, type PayoutDetails } from "@/lib/payouts/view";

// Spec 0028: one set of payout details (method, wallet or bank, name, number), for the agency itself
// and for admins. The number is one click to select, always left to right, and masked from recordings.

export async function PayoutSummary({
  details,
  locale,
}: {
  details: PayoutDetails;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "portal.payout" });
  return (
    <dl className="flex flex-col gap-3 text-body">
      <Row label={t("methodLabel")}>{t(`methods.${details.method}`)}</Row>
      {details.provider && (
        <Row label={t(`fields.${details.method === "bank" ? "bankName" : "walletName"}`)}>
          <span dir="auto">{details.provider}</span>
        </Row>
      )}
      <Row label={t("fields.accountName")}>
        <span dir="auto" data-ph-mask className="ph-no-capture">
          {details.accountName}
        </span>
      </Row>
      <Row label={t(`accountLabel.${details.method}`)}>
        <PayoutAccount details={details} />
      </Row>
    </dl>
  );
}

/** The number, address, or IBAN alone; one click selects all of it, and a copy has no spaces. */
export function PayoutAccount({ details }: { details: PayoutDetails }) {
  const groups = accountGroups(details.method, details.account);
  return (
    <span
      dir="ltr"
      data-ph-mask
      className="ph-no-capture font-semibold break-words tabular-nums select-all"
    >
      {groups.map((group, index) => (
        <span key={index} className={`inline-block ${index < groups.length - 1 ? "me-1.5" : ""}`}>
          {group}
        </span>
      ))}
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-small font-semibold text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}
