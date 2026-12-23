import "server-only";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { type ChosenCurrency, isDisplayCurrency } from "@/lib/fx/convert";
import { raiseAlert } from "@/lib/observability/alerts";
import { createClient } from "@/lib/supabase/server";
import { hasPasswordMark, hasRecentCodeSignIn } from "./password";

// Spec 0016: what a tourist account remembers in its own `user_metadata`, written through the
// tourist's own session (never the secret key): the email language (AC-5, AC-6) and the display
// currency (AC-7). The user can edit `user_metadata` directly, so every read is validated, and
// nothing ever reads it for access (spec 0012 keeps the tourist mark in `app_metadata`).

function field(meta: unknown, key: "currency" | "locale"): unknown {
  return typeof meta === "object" && meta !== null
    ? (meta as Record<string, unknown>)[key]
    : undefined;
}

/** AC-7: the saved display currency, or null when none (or an unknown code) is saved. */
export function savedCurrencyOf(meta: unknown): ChosenCurrency | null {
  const value = field(meta, "currency");
  return value === "EGP" || isDisplayCurrency(value) ? value : null;
}

/** AC-5, AC-6: the account's email language, or null when none (or an unknown one) is saved. */
export function accountLocaleOf(meta: unknown): AppLocale | null {
  const value = field(meta, "locale");
  return value === "ar" || value === "en" ? value : null;
}

/**
 * AC-5: the signed in account's saved email language, read from Supabase Auth itself (the access
 * token's copy of `user_metadata` can be up to an hour old after a save). Null when none is saved.
 */
export async function loadAccountLocale(): Promise<AppLocale | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return accountLocaleOf(data.user.user_metadata);
}

/**
 * Spec 0029 AC-B3: what Settings shows about the password: whether the account has one (from
 * Supabase Auth itself, since the token's copy can be an hour old) and whether a code was typed
 * recently enough to change it.
 */
export async function loadPasswordState(): Promise<{ hasPassword: boolean; confirmed: boolean }> {
  const supabase = await createClient();
  const [{ data: claims }, { data, error }] = await Promise.all([
    supabase.auth.getClaims(),
    supabase.auth.getUser(),
  ]);
  if (error || !data.user) return { hasPassword: false, confirmed: false };
  return {
    hasPassword: hasPasswordMark(data.user.app_metadata),
    confirmed: hasRecentCodeSignIn(claims?.claims, platform.touristPassword.codeMinutes),
  };
}

/**
 * AC-7: a tourist's currency choice is also kept on their account, so it follows them to another
 * browser. Best effort: a failure is reported and never blocks the cookie. Always written (the
 * token's copy of `user_metadata` can be older than the account's).
 */
export async function saveCurrencyOnAccount(currency: ChosenCurrency): Promise<void> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims.sub || !isTouristClaims(data.claims)) return;
    const { error } = await supabase.auth.updateUser({ data: { currency } });
    if (error) {
      raiseAlert(
        "Saving the account currency failed",
        { error: error.code ?? "unknown" },
        "warning",
      );
    }
  } catch (error) {
    raiseAlert(
      "Saving the account currency failed",
      { error: error instanceof Error ? error.message : "unknown" },
      "warning",
    );
  }
}
