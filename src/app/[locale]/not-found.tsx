import { useLocale, useTranslations } from "next-intl";
import { Logo } from "@/components/brand/logo";
import { PublicSurface } from "@/components/public/public-surface";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

// Customer facing (unknown addresses), so it takes the public surface of spec 0013.
export default function NotFound() {
  const t = useTranslations("errors");
  const locale = useLocale() as AppLocale;

  return (
    <PublicSurface>
      <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-5 px-4 py-12">
        <Link
          href="/"
          className="mb-4 self-start rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Logo label={brand.name[locale]} className="h-8" />
        </Link>
        <h1 className="font-display text-section font-semibold tracking-display text-balance text-ink md:text-section-md">
          {t("notFoundTitle")}
        </h1>
        <p className="text-lead text-ink-muted">{t("notFoundBody")}</p>
        <div>
          <Link href="/" className={buttonClasses("primary", "", { arrow: true })}>
            {t("backHome")}
            <ButtonArrow />
          </Link>
        </div>
      </main>
    </PublicSurface>
  );
}
