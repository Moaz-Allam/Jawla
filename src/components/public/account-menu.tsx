"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useId, useState } from "react";
import { ReturnToInput } from "@/components/fx/return-to-input";
import {
  GearIcon,
  PeopleIcon,
  PersonIcon,
  PinIcon,
  SignOutIcon,
  TicketIcon,
} from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { track } from "@/lib/observability/analytics";
import { signOutTourist } from "@/lib/tourists/actions";
import { headerSignInNext } from "@/lib/tourists/paths";

// Spec 0016 AC-1, AC-2: the header's account control, client side because both pieces need the
// current address (sign in comes back to it; sign out returns to it).

const ITEM =
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start text-body text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Signed out: "Sign in", carrying the current page as `next` (never a sign in page or a token). */
export function HeaderSignIn({ label, className }: { label: string; className: string }) {
  return (
    <Suspense
      fallback={
        <Link href="/sign-in" aria-label={label} className={className}>
          <SignInContent label={label} />
        </Link>
      }
    >
      <SignInWithNext label={label} className={className} />
    </Suspense>
  );
}

function SignInWithNext({ label, className }: { label: string; className: string }) {
  const next = headerSignInNext(usePathname(), useSearchParams());
  return (
    <Link
      href={next === null ? "/sign-in" : { pathname: "/sign-in", query: { next } }}
      aria-label={label}
      className={className}
    >
      <SignInContent label={label} />
    </Link>
  );
}

function SignInContent({ label }: { label: string }) {
  return (
    <>
      <PersonIcon className="size-5 shrink-0 sm:hidden" />
      <span className="hidden sm:inline" aria-hidden>
        {label}
      </span>
    </>
  );
}

export type MenuLabels = {
  open: string;
  menu: string;
  myBookings: string;
  /** Spec 0033 AC-25: null while custom trips are not on for everyone. */
  customTrips: string | null;
  match: string;
  matchHint: string;
  soon: string;
  settings: string;
  signOut: string;
};

/**
 * Signed in as a tourist: the profile button and its menu (the native `popover`: Escape and a click
 * outside close it, and it works before hydration). The email is masked in session replay.
 */
export function AccountMenu({
  email,
  locale,
  labels,
  buttonClassName,
}: {
  email: string;
  locale: AppLocale;
  labels: MenuLabels;
  buttonClassName: string;
}) {
  const menuId = `account-menu-${useId().replace(/:/g, "")}`;
  const [open, setOpen] = useState(false);
  const hide = () => document.getElementById(menuId)?.hidePopover();

  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-expanded={open}
        aria-label={labels.open}
        className={buttonClassName}
      >
        <PersonIcon className="size-5" />
      </button>
      <div
        id={menuId}
        popover="auto"
        onToggle={(event) => setOpen(event.newState === "open")}
        className="fixed inset-auto end-4 top-17 m-0 w-72 max-w-[calc(100vw-2rem)] rounded-card border border-ink/10 bg-surface p-2 text-ink shadow-card"
      >
        {email && (
          <p
            data-ph-mask
            dir="ltr"
            className="truncate px-3 pt-2 pb-3 text-small text-ink-muted rtl:text-end"
          >
            {email}
          </p>
        )}
        <nav aria-label={labels.menu} className="border-t border-ink/10 py-1">
          <ul className="flex flex-col">
            <li>
              <Link href="/bookings" onClick={hide} className={ITEM}>
                <TicketIcon className="size-5 shrink-0 text-ink-muted" />
                {labels.myBookings}
              </Link>
            </li>
            {labels.customTrips && (
              <li>
                <Link href="/custom-trips" onClick={hide} className={ITEM}>
                  <PinIcon className="size-5 shrink-0 text-ink-muted" />
                  {labels.customTrips}
                </Link>
              </li>
            )}
            <li>
              <span
                aria-disabled="true"
                className={`${ITEM} cursor-not-allowed hover:bg-transparent`}
              >
                <PeopleIcon className="size-5 shrink-0 text-ink-muted/60" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-ink-muted">{labels.match}</span>
                  <span className="text-small text-ink-muted/80">{labels.matchHint}</span>
                </span>
                <span className="rounded-pill bg-butter px-2 py-0.5 text-small font-semibold text-ink">
                  {labels.soon}
                </span>
              </span>
            </li>
            <li>
              <Link href="/account" onClick={hide} className={ITEM}>
                <GearIcon className="size-5 shrink-0 text-ink-muted" />
                {labels.settings}
              </Link>
            </li>
          </ul>
        </nav>
        <form
          action={signOutTourist}
          onSubmit={() => track("tourist_signed_out", {}, { beacon: true })}
          className="border-t border-ink/10 pt-1"
        >
          <input type="hidden" name="locale" value={locale} />
          <Suspense fallback={<input type="hidden" name="returnTo" value="" />}>
            <ReturnToInput />
          </Suspense>
          <button type="submit" className={ITEM}>
            <SignOutIcon className="size-5 shrink-0 text-ink-muted" />
            {labels.signOut}
          </button>
        </form>
      </div>
    </>
  );
}
