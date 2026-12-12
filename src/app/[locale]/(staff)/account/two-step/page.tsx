import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { StaffFrame } from "@/components/staff/staff-frame";
import { buttonClasses } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { TwoStepForm } from "./two-step-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "twoStep" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0011 AC-3 to AC-5, spec 0023 AC-7 and AC-8: a staff member at aal1 enters the code from their
// authenticator (or a recovery code), or sets one up: required for admins, by choice for agencies.
// English for admins, like the admin area; agencies keep their language. The staff layout keeps it
// out of search and session replay; it reads the session cookie, so it is never cached.
export default async function TwoStepPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("two-step", locale);
  if (staff.role === "admin" && locale !== "en") {
    redirect({ href: "/account/two-step", locale: "en" });
  }
  const t = await getTranslations({ locale, namespace: "twoStep" });
  const tStaff = await getTranslations({ locale, namespace: "staff" });
  const mode = staff.hasVerifiedFactor ? "code" : "setup";
  const isAdmin = staff.role === "admin";

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">
            {mode === "setup" ? t("setupTitle") : t("codeTitle")}
          </h1>
          <p className="mt-2 text-body text-ink-muted">
            {mode === "code"
              ? t("codeIntro", { brand: brand.name[locale] })
              : isAdmin
                ? t("setupIntro")
                : t("agencySetupIntro")}
          </p>
          <p className="mt-1 text-small text-ink-muted" dir="ltr">
            <span data-ph-mask className="ph-no-capture">
              {staff.email}
            </span>
          </p>
          <TwoStepForm mode={mode} role={staff.role} brandName={brand.name[locale]} />
          {mode === "setup" && !isAdmin && (
            <div className="mt-4">
              <Link href="/account/password" className={buttonClasses("secondary")}>
                {t("notNow")}
              </Link>
            </div>
          )}
        </section>
        <div className="mt-6 flex justify-end">
          <SignOutButton locale={locale} label={tStaff("signOut")} />
        </div>
      </div>
    </StaffFrame>
  );
}
