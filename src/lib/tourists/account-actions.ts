"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { raiseAlert } from "@/lib/observability/alerts";
import { localePath } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { signInPath } from "./paths";

// Settings actions (spec 0016 AC-5, AC-8, AC-9). Each runs with the tourist's OWN session, never the
// secret key, and refuses any other session by sending it to sign in. Errors are reported with a
// stage and a code only: never the email (rule 3).

export type AccountActionState =
  { ok: true } | { ok: false; code: "invalid" | "unavailable" } | null;

/** The notices `/sign-in` shows after these actions. */
export type SignInNotice = "signed_out_everywhere" | "account_deleted";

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

// Supabase's auth cookies (`sb-<project>-auth-token`, its chunks, and the code verifier).
const AUTH_COOKIE = /^sb-.+-auth-token/;

/** Removes this browser's auth cookies when Supabase's own sign out could not. */
async function clearAuthCookies() {
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (AUTH_COOKIE.test(name)) store.delete(name);
  }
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
  const { data, error } = await supabase.schema("api").rpc("delete_my_account");
  if (error) {
    if (error.code === "42501") redirect(signInPath(locale));
    report("delete_account", error.code);
    return { ok: false, code: "unavailable" };
  }
  if (data === false) {
    raiseAlert("A deleted tourist account's Supabase Auth log entries stayed", {}, "warning");
  }
  const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
  if (signOutError) await clearAuthCookies();
  signInWith(locale, "account_deleted");
}
