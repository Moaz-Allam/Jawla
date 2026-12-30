import { getTranslations } from "next-intl/server";
import { CalendarIcon, ChevronDownIcon, ClockIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import type { CheckoutBooking } from "@/lib/bookings/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { costName } from "@/lib/trips/display";
import { promoDayLabel } from "@/lib/promo/cairo-dates";
import { bookingSubtotal } from "@/lib/promo/discount";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";
import { PromoCodeField } from "./promo-code-field";

// The checkout order summary (spec 0004 AC-14): trip, agency, date and time in Egypt time, travelers
// with their unit prices (one price for a group on some custom trips, spec 0033), the total in EGP, and the mandatory fees paid on site. Every number is the
// booking's snapshot from the hold (rule 2), never the trip's current values.

// `promoOpen`: the hold is live and has no open payment, so a code can still be applied (spec 0032).
type Props = { booking: CheckoutBooking; locale: AppLocale; promoOpen?: boolean };

async function SummaryBody({
  booking,
  locale,
  promoOpen = false,
  idSuffix,
}: Props & { idSuffix: string }) {
  const t = await getTranslations({ locale, namespace: "checkout.summary" });
  const tc = await getTranslations({ locale, namespace: "trip.extraCosts" });
  const line = (count: number, unit: number) =>
    t("line", { travelers: formatNumber(count, locale), price: formatEgp(unit, locale) });

  const { adultPricePiasters, childPricePiasters } = booking;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-body font-semibold text-ink" lang="en" dir="auto">
          {booking.trip.title}
        </p>
        <p className="text-small text-ink-muted">{t("by", { agency: booking.agencyName })}</p>
      </div>

      <dl className="flex flex-col gap-3 border-t border-ink-muted/20 pt-4 text-small">
        <div className="flex items-start justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-ink-muted">
            <CalendarIcon className="size-4" />
            {t("date")}
          </dt>
          <dd className="text-end text-ink">
            <time dateTime={booking.departsAt} className="font-semibold">
              {formatDepartureDateTime(booking.departsAt, locale)}
            </time>
            <span className="flex items-center justify-end gap-1 text-ink-muted">
              <ClockIcon className="size-3.5" />
              {t("egyptTime")}
            </span>
          </dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="text-ink-muted">{t("travelers")}</dt>
          <dd className="flex flex-col items-end gap-0.5 text-ink">
            <span>
              {t("adults", { count: booking.adults, number: formatNumber(booking.adults, locale) })}
              {adultPricePiasters !== null && (
                <>
                  {" · "}
                  <span>{line(booking.adults, adultPricePiasters)}</span>
                </>
              )}
            </span>
            {booking.children > 0 && (
              <span>
                {t("children", {
                  count: booking.children,
                  number: formatNumber(booking.children, locale),
                })}
                {childPricePiasters !== null && (
                  <>
                    {" · "}
                    <span>{line(booking.children, childPricePiasters)}</span>
                  </>
                )}
              </span>
            )}
            {booking.groupPricePiasters !== null && (
              <span className="text-ink-muted">{t("groupPrice")}</span>
            )}
          </dd>
        </div>
        {/* Spec 0034: the add-ons this booking bought, and how it joins. */}
        {booking.addOns.length > 0 && (
          <div className="flex items-start justify-between gap-4">
            <dt className="text-ink-muted">{t("addOns")}</dt>
            <dd className="flex flex-col items-end gap-0.5 text-end text-ink">
              {booking.addOns.map((addOn) => (
                <span key={addOn.key} dir="auto">
                  {t("addOnLine", {
                    label: locale === "ar" ? addOn.labelAr : addOn.label,
                    price: formatEgp(
                      booking.addOnsEgyptians * addOn.egpPiasters +
                        booking.addOnsOthers * addOn.foreignPiasters,
                      locale,
                    ),
                  })}
                </span>
              ))}
            </dd>
          </div>
        )}
        {booking.joinsBy && (
          <div className="flex items-start justify-between gap-4">
            <dt className="text-ink-muted">{t("joins")}</dt>
            <dd className="text-end text-ink" dir="auto">
              {booking.joinsBy === "hotel" && booking.hotelName
                ? t("pickup", { hotel: booking.hotelName })
                : t("meeting")}
            </dd>
          </div>
        )}
      </dl>

      {booking.promo && (
        <dl className="flex flex-col gap-2 border-t border-ink-muted/20 pt-4 text-small">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-muted">{t("subtotal")}</dt>
            <dd className="text-ink" dir="ltr">
              {formatEgp(bookingSubtotal(booking), locale)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-ink">
              {t("promo", {
                code: booking.promo.code,
                percent: formatNumber(booking.promo.percent, locale),
              })}
              {booking.promo.endsAt && (
                <span className="block text-ink-muted">
                  {t("promoEnds", {
                    date: promoDayLabel(booking.promo.endsAt, {
                      last: true,
                      localeTag: localeTag(locale),
                    }),
                  })}
                </span>
              )}
            </dt>
            <dd className="font-semibold text-success" dir="ltr">
              −{formatEgp(booking.promo.discountPiasters, locale)}
            </dd>
          </div>
        </dl>
      )}

      {promoOpen && booking.status === "CHECKOUT_HOLD" && (
        <PromoCodeField
          reference={booking.reference}
          applied={booking.promo ? { code: booking.promo.code } : null}
          idSuffix={idSuffix}
        />
      )}

      <div className="flex flex-col gap-1 border-t border-ink-muted/20 pt-4">
        <p className="flex items-baseline justify-between gap-4">
          <span className="text-body font-semibold text-ink">{t("total")}</span>
          <span className="font-display text-h3 font-semibold tracking-display text-ink" dir="ltr">
            {formatEgp(booking.totalPiasters, locale)}
          </span>
        </p>
        <p className="text-small text-ink-muted">{t("totalNote")}</p>
        {booking.status === "CHECKOUT_HOLD" && booking.trip.addOns.length > 0 && (
          <p className="text-small text-ink-muted">{t("addOnsNote")}</p>
        )}
      </div>

      {booking.mandatoryFees.length > 0 && (
        <div className="flex flex-col gap-2 rounded-card bg-muted p-4">
          <p className="text-small font-semibold text-ink">{t("feesTitle")}</p>
          <ul className="flex flex-col gap-1.5 text-small">
            {booking.mandatoryFees.map((fee) => (
              <li key={fee.label} className="flex items-baseline justify-between gap-4">
                <span className="text-ink" {...costName(fee, locale)} />
                <span className="shrink-0 text-ink">
                  {tc(fee.per === "person" ? "perPerson" : "perBooking", {
                    amount: formatEgp(fee.amountPiasters, locale),
                  })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-small text-ink-muted">{t("feesIntro")}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Phones: a collapsible summary showing the total when closed. Open by default (spec 0013 AC-18): the
 * tourist sees what they pay now and what is paid on the day before typing anything.
 */
export async function OrderSummaryCollapsible({ booking, locale, promoOpen }: Props) {
  const t = await getTranslations({ locale, namespace: "checkout.summary" });
  return (
    <details open className="group rounded-card bg-muted lg:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 text-body font-semibold text-ink">
          {t("show")}
          <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" />
        </span>
        <span className="text-body font-bold text-ink" dir="ltr">
          {formatEgp(booking.totalPiasters, locale)}
        </span>
      </summary>
      <div className="border-t border-ink-muted/20 p-4">
        <SummaryBody booking={booking} locale={locale} promoOpen={promoOpen} idSuffix="phone" />
      </div>
    </details>
  );
}

/** Desktop: the summary card beside the form. */
export async function OrderSummaryCard({ booking, locale, promoOpen }: Props) {
  const t = await getTranslations({ locale, namespace: "checkout.summary" });
  return (
    <section
      aria-labelledby="summary-title"
      className="flex flex-col gap-4 rounded-card border border-ink-muted/20 bg-muted p-5"
    >
      <h2 id="summary-title" className="text-body font-bold text-ink">
        {t("title")}
      </h2>
      <SummaryBody booking={booking} locale={locale} promoOpen={promoOpen} idSuffix="desktop" />
    </section>
  );
}
