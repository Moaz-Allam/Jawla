import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SecuritySettings } from "@/components/staff/security-settings";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { recordTwoStepEnrolled } from "@/lib/auth/two-step-audit";
import { createClient } from "@/lib/supabase/server";
import { PasswordForm } from "./password-form";

type Props = {
  params: Promise<{ locale: AppLocale }>;
  searchParams: Promise<{ twoStep?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

// AC-8: forced after a temporary password; available to every staff member at any time. Spec 0023:
// the sign in and security settings sit below it, once the password is set.
export default async function PasswordPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { twoStep } = await searchParams;
  setRequestLocale(locale);
  const staff = await requireStaffPage("account", locale);
  const t = await getTranslations({ locale, namespace: "account" });
  const tStaff = await getTranslations({ locale, namespace: "staff" });
  const twoStepOn = staff.hasVerifiedFactor && staff.aal === "aal2";
  const showSecurity = !staff.mustChangePassword && (!staff.hasVerifiedFactor || twoStepOn);
  let recoveryLeft: number | null = null;
  if (showSecurity && twoStepOn) {
    const supabase = await createClient();
    // Spec 0023 AC-7: the setup audit entry again (idempotent), so an agency whose tab closed
    // between the verify and the setup page's own call still gets it (admins: the admin layout).
    if (staff.role === "agency") await recordTwoStepEnrolled(supabase);
    const { data } = await supabase.schema("api").rpc("recovery_codes_left");
    recoveryLeft = typeof data === "number" ? data : null;
  }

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
        {showSecurity && (
          <SecuritySettings
            role={staff.role}
            twoStepOn={twoStepOn}
            recoveryLeft={recoveryLeft}
            recoveryUsed={twoStep === "off"}
          />
        )}
        <div className="mt-6 flex justify-end">
          <SignOutButton locale={locale} label={tStaff("signOut")} />
        </div>
      </div>
    </StaffFrame>
  );
}
