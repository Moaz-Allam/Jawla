import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { STAFF_PASSWORD_SET_ACTION, turnstileSiteKey } from "@/lib/bookings/turnstile";
import { ResetForm } from "./reset-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "staffReset.reset" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0023 AC-6: the link's token is in the URL fragment, so it never reaches a server log or a
// Referer header; the form reads it in the browser and sends it only with the new password. Shown
// whether or not someone is signed in on this browser: the reset never signs anyone in.
export default async function ResetPasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "staffReset.reset" });

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <ResetForm siteKey={turnstileSiteKey()} turnstileAction={STAFF_PASSWORD_SET_ACTION} />
        </section>
      </div>
    </StaffFrame>
  );
}
