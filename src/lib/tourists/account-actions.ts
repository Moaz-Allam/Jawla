"use server";

import { redirect } from "next/navigation";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { dbErrorCode } from "@/lib/db/errors";
import { raiseAlert } from "@/lib/observability/alerts";
import { localePath } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { clearAuthCookies } from "./auth-cookies";
import { signInPath } from "./paths";
import { cardsAtProvider, forgetCardsAtProvider } from "./saved-cards";

// Settings actions (spec 0016 AC-5, AC-8, AC-9). Each runs with the tourist's OWN session, never the
// secret key, and refuses any other session by sending it to sign in. Errors are reported with a
// stage and a code only: never the email (rule 3).

export type AccountActionState =
  { ok: true } | { ok: false; code: "invalid" | "unavailable" | "payment_open" } | null;

/** The notices `/sign-in` shows after these actions. */
export type SignInNotice =
  "signed_out_everywhere" | "account_deleted" | "password_saved" | "password_removed";

function pageLocale(formData: FormData): AppLocale {
  return formData.get("locale") === "ar" ? "ar" : "en";
}

function report(stage: string, code: string | undefined) {
  raiseAlert("Tourist account action failed", { stage, error: code ?? "unknown" }, "error");
}

async function touristSessionOrSignIn(locale: AppLocale) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims.sub || !isTouristClaims(data.claims)) {
    redirect(signInPath(locale, localePath(locale, "/account")));
  }
  return supabase;
}

function signInWith(locale: AppLocale, notice: SignInNotice): never {
  redirect(`${signInPath(locale)}?notice=${notice}`);
}

/** AC-5: the account's email language, used for its sign in emails (AC-6). */
export async function saveEmailLanguage(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const supabase = await touristSessionOrSignIn(pageLocale(formData));
  const choice = formData.get("emailLocale");
  if (choice !== "en" && choice !== "ar") return { ok: false, code: "invalid" };
  try {
    const { error } = await supabase.auth.updateUser({ data: { locale: choice } });
    if (error) {
      report("email_language", error.code);
      return { ok: false, code: "unavailable" };
    }
    return { ok: true };
  } catch (error) {
    report("email_language", error instanceof Error ? error.message : undefined);
    return { ok: false, code: "unavailable" };
  }
}

/**
 * AC-8: every refresh token of the account stops working at once (Supabase sign out with scope
 * `global`); other devices keep their current access token until it expires (up to an hour).
 */
export async function signOutEverywhere(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const locale = pageLocale(formData);
  const supabase = await touristSessionOrSignIn(locale);
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) {
    report("sign_out_everywhere", error.code);
    return { ok: false, code: "unavailable" };
  }
  signInWith(locale, "signed_out_everywhere");
}

/**
 * AC-9: `api.delete_my_account()` audits and deletes the caller's own auth user in one transaction
 * (bookings stay), with Supabase Auth's log of it; `false` means that log stayed, which is reported.
 * A tourist the database no longer counts (banned, say) is refused and sent to sign in, which offers
 * sign out. This browser's auth cookies are then cleared: Supabase answers the local sign out for a
 * deleted user with an error that supabase-js ignores, still removing the session; on any other
 * failure the cookies are removed here, so the header never shows a deleted account.
 */
export async function deleteMyAccount(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const locale = pageLocale(formData);
  const supabase = await touristSessionOrSignIn(locale);
  // Spec 0029: read first, since our references go with the account.
  const cards = await cardsAtProvider();
  const { data, error } = await supabase.schema("api").rpc("delete_my_account");
  if (error) {
    if (error.code === "42501") redirect(signInPath(locale));
    // Spec 0033: a custom trip offer is being paid right now; the request would go with the account.
    if (dbErrorCode(error) === "payment_open") return { ok: false, code: "payment_open" };
    report("delete_account", error.code);
    return { ok: false, code: "unavailable" };
  }
  if (data === false) {
    raiseAlert("A deleted tourist account's Supabase Auth log entries stayed", {}, "warning");
  }
  await forgetCardsAtProvider(cards);
  const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
  if (signOutError) await clearAuthCookies();
  signInWith(locale, "account_deleted");
}
