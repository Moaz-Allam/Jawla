"use client";

import { useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { type HeaderAccount, headerAccount } from "@/lib/auth/session-cookie";
import { AccountMenu, HeaderSignIn, type MenuLabels } from "./account-menu";

// Spec 0016 AC-1, drawn in the browser (see `account-control.tsx`). The server and the first browser
// render show "Sign in"; right after hydration the control matches the session cookie. A snapshot is
// a string, so React compares it by value; it is read again on every render (a sign in or sign out
// ends in a navigation that renders the header again) and when the tab comes back into view.

const SIGNED_OUT = JSON.stringify({ kind: "none" } satisfies HeaderAccount);

function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

export function HeaderAccountControl({
  locale,
  labels,
  pillClassName,
  menuButtonClassName,
}: {
  locale: AppLocale;
  labels: { signIn: string; staffArea: string; menu: MenuLabels };
  pillClassName: string;
  menuButtonClassName: string;
}) {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(headerAccount(document.cookie)),
    () => SIGNED_OUT,
  );
  const account = JSON.parse(snapshot) as HeaderAccount;

  if (account.kind === "tourist") {
    return (
      <AccountMenu
        email={account.email}
        locale={locale}
        buttonClassName={menuButtonClassName}
        labels={labels.menu}
      />
    );
  }
  if (account.kind === "staff") {
    return (
      <Link href="/staff" className={`ms-1 px-4 ${pillClassName}`}>
        {labels.staffArea}
      </Link>
    );
  }
  return <HeaderSignIn label={labels.signIn} className={`ms-1 ${pillClassName}`} />;
}
