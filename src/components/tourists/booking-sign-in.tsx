"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import { track } from "@/lib/observability/analytics";
import { signInWithBookingLink } from "@/lib/tourists/booking-link-actions";

// Spec 0020 AC-2 to AC-5: the confirmation email's "Sign in and save my details" page. It names the
// email the button signs in with (security review 2026-12-10), and has one button, so only a person
// pressing it uses the link (mail scanners only open the page); signed in, the tourist lands on the
// homepage. Every failure points to the usual sign in, which still works, and takes the focus.

export type BookingSignInState =
  | { kind: "ready" }
  | { kind: "expired" }
  | { kind: "limited"; minutes: number }
  | { kind: "other_account" }
  | { kind: "unavailable" };

const SIGN_IN_LINK =
  "inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function BookingSignIn({
  reference,
  email,
  initial,
}: {
  reference: string;
  /** The booking's lead email; shown only once the page checked the link. */
  email: string | null;
  initial: BookingSignInState;
}) {
  const t = useTranslations("myBookings.bookingLink");
  const errors = useTranslations("myBookings.errors");
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<BookingSignInState>(
    initial.kind === "ready" && !email ? { kind: "expired" } : initial,
  );
  const pressed = useRef(false);
  const notice = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // After a failed press the button is gone, so the focus moves to what replaced it.
    if (pressed.current && state.kind !== "ready") notice.current?.focus();
  }, [state]);

  async function signIn() {
    pressed.current = true;
    setPending(true);
    let result: Awaited<ReturnType<typeof signInWithBookingLink>>;
    try {
      result = await signInWithBookingLink({ reference });
    } catch {
      result = { ok: false, code: "unavailable" };
    }
    if (result.ok) {
      track("tourist_signed_in", { method: "booking_email" });
      router.replace("/");
      router.refresh();
      return;
    }
    setState(
      result.code === "rate_limited"
        ? { kind: "limited", minutes: result.minutes ?? 1 }
        : { kind: result.code },
    );
    setPending(false);
  }

  if (state.kind === "ready" && email) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-body text-ink">{t("body")}</p>
        <div className="flex flex-col gap-1">
          <p className="text-small text-ink-muted">{t("account")}</p>
          <p
            data-ph-mask
            dir="ltr"
            className="text-body font-semibold break-all text-ink rtl:text-end"
          >
            {email}
          </p>
        </div>
        <Button
          type="button"
          pending={pending}
          disabled={!hydrated}
          onClick={() => void signIn()}
          className="w-full sm:w-fit"
        >
          {t("button")}
        </Button>
      </div>
    );
  }

  const message =
    state.kind === "limited"
      ? errors("rate_limited", { count: state.minutes, minutes: state.minutes })
      : state.kind === "other_account"
        ? t("otherAccount")
        : state.kind === "unavailable"
          ? t("unavailable")
          : t("expired");

  return (
    <div ref={notice} tabIndex={-1} className="flex flex-col gap-4 focus:outline-none">
      <Notice tone="error">{message}</Notice>
      {state.kind !== "other_account" && (
        <Link href="/sign-in" className={SIGN_IN_LINK}>
          {t("signIn")}
        </Link>
      )}
    </div>
  );
}
