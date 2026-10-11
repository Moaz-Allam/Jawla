import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitch } from "@/components/locale-switch";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { ProfileForm } from "./profile-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// AC-14: the agency portal shell, English and Arabic (right to left). Positions 07+ fill the
// dashboard; for now it shows who is signed in, for which agency, and their own details.
export default async function PortalPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("portal", locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const tStaff = await getTranslations({ locale, namespace: "staff" });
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
            <span className="truncate text-body font-bold text-primary">{agencyName}</span>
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
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 md:py-12">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">
          {t("welcome", { name: staff.displayName })}
        </h1>

        <div className="mt-8 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <section
            aria-labelledby="portal-dashboard"
            className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 md:p-8"
          >
            <h2 id="portal-dashboard" className="text-h2 font-bold text-ink md:text-h2-lg">
              {t("emptyTitle")}
            </h2>
            <p className="mt-3 max-w-prose text-body text-ink-muted">
              {t("emptyBody", { brand: brandName })}
            </p>
          </section>

          <section
            aria-labelledby="portal-profile"
            className="rounded-card bg-surface p-6 shadow-card"
          >
            <h2 id="portal-profile" className="text-h2 font-bold text-ink">
              {t("profileTitle")}
            </h2>
            <p className="mt-1 mb-4 text-small text-ink-muted">
              {t("profileIntro", { brand: brandName })}
            </p>
            <p className="mb-4 text-small text-ink">
              <span className="block font-semibold">{t("email")}</span>
              <span dir="ltr" data-ph-mask className="ph-no-capture">
                {staff.email}
              </span>
            </p>
            <ProfileForm displayName={staff.displayName} phone={staff.phone} />
          </section>
        </div>
      </main>

      <footer className="border-t border-ink-muted/20">
        <p className="mx-auto max-w-5xl px-4 py-6 text-small text-ink-muted">
          {tStaff("footer", { brand: brandName })}
        </p>
      </footer>
    </div>
  );
}
