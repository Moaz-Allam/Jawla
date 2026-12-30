import "server-only";
import { notFound, redirect as redirectTo } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { localePath } from "@/lib/site";
import { signInPath } from "@/lib/tourists/paths";
import { getTouristSession } from "@/lib/tourists/queries";
import { customTripsMode } from "./queries";

/**
 * Who may open a Custom trips page (spec 0032 AC-1, AC-25): nobody while the switch is off (404), a
 * signed in tourist otherwise. Signed out goes to sign in and comes back; staff goes to `/staff`.
 */
export async function requireCustomTripsPage(locale: AppLocale, path: string): Promise<void> {
  if ((await customTripsMode()) === "off") notFound();
  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  if (session.status !== "tourist" || !session.email) {
    redirectTo(signInPath(locale, localePath(locale, path)));
  }
}
