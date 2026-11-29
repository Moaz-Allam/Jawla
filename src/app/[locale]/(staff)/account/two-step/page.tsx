import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { TwoStepForm } from "./two-step-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "twoStep" });
  return { title: `${t("metaTitle")} · ${brand.name.en}` };
}

// Spec 0011 AC-3 to AC-5: an admin at aal1 sets up an authenticator (no verified one yet) or enters
// its code. English only, like the admin area. The staff layout keeps it out of search and session
// replay; it reads the session cookie, so Next serves it with Cache-Control: no-store.
export default async function TwoStepPage({ params }: Props) {
  const { locale } = await params;
  // proxy.ts already sends /ar/account/two-step here; this is the backstop.
  if (locale !== "en") redirect({ href: "/account/two-step", locale: "en" });
  setRequestLocale("en");
  const staff = await requireStaffPage("two-step", "en");
  const t = await getTranslations({ locale: "en", namespace: "twoStep" });
  const tStaff = await getTranslations({ locale: "en", namespace: "staff" });
  const mode = staff.hasVerifiedFactor ? "code" : "setup";

  return (
    <StaffFrame locale="en">
      <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
        <section className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">
            {mode === "setup" ? t("setupTitle") : t("codeTitle")}
          </h1>
          <p className="mt-2 text-body text-ink-muted">
            {mode === "setup" ? t("setupIntro") : t("codeIntro", { brand: brand.name.en })}
          </p>
          <p className="mt-1 text-small text-ink-muted" dir="ltr">
            <span data-ph-mask className="ph-no-capture">
              {staff.email}
            </span>
          </p>
          <TwoStepForm mode={mode} brandName={brand.name.en} />
        </section>
        <div className="mt-6 flex justify-end">
          <SignOutButton locale="en" label={tStaff("signOut")} />
        </div>
      </div>
    </StaffFrame>
  );
}
