"use server";

import { redirect } from "next/navigation";
import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { localePath } from "@/lib/site";
import { saveCurrencyOnAccount } from "@/lib/tourists/account";
import { parseChosenCurrency } from "./convert";
import { setCurrencyCookie } from "./cookie";
import { safeReturnPath } from "./return-path";

/**
 * Spec 0005 AC-20: the header picker (the currency window since spec 0016). Stores the choice in a
 * cookie (any unknown code counts as EGP), keeps it on a signed in tourist's account too (spec 0016
 * AC-7), and goes back to the page it came from, without the price filter (AC-24). The cookie holds
 * only a three letter code.
 */
export async function setDisplayCurrency(formData: FormData): Promise<void> {
  const currency = parseChosenCurrency(formData.get("currency"));
  const rawLocale = formData.get("locale");
  const locale =
    typeof rawLocale === "string" && hasLocale(routing.locales, rawLocale)
      ? rawLocale
      : routing.defaultLocale;
  await setCurrencyCookie(currency);
  await saveCurrencyOnAccount(currency);
  redirect(safeReturnPath(formData.get("returnTo"), localePath(locale, "/")));
}
