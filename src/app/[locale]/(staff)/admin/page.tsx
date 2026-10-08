import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";

type Props = { params: Promise<{ locale: AppLocale }> };

export default async function AdminHome({ params }: Props) {
  await params;
  await requireStaffPage("admin", "en");
  redirect({ href: "/admin/agencies", locale: "en" });
}
