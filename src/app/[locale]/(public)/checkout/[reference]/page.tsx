import type { Metadata } from "next";
import { bookingSubtotal } from "@/lib/promo/discount";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { CheckoutHold, type PaymentState } from "@/components/checkout/checkout-hold";
import { CheckoutPolicy } from "@/components/checkout/checkout-policy";
import { CheckoutSteps } from "@/components/checkout/checkout-steps";
import { OrderSummaryCard, OrderSummaryCollapsible } from "@/components/checkout/order-summary";
import { SupportLine } from "@/components/checkout/support-line";
import { PublicHeader } from "@/components/public/public-header";
import { platform } from "@/config/platform";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { commonCountryOptions, countryOptions, isCountryCode } from "@/lib/bookings/countries";
import { settleOpenPayment } from "@/lib/bookings/payment-flow";
import { type CheckoutBooking, loadCheckoutBooking } from "@/lib/bookings/queries";
import { holdEndedWithoutPayment, isCancelledStatus, isOpenPayment } from "@/lib/bookings/status";
import { checkoutCookieName, paymentCancelToken, tokenMatches } from "@/lib/bookings/tokens";
import { savedCardsEnabled } from "@/lib/payments";
import { cardBrand } from "@/lib/tourists/card-label";
import { loadCheckoutAccount } from "@/lib/tourists/details";
import { loadSavedCards } from "@/lib/tourists/saved-cards";
import { formatEgp } from "@/lib/trips/format";
import { tripWords } from "@/lib/trips/standard/words";

type Props = {
  params: Promise<{ locale: string; reference: string }>;
  searchParams: Promise<{ payment?: string | string[]; ct?: string | string[] }>;
};

// The checkout page (spec 0004 AC-14 to AC-16, AC-21, AC-25). Opens only in the browser that made
// the hold: the booking is read with the secret key and shown only when the checkout cookie matches,
// else the normal 404 (a reference alone reveals nothing). Never indexed. Back from XPay's page
// (`?payment=cancelled`) the server settles the open payment (expire, look up, apply): the URL itself
// proves nothing. Payment state comes from the database only.

// Pay EGP X may settle a previous payment and create an XPay session (two calls with one retry each).
export const maxDuration = 30;

/**
 * What the page offers, from the payments in the database (AC-21, AC-25). A payment left `CREATED` by
 * a crash is not open: the form shows, and Pay fails it before starting a new one.
 */
function paymentState(booking: CheckoutBooking, now: number): PaymentState {
  const live = booking.payments.filter((p) => p.status !== "CREATED" || isOpenPayment(p, now));
  const latest = live.at(-1);
  if (latest && isOpenPayment(latest, now)) {
    return { kind: "open", checkoutUrl: latest.checkoutUrl };
  }
  // Only attempts that reached XPay count (an XPay outage never burns one).
  const reached = booking.payments.filter((payment) => payment.sessionId !== null).length;
  const attemptsLeft = Math.max(0, platform.maxPaymentAttempts - reached);
  if (attemptsLeft === 0) return { kind: "exhausted", max: platform.maxPaymentAttempts };
  if (latest?.status === "FAILED") return { kind: "failed", attemptsLeft };
  return { kind: "none" };
}

// The server's clock at read time travels with the booking: the countdown corrects for the browser's.
async function loadNow(reference: string) {
  const token = (await cookies()).get(checkoutCookieName(reference))?.value;
  const booking = await loadCheckoutBooking(reference, token);
  return booking ? { booking, now: Date.now() } : null;
}

const loadForRequest = cache(loadNow);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "checkout" });
  return {
    title: t("metaTitle", { reference }),
    robots: { index: false, follow: false },
  };
}

export default async function CheckoutPage({ params, searchParams }: Props) {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const loaded = await loadForRequest(reference);
  if (!loaded) notFound();

  const query = await searchParams;
  if (query.payment === "cancelled") {
    // AC-25: the tourist cancelled on XPay's page. Only the open payment's own cancel return (its
    // cancel token) settles it from a page load; a link from anywhere else just shows the page (G1
    // review 2026-10-11). A payment XPay already took is applied instead. Then a fresh request shows
    // the result: within one render Next serves a repeated read from its request memo, and the clean
    // URL never settles again on reload.
    const open = loaded.booking.payments.find(
      (p) => p.status === "CREATED" || p.status === "PENDING",
    );
    const given = typeof query.ct === "string" ? query.ct : undefined;
    if (open && tokenMatches(paymentCancelToken(open.id), given)) {
      await settleOpenPayment(loaded.booking.id, "cancelled");
    }
    redirect({ href: `/checkout/${reference}`, locale });
  }
  const { booking, now } = loaded;
  // Paid or ended bookings live on the booking page (slice 05).
  if (
    booking.status === "CONFIRMED" ||
    booking.status === "COMPLETED" ||
    isCancelledStatus(booking.status)
  ) {
    redirect({ href: `/bookings/${booking.reference}`, locale });
  }

  // Slots in the order the database stores them: lead (an adult), other adults, then children.
  const slots = [
    ...Array.from({ length: booking.adults }, () => "adult" as const),
    ...Array.from({ length: booking.children }, () => "child" as const),
  ].map((type, index) => ({
    type,
    savedName:
      booking.travelers.find((traveler) => traveler.position === index + 1)?.fullName ?? "",
    savedNationality:
      booking.travelers.find((traveler) => traveler.position === index + 1)?.nationality ?? "",
  }));

  const countries = countryOptions(locale);
  // Spec 0032: a code goes on a live hold only (the server checks again).
  const promoOpen = booking.status === "CHECKOUT_HOLD" && Date.parse(booking.holdExpiresAt) > now;

  // Spec 0019 AC-10: a signed in tourist books with the account email, and with the saved name and
  // nationality once there are any (read only here; the server applies the same whatever is sent).
  // Reading the account never blocks the checkout: on failure the form is a guest's.
  const account = await loadCheckoutAccount().catch(() => null);
  const savedDetails = account?.details ?? null;
  const lockNationality = savedDetails !== null && isCountryCode(savedDetails.nationality);
  if (savedDetails && slots[0]) slots[0].savedName = savedDetails.fullName;

  // Spec 0029: "Save this card" for a signed in tourist, when saved cards are on. Never blocks checkout.
  const savedCards = account && savedCardsEnabled() ? await loadSavedCards().catch(() => []) : null;
  const newestCard = savedCards?.[0];

  // Spec 0035: the cities a trip leaves from, in the trip form's words for them.
  const cityWords = booking.trip.cities.length > 0 ? await tripWords(locale) : null;
  const cities = (cityWords ? booking.trip.cities : []).map((code) => ({
    code,
    name: cityWords!(`lists.cities.${code}`),
  }));
  return (
    <>
      <PublicHeader locale={locale} variant="checkout" />
      <main className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-4 pb-40 lg:px-6 lg:pb-16">
        <CheckoutSteps current="details" />
        <CheckoutHold
          locale={locale}
          reference={booking.reference}
          tripId={booking.tripId}
          tripSlug={booking.trip.slug}
          custom={booking.trip.custom}
          departureId={booking.departureId}
          adults={booking.adults}
          childCount={booking.children}
          holdExpiresAt={booking.holdExpiresAt}
          serverNow={now}
          initiallyExpired={holdEndedWithoutPayment(
            booking.status,
            booking.holdExpiresAt,
            booking.payments.at(-1),
            now,
          )}
          holdMinutes={platform.holdTtlMinutes}
          total={formatEgp(booking.totalPiasters, locale)}
          slots={slots}
          saved={{
            // Spec 0033: a custom trip is booked with its account's email, set when the offer was chosen.
            email:
              (booking.trip.custom ? booking.lead.email : null) ??
              account?.email ??
              booking.lead.email ??
              "",
            phone: booking.lead.phone ?? savedDetails?.phone ?? "",
            nationality: lockNationality
              ? savedDetails!.nationality
              : (booking.lead.nationality ?? ""),
          }}
          locked={
            account
              ? { email: true, name: savedDetails !== null, nationality: lockNationality }
              : booking.trip.custom
                ? { email: true, name: false, nationality: false }
                : null
          }
          cards={
            savedCards && {
              saved: newestCard
                ? { brand: cardBrand(newestCard.brand), last4: newestCard.last4 }
                : null,
            }
          }
          countries={countries}
          commonCountries={commonCountryOptions(countries, platform.commonNationalities)}
          payment={paymentState(booking, now)}
          addOns={booking.trip.addOns}
          chosenAddOns={booking.addOns.map((addOn) => addOn.key)}
          join={booking.trip.join}
          joinsBy={booking.joinsBy}
          cities={cities}
          departureCity={booking.departureCity}
          hotelName={booking.hotelName ?? ""}
          seatsPiasters={bookingSubtotal(booking) - booking.addOnsPiasters}
          promo={
            booking.promo
              ? {
                  percent: booking.promo.percent,
                  maxDiscountPiasters: booking.promo.maxDiscountPiasters,
                }
              : null
          }
          summaryPhone={
            <OrderSummaryCollapsible booking={booking} locale={locale} promoOpen={promoOpen} />
          }
          summaryDesktop={
            <OrderSummaryCard booking={booking} locale={locale} promoOpen={promoOpen} />
          }
          policy={<CheckoutPolicy hours={booking.freeCancellationHours} locale={locale} />}
          support={<SupportLine reference={booking.reference} locale={locale} />}
        />
      </main>
    </>
  );
}
