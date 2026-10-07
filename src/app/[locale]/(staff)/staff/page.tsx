import { setRequestLocale } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { guardStaffPage } from "@/lib/auth/session";

type Props = { params: Promise<{ locale: AppLocale }> };

// Where the login form lands (AC-1): always redirects, by role, to the right home in the right
// language, or to the password or access disabled page.
export default async function StaffRouterPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardStaffPage("staff", locale);
  // guardStaffPage always redirects for this page.
  return null;
}
