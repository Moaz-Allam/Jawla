"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import { track } from "@/lib/observability/analytics";
import { createClient } from "@/lib/supabase/client";
import { confirmTouristSession } from "@/lib/tourists/actions";
import { SIGN_IN_VERIFY_TYPE } from "@/lib/tourists/sign-in";

// Spec 0012 AC-6: the email's link opens a page with one button; only pressing it spends the token,
// so mail scanners that open links cannot use it up.

export function SignInLink({ token }: { token: string | null }) {
  const t = useTranslations("myBookings.link");
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(token === null);

  async function signIn() {
    if (!token) return;
    setPending(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.verifyOtp({
        token_hash: token,
        type: SIGN_IN_VERIFY_TYPE,
      });
      if (error) {
        setFailed(true);
        return;
      }
      const confirmed = await confirmTouristSession();
      if (!confirmed.ok) {
        await supabase.auth.signOut({ scope: "local" });
        setFailed(true);
        return;
      }
      track("tourist_signed_in", { method: "link" });
      router.replace("/bookings");
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  if (failed) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="error">{t("expired")}</Notice>
        <Link
          href="/bookings"
          className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("back")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-ink">{t("body")}</p>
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
