import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitch } from "@/components/locale-switch";
import { PortalNav } from "@/components/portal/portal-nav";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { customTripsInMenu } from "@/lib/portal/session";

// Spec 0007 AC-1, AC-2: every portal page sits in this frame. Only an active agency login gets here
// (signed out → login, admin → /admin, temporary password → password page, disabled → access
// disabled). Each page checks again (the session read is cached per request), because a layout is not
// rendered again when moving between its pages.
export default async function PortalLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  // The locale layout already refuses other locales; this narrows the type.
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const staff = await requireStaffPage("portal", locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const tStaff = await getTranslations({ locale, namespace: "staff" });
  const customTrips = await customTripsInMenu(locale);
  const brandName = brand.name[locale];
  // Value sourcing: name_ar on Arabic pages when set, otherwise the name.
  const agencyName = (locale === "ar" ? staff.agency?.nameAr : null) ?? staff.agency?.name ?? "";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-ink-muted/20 bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
          <div className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2 text-small text-ink-muted">
              <Logo label={brandName} className="h-4 text-primary" />
              <span>{t("title")}</span>
            </span>
            <span dir="auto" className="truncate text-body font-bold text-primary">
              {agencyName}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <LocaleSwitch />
            <Link
              href="/account/password"
              className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {tStaff("changePassword")}
            </Link>
            <SignOutButton locale={locale} label={tStaff("signOut")} />
          </div>
        </div>
        <PortalNav customTrips={customTrips} />
      </header>

      <main className="mx-auto w-full max-w-5xl min-w-0 flex-1 px-4 py-8 md:py-10">{children}</main>

      <footer className="border-t border-ink-muted/20">
        <p className="mx-auto max-w-5xl px-4 py-6 text-small text-ink-muted">
          {tStaff("footer", { brand: brandName })}
        </p>
      </footer>
    </div>
  );
}
