"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import { track } from "@/lib/observability/analytics";
import { signInWithBookingLink } from "@/lib/tourists/booking-link-actions";

// Spec 0020 AC-2 to AC-5: the confirmation email's "Sign in and save my details" page. One button,
// so only a person pressing it uses the link (mail scanners only open the page); signed in, the
// tourist lands on the homepage. Every failure points to the usual sign in, which still works.

type State =
  | { kind: "ready" }
  | { kind: "expired" }
  | { kind: "limited"; minutes: number }
  | { kind: "unavailable" };

const SIGN_IN_LINK =
  "inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function BookingSignIn({ reference, token }: { reference: string; token: string | null }) {
  const t = useTranslations("myBookings.bookingLink");
  const errors = useTranslations("myBookings.errors");
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<State>(token ? { kind: "ready" } : { kind: "expired" });

  async function signIn() {
    if (!token) return;
    setPending(true);
    let result: Awaited<ReturnType<typeof signInWithBookingLink>>;
    try {
      result = await signInWithBookingLink({ reference, token });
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

  const button = (
    <Button
      type="button"
      pending={pending}
      disabled={!hydrated}
      onClick={() => void signIn()}
      className="w-full sm:w-fit"
    >
      {t("button")}
    </Button>
  );
  const signInLink = (
    <Link href="/sign-in" className={SIGN_IN_LINK}>
      {t("signIn")}
    </Link>
  );

  if (state.kind === "ready") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-body text-ink">{t("body")}</p>
        {button}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="error">
        {state.kind === "limited"
          ? errors("rate_limited", { count: state.minutes, minutes: state.minutes })
          : t(state.kind)}
      </Notice>
      {state.kind === "limited" && button}
      {signInLink}
    </div>
  );
}
