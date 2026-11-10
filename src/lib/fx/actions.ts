"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { isDeployment, localePath } from "@/lib/site";
import { parseChosenCurrency } from "./convert";
import { currencyCookieName } from "./display";
import { safeReturnPath } from "./return-path";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Spec 0005 AC-20: the header picker. Stores the choice in a cookie (any unknown code counts as
 * EGP) and goes back to the page it came from, without the price filter (AC-24). No account and no
 * personal data: the cookie holds only a three letter code.
 */
export async function setDisplayCurrency(formData: FormData): Promise<void> {
  const currency = parseChosenCurrency(formData.get("currency"));
  const rawLocale = formData.get("locale");
  const locale =
    typeof rawLocale === "string" && hasLocale(routing.locales, rawLocale)
      ? rawLocale
      : routing.defaultLocale;
  (await cookies()).set(currencyCookieName(), currency, {
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
    sameSite: "lax",
    httpOnly: true,
    secure: isDeployment(),
  });
  redirect(safeReturnPath(formData.get("returnTo"), localePath(locale, "/")));
}
