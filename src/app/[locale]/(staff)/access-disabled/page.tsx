import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { guardStaffPage } from "@/lib/auth/session";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "accessDisabled" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// AC-4: one generic message and a sign out button. No reason, no contact details.
export default async function AccessDisabledPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardStaffPage("access-disabled", locale);
  const t = await getTranslations({ locale, namespace: "accessDisabled" });

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-12 md:py-20">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <p className="mt-3 text-body text-ink">{t("body")}</p>
          <div className="mt-6">
            <SignOutButton locale={locale} label={t("signOut")} variant="primary" />
          </div>
        </section>
      </div>
    </StaffFrame>
  );
}
