import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { PasswordForm } from "./password-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// AC-8: forced after a temporary password; available to every staff member at any time.
export default async function PasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("account", locale);
  const t = await getTranslations({ locale, namespace: "account" });
  const tStaff = await getTranslations({ locale, namespace: "staff" });

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <p className="mt-2 text-body text-ink-muted">
            {staff.mustChangePassword ? t("forcedIntro") : t("intro")}
          </p>
          <p className="mt-1 text-small text-ink-muted" dir="ltr">
            <span data-ph-mask className="ph-no-capture">
              {staff.email}
            </span>
          </p>
          <PasswordForm email={staff.email} />
        </section>
        <div className="mt-6 flex justify-end">
          <SignOutButton locale={locale} label={tStaff("signOut")} />
        </div>
      </div>
    </StaffFrame>
  );
}
