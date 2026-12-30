"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import type { AppLocale } from "@/i18n/routing";
import { reserveErrorMessage } from "@/lib/bookings/messages";
import { bookCustomOffer, type BookOfferState } from "@/lib/custom-trips/checkout-actions";
import { anonymousId } from "@/lib/observability/analytics";

const OWN_ERRORS = [
  "offer_changed",
  "offer_gone",
  "request_closed",
  "departure_closed",
  "feature_off",
  "not_allowed",
] as const;

/**
 * Book this offer (spec 0033 AC-14): the total and the button stay in reach while the traveler reads. The
 * version is the one on this page: when the agency changed the offer meanwhile, nothing is booked, and the
 * page shows the new version beside the message.
 */
export function BookOffer({
  offerId,
  version,
  locale,
  price,
}: {
  offerId: string;
  version: number;
  locale: AppLocale;
  price: ReactNode;
}) {
  const t = useTranslations("customTrips");
  const tCheckout = useTranslations("checkout");
  const { state, pending, onSubmit, ready } = useFormAction<BookOfferState>(
    async (previous, formData) => {
      const visitor = anonymousId();
      if (visitor) formData.set("analyticsId", visitor);
      return bookCustomOffer(previous, formData);
    },
    null,
  );
  const own = OWN_ERRORS.find((code) => code === state?.code);

  return (
    <form
      onSubmit={onSubmit}
      className="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-ink-muted/20 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-8"
    >
      <input type="hidden" name="offerId" value={offerId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="locale" value={locale} />
      {state && (
        <Notice tone="error">
          {own ? t(`errors.${own}`) : reserveErrorMessage(tCheckout, state, locale)}
        </Notice>
      )}
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <span className="text-lead font-semibold text-ink">{price}</span>
          <span className="text-small text-ink-muted">{t("offers.bookHint")}</span>
        </div>
        <Button type="submit" disabled={!ready} pending={pending} className="shrink-0 px-6">
          {t("offers.book")}
        </Button>
      </div>
    </form>
  );
}
