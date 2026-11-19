import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LegalLinks } from "@/components/legal/legal-links";
import { LocaleSwitch } from "@/components/locale-switch";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { cairoToday } from "@/lib/departures/time";

/**
 * Footer for the discovery and legal pages (spec 0005): brand, one factual line, all trips, all
 * agencies (spec 0006 AC-6), the terms and privacy links, language.
 */
export async function PublicFooter({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "discovery.footer" });
  const year = cairoToday().slice(0, 4);
  const digits = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  const phone =
    digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")
      ? { digits, display: `+${digits}` }
      : null;

  return (
    <footer className="mt-auto border-t border-ink-muted/20 bg-surface">
      <div className="mx-auto flex max-w-page flex-col gap-6 px-4 py-8 lg:flex-row lg:items-end lg:justify-between lg:px-6">
        <div className="flex max-w-md flex-col gap-2">
          <Logo label={brand.name[locale]} className="h-6 self-start text-primary" />
          <p className="text-small text-ink-muted">{t("line")}</p>
          <p className="text-small text-ink-muted">
            {t("rights", { year, brand: brand.name[locale] })}
          </p>
          <p className="text-small text-ink-muted">{t("location")}</p>
          {phone ? (
            <p className="text-small text-ink-muted" dir="ltr">
              <a
                href={`tel:+${phone.digits}`}
                className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t("phone", { number: phone.display })}
              </a>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/trips"
            className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("allTrips")}
          </Link>
          {/* Spec 0006 AC-6: phones reach the agency list from here (no header link below 640px). */}
          <Link
            href="/agencies"
            className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("allAgencies")}
          </Link>
          <LegalLinks locale={locale} />
          <LocaleSwitch />
        </div>
      </div>
    </footer>
  );
}
