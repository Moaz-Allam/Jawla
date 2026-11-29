import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { recordTwoStepEnrolled } from "@/lib/auth/two-step-audit";
import { createClient } from "@/lib/supabase/server";
import { AdminNav } from "./admin-nav";

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin" });
  return { title: `${t("metaTitle")} · ${brand.name.en}` };
}

// AC-14: the admin shell is English only and links to Agencies, Staff, Audit log, and change
// password. Each admin page checks access again itself; this layout is the frame.
export default async function AdminLayout({ children, params }: Props) {
  const { locale } = await params;
  // proxy.ts already sends /ar/admin to /admin; this is the backstop.
  if (locale !== "en") redirect({ href: "/admin", locale: "en" });
  setRequestLocale("en");
  const staff = await requireStaffPage("admin", "en");
  // Spec 0011 AC-7: the setup audit entry, again on every admin page load (idempotent), so a tab
  // closed between the authenticator verify and the setup page's own call still gets recorded.
  await recordTwoStepEnrolled(await createClient());
  const t = await getTranslations({ locale: "en", namespace: "admin" });
  const tStaff = await getTranslations({ locale: "en", namespace: "staff" });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-primary text-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2">
          <p className="flex items-center gap-2">
            <Logo label={brand.name.en} className="h-5" />
            <span className="text-small text-surface/80">{t("areaName")}</span>
          </p>
          <AdminNav />
          <div className="flex items-center gap-3">
            <span className="text-small text-surface/90">{staff.displayName}</span>
            <SignOutButton locale="en" label={tStaff("signOut")} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
