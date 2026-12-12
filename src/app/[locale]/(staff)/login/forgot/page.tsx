import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { guardStaffPage } from "@/lib/auth/session";
import { STAFF_PASSWORD_RESET_ACTION, turnstileSiteKey } from "@/lib/bookings/turnstile";
import { ForgotForm } from "./forgot-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "staffReset.forgot" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0023 AC-4: a signed in staff member goes home, like the sign in page.
export default async function ForgotPasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardStaffPage("login", locale);
  const t = await getTranslations({ locale, namespace: "staffReset.forgot" });

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <p className="mt-2 text-body text-ink-muted">{t("intro")}</p>
          <ForgotForm siteKey={turnstileSiteKey()} turnstileAction={STAFF_PASSWORD_RESET_ACTION} />
        </section>
      </div>
    </StaffFrame>
  );
}
