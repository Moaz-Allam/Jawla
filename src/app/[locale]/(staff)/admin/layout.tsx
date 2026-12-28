import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/staff/sign-out-button";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import { menuCounts } from "@/lib/admin/analytics/queries";
import { requireStaffPage } from "@/lib/auth/session";
import { recordTwoStepEnrolled } from "@/lib/auth/two-step-audit";
import { createClient } from "@/lib/supabase/server";
import { AdminNav } from "./admin-nav";

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin" });
  return { title: `${t("metaTitle")} · ${brand.name.en}` };
}

// AC-14: the admin shell is English only. Admin dashboard plan: a top bar with the account links
// (password and security, sign out) and a grouped sidebar menu. Each admin page checks access again
// itself; this layout is the frame.
export default async function AdminLayout({ children, params }: Props) {
  const { locale } = await params;
  // proxy.ts already sends /ar/admin to /admin; this is the backstop.
  if (locale !== "en") redirect({ href: "/admin", locale: "en" });
  setRequestLocale("en");
  const staff = await requireStaffPage("admin", "en");
  const supabase = await createClient();
  // Spec 0011 AC-7: the setup audit entry, again on every admin page load (idempotent), so a tab
  // closed between the authenticator verify and the setup page's own call still gets recorded.
  await recordTwoStepEnrolled(supabase);
  const counts = await menuCounts(supabase);
  const t = await getTranslations({ locale: "en", namespace: "admin" });
  const tStaff = await getTranslations({ locale: "en", namespace: "staff" });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-primary text-surface">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 lg:px-6">
          <Link
            href="/admin"
            className="flex items-center gap-2 rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
          >
            <Logo label={brand.name.en} className="h-5" />
            <span className="text-small text-surface/80">{t("areaName")}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-small text-surface/90">{staff.displayName}</span>
            <Link
              href="/account/password"
              className="inline-flex min-h-11 items-center rounded-control px-2 text-small font-semibold text-surface underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
            >
              {t("nav.changePassword")}
            </Link>
            <SignOutButton locale="en" label={tStaff("signOut")} />
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row lg:gap-8 lg:px-6 lg:py-8">
        <aside className="lg:w-56 lg:shrink-0">
          <AdminNav
            counts={{
              bookings: counts.openRequests,
              settlements: counts.eligibleSettlements,
              photos: counts.waitingPhotos,
              tripLists: counts.optionRequests,
            }}
          />
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
