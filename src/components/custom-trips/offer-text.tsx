import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { PriceEstimate } from "@/components/fx/display-currency";
import type { AppLocale } from "@/i18n/routing";
import type { CustomOffer } from "@/lib/custom-trips/queries";
import { formatEgp, formatNumber } from "@/lib/trips/format";

// Spec 0033 AC-9: what an offer costs, read the same way on its card and in its full view. The total is the
// one the database computed for this group when the offer was sent, never added up here.

export async function OfferPrice({
  offer,
  locale,
  large = false,
  discount = null,
}: {
  offer: CustomOffer;
  locale: AppLocale;
  large?: boolean;
  /** Spec 0032: the traveler's own booking with a promo code, whose discount Leal pays. */
  discount?: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.offers" });
  const price = (piasters: number) => (
    <span dir="auto" className="whitespace-nowrap">
      {formatEgp(piasters, locale)}
    </span>
  );
  return (
    <div className="flex flex-col gap-1">
      <p className="text-small text-ink-muted">{t("total")}</p>
      <p className={`font-semibold text-ink ${large ? "text-h2 md:text-h2-lg" : "text-h3"}`}>
        {price(offer.totalPiasters)}
      </p>
      <PriceEstimate piasters={offer.totalPiasters} />
      {discount && <p className="text-small font-semibold text-ink">{discount}</p>}
      <p className="text-small text-ink-muted">
        {offer.groupPricePiasters !== null
          ? t("group")
          : offer.childPricePiasters === null
            ? t("perPerson", { price: formatEgp(offer.adultPricePiasters ?? 0, locale) })
            : t("perAdult", { price: formatEgp(offer.adultPricePiasters ?? 0, locale) })}
        {offer.childPricePiasters !== null && (
          <span className="block">
            {t("perChild", {
              price: formatEgp(offer.childPricePiasters, locale),
              age: formatNumber(offer.childMaxAge ?? 0, locale),
            })}
          </span>
        )}
      </p>
      {offer.onTheDayPiasters > 0 && (
        <p className="text-small font-semibold text-ink">
          {t("onTheDay", { amount: formatEgp(offer.onTheDayPiasters, locale) })}
        </p>
      )}
    </div>
  );
}

/** "Same day", "2 nights": the length the traveler asked for. */
export async function offerLength(nights: number, locale: AppLocale): Promise<string> {
  const t = await getTranslations({ locale, namespace: "customTrips.form" });
  return nights === 0
    ? t("sameDay")
    : t("nights", { count: nights, number: formatNumber(nights, locale) });
}
