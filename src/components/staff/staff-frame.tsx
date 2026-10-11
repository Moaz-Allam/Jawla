import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitch } from "@/components/locale-switch";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

/** Page frame for the signed out and in between staff pages: login, access disabled, password. */
export async function StaffFrame({ locale, children }: { locale: AppLocale; children: ReactNode }) {
  const t = await getTranslations({ locale, namespace: "staff" });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-ink-muted/20 bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-2">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Logo label={brand.name[locale]} className="h-6" />
            </Link>
            <span className="text-small text-ink-muted">{t("areaName")}</span>
          </div>
          <LocaleSwitch />
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-ink-muted/20">
        <p className="mx-auto max-w-5xl px-4 py-6 text-small text-ink-muted">
          {t("footer", { brand: brand.name[locale] })}
        </p>
      </footer>
    </div>
  );
}
