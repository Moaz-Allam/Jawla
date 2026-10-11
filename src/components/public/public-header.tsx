import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitch } from "@/components/locale-switch";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

/** Public page header (spec 0003, design README): the logo and the language switch. */
export async function PublicHeader({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "trip.header" });

  return (
    <header className="border-b border-ink-muted/20 bg-surface">
      <div className="mx-auto flex max-w-page items-center justify-between gap-4 px-4 py-1.5 lg:px-6">
        <Link
          href="/"
          aria-label={t("homeLabel", { brand: brand.name[locale] })}
          className="inline-flex min-h-11 items-center rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Logo className="h-7" />
        </Link>
        <LocaleSwitch />
      </div>
    </header>
  );
}
