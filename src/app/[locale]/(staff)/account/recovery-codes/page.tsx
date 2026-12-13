import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { RecoveryCodes } from "./recovery-codes";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "recoveryCodes" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0023 AC-8: right after two step setup, and from the security settings. The codes are created
// only on request and shown once; they are never in the page's HTML.
export default async function RecoveryCodesPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("account", locale);
  // AC-11: the admin area stays English only.
  if (staff.role === "admin" && locale !== "en") {
    redirect({ href: "/account/recovery-codes", locale: "en" });
  }
  if (!staff.hasVerifiedFactor) redirect({ href: "/account/two-step", locale });
  const t = await getTranslations({ locale, namespace: "recoveryCodes" });
  const home = staff.role === "admin" ? "/admin" : "/portal";

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <p className="mt-2 text-body text-ink-muted">{t("intro")}</p>
          <RecoveryCodes home={home} />
        </section>
      </div>
    </StaffFrame>
  );
}
