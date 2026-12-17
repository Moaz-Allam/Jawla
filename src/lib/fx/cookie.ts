import "server-only";
import { cookies } from "next/headers";
import { isDeployment } from "@/lib/site";
import type { ChosenCurrency } from "./convert";
import { currencyCookieName } from "./display";

// Spec 0005 AC-20: the display currency cookie, set in one place for the picker and, since spec 0016
// AC-7, for a tourist's saved currency right after sign in. It holds only a three letter code. The
// browser reads it to draw the estimates on cached pages (owner 2026-12-17), so it is not httpOnly: it
// is a display preference, never a credential.

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export async function setCurrencyCookie(currency: ChosenCurrency): Promise<void> {
  (await cookies()).set(currencyCookieName(), currency, {
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
    sameSite: "lax",
    httpOnly: false,
    secure: isDeployment(),
  });
}
