import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { LEGAL_PATHS } from "@/lib/legal/content";

const LINK =
  "inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";
// `light` sits on the ink footer of the customer pages (spec 0013).
const TONE = {
  default: "text-primary focus-visible:outline-primary",
  light: "text-surface focus-visible:outline-surface",
} as const;

/**
 * Terms, privacy, and cancellation policy links. `newTab` keeps a checkout or booking page open behind them, so the hold
 * countdown and the booking stay where the tourist left them.
 */
export async function LegalLinks({
  locale,
  newTab = false,
  tone = "default",
}: {
  locale: AppLocale;
  newTab?: boolean;
  tone?: keyof typeof TONE;
}) {
  const t = await getTranslations({ locale, namespace: "legal" });
  const target = newTab ? { target: "_blank", rel: "noopener" } : {};
  return (
    <nav aria-label={t("navLabel")} className="flex flex-wrap items-center gap-x-1">
      <Link href={LEGAL_PATHS.terms} className={`${LINK} ${TONE[tone]}`} {...target}>
        {t("termsLink")}
      </Link>
      <Link href={LEGAL_PATHS.privacy} className={`${LINK} ${TONE[tone]}`} {...target}>
        {t("privacyLink")}
      </Link>
      <Link href={LEGAL_PATHS.cancellation} className={`${LINK} ${TONE[tone]}`} {...target}>
        {t("cancellationLink")}
      </Link>
    </nav>
  );
}

/** A thin footer for pages without the discovery footer (the booking page). */
export async function LegalFooter({ locale }: { locale: AppLocale }) {
  return (
    <footer className="border-t border-ink-muted/20 bg-surface print:hidden">
      <div className="mx-auto max-w-page px-4 py-4 lg:px-6">
        <LegalLinks locale={locale} newTab />
      </div>
    </footer>
  );
}
