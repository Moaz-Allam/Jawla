"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import { RETURN_GIVE_UP_MS, RETURN_LOOKUP_AFTER_MS, RETURN_POLL_MS } from "@/lib/bookings/timing";

// Spec 0004 AC-27: back from XPay's page. Asks our server every 2 seconds; from 5 seconds on the
// server also asks XPay (throttled there). Confirmed or refunded: the booking page. Failed or the
// hold ended: back to checkout, which reads the payment state from the database. After 60 seconds
// it says we will email, and keeps asking, slower. The browser's return itself proves nothing.

type Status = { booking: string; payment: string | null; expired: boolean };

const SLOW_POLL_MS = 10_000;

export function PaymentReturn({
  reference,
  bookingPath,
  checkoutPath,
  support,
}: {
  reference: string;
  bookingPath: string;
  checkoutPath: string;
  support: ReactNode;
}) {
  const t = useTranslations("checkout.return");
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const started = Date.now();
    let stopped = false;
    let timer: number | undefined;

    async function poll() {
      const elapsed = Date.now() - started;
      if (elapsed >= RETURN_GIVE_UP_MS) setSlow(true);
      try {
        const lookup = elapsed >= RETURN_LOOKUP_AFTER_MS ? "?lookup=1" : "";
        const response = await fetch(`/api/checkout/${reference}/status${lookup}`, {
          cache: "no-store",
        });
        if (response.ok) {
          const status = (await response.json()) as Status;
          if (status.booking !== "CHECKOUT_HOLD" && status.booking !== "PAYMENT_PENDING") {
            stopped = true;
            window.location.replace(bookingPath);
            return;
          }
          if (status.expired || status.payment === "FAILED" || status.booking === "CHECKOUT_HOLD") {
            stopped = true;
            window.location.replace(checkoutPath);
            return;
          }
        }
      } catch {
        // Offline for a moment: ask again next tick.
      }
      if (!stopped) {
        timer = window.setTimeout(
          poll,
          elapsed >= RETURN_GIVE_UP_MS ? SLOW_POLL_MS : RETURN_POLL_MS,
        );
      }
    }

    timer = window.setTimeout(poll, RETURN_POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [reference, bookingPath, checkoutPath]);

  return (
    <section className="flex flex-col gap-4 rounded-card bg-muted p-5">
      <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
        {slow ? t("slowTitle") : t("title")}
      </h1>
      {!slow && (
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" />
        </div>
      )}
      <p role="status" className="text-body text-ink">
        {slow ? t("slow") : t("body")}
      </p>
      {support}
    </section>
  );
}
