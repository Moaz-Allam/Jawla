import { useLocale, useTranslations } from "next-intl";
import { Logo } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

export default function NotFound() {
  const t = useTranslations("errors");
  const locale = useLocale() as AppLocale;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-4 py-12">
      <Link
        href="/"
        className="mb-4 self-start rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Logo label={brand.name[locale]} className="h-8" />
      </Link>
      <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("notFoundTitle")}</h1>
      <p className="text-body text-ink-muted">{t("notFoundBody")}</p>
      <div>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-body font-semibold text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("backHome")}
        </Link>
      </div>
    </main>
  );
}
