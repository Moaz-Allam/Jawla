"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import { track } from "@/lib/observability/analytics";
import { signOutTourist } from "@/lib/tourists/actions";

// My bookings client pieces (spec 0012 AC-12, AC-15): one `my_bookings_viewed` per page load with a
// count bucket only, and Sign out (which reports `tourist_signed_out` before leaving).

export function MyBookingsViewed({ bucket }: { bucket: "0" | "1" | "2-5" | "6+" }) {
  useEffect(() => {
    track("my_bookings_viewed", { count: bucket });
  }, [bucket]);
  return null;
}

export function TouristSignOut({ locale, label }: { locale: AppLocale; label: string }) {
  // A server action form: it works before hydration too, so the button is never held back.
  return (
    <form
      action={signOutTourist}
      onSubmit={() => track("tourist_signed_out", {}, { beacon: true })}
    >
      <input type="hidden" name="locale" value={locale} />
      <Button type="submit" variant="secondary">
        {label}
      </Button>
    </form>
  );
}
