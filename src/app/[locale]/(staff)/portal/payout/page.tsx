import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PayoutSummary } from "@/components/payouts/payout-summary";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { createClient } from "@/lib/supabase/server";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { PayoutForm } from "./payout-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("payout.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0028 (owner 2026-12-22): how Leal pays the agency. The rest of the portal, except Bookings,
// opens once this is filled in.
export default async function PortalPayout({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("portal", locale);
  const t = await getTranslations({ locale, namespace: "portal.payout" });
  const details = staff.agency
    ? await payoutDetailsOf(await createClient(), staff.agency.id)
    : null;
  const brandName = brand.name[locale];

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        {!details && (
          <p className="text-small font-semibold text-ink-muted">{t("requiredLabel")}</p>
        )}
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">
          {details ? t("heading") : t("headingFirst", { brand: brandName })}
        </h1>
        <p className="text-body text-ink">
          {details ? t("intro", { brand: brandName }) : t("introFirst", { brand: brandName })}
        </p>
      </div>

      {details && (
        <section
          aria-labelledby="payout-current"
          className="flex flex-col gap-3 rounded-card bg-surface p-6 shadow-card"
        >
          <h2 id="payout-current" className="text-h2 font-bold text-ink">
            {t("currentTitle")}
          </h2>
          <PayoutSummary details={details} locale={locale} />
          <p className="text-small text-ink-muted">
            {t("savedOn", { date: formatDepartureDateTime(details.savedAt, locale) })}
          </p>
        </section>
      )}

      <section
        aria-labelledby="payout-form"
        className="flex flex-col gap-4 rounded-card bg-surface p-6 shadow-card"
      >
        <h2 id="payout-form" className="text-h2 font-bold text-ink">
          {details ? t("changeTitle") : t("formTitle")}
        </h2>
        <PayoutForm savedAt={details?.savedAt ?? null} />
      </section>
    </div>
  );
}
