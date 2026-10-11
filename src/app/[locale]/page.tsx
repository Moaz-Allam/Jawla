import { useLocale, useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Logo } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

type Props = { params: Promise<{ locale: AppLocale }> };

// Placeholder home (position 00). Proves tokens, fonts, brand config, and EN/AR + RTL end to end.
export default function HomePage({ params }: Props) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("home");
  const otherLocale: AppLocale = useLocale() === "ar" ? "en" : "ar";

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-4 py-12">
      <Logo label={brand.name[locale]} className="h-10 self-start text-primary" />
      <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("tagline")}</h1>
      <p className="text-body text-ink-muted">{t("comingSoon")}</p>
      <div>
        <Link
          href="/"
          locale={otherLocale}
          className="inline-flex min-h-11 items-center rounded-control border border-primary bg-surface px-5 text-body font-semibold text-primary transition-colors hover:bg-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("switchLanguage")}
        </Link>
      </div>
    </main>
  );
}
