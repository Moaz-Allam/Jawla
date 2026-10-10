import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { CheckoutHold } from "@/components/checkout/checkout-hold";
import { CheckoutPolicy } from "@/components/checkout/checkout-policy";
import { OrderSummaryCard, OrderSummaryCollapsible } from "@/components/checkout/order-summary";
import { SupportLine } from "@/components/checkout/support-line";
import { PublicHeader } from "@/components/public/public-header";
import { platform } from "@/config/platform";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { countryOptions } from "@/lib/bookings/countries";
import { loadCheckoutBooking } from "@/lib/bookings/queries";
import { isCancelledStatus, isHoldActive } from "@/lib/bookings/status";
import { checkoutCookieName } from "@/lib/bookings/tokens";
import { formatEgp } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string; reference: string }> };

// The checkout page (spec 0004 AC-14 to AC-16). Opens only in the browser that made the hold: the
// booking is read with the secret key and shown only when the checkout cookie matches, else the
// normal 404 (a reference alone reveals nothing). Never indexed.

// The server's clock at read time travels with the booking: the countdown corrects for the browser's.
const loadForRequest = cache(async (reference: string) => {
  const token = (await cookies()).get(checkoutCookieName(reference))?.value;
  const booking = await loadCheckoutBooking(reference, token);
  return booking ? { booking, now: Date.now() } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "checkout" });
  return {
    title: t("metaTitle", { reference }),
    robots: { index: false, follow: false },
  };
}

export default async function CheckoutPage({ params }: Props) {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const loaded = await loadForRequest(reference);
  if (!loaded) notFound();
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
  }));

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-4 pb-40 lg:px-6 lg:pb-16">
        <CheckoutHold
          locale={locale}
          reference={booking.reference}
          tripId={booking.tripId}
          tripSlug={booking.trip.slug}
          departureId={booking.departureId}
          adults={booking.adults}
          childCount={booking.children}
          holdExpiresAt={booking.holdExpiresAt}
          serverNow={now}
          initiallyExpired={!isHoldActive(booking.status, booking.holdExpiresAt, new Date(now))}
          holdMinutes={platform.holdTtlMinutes}
          total={formatEgp(booking.totalPiasters, locale)}
          slots={slots}
          saved={{
            email: booking.lead.email ?? "",
            phone: booking.lead.phone ?? "",
            nationality: booking.lead.nationality ?? "",
          }}
          countries={countryOptions(locale)}
          summaryPhone={<OrderSummaryCollapsible booking={booking} locale={locale} />}
          summaryDesktop={<OrderSummaryCard booking={booking} locale={locale} />}
          policy={<CheckoutPolicy hours={booking.freeCancellationHours} locale={locale} />}
          support={<SupportLine reference={booking.reference} locale={locale} />}
        />
      </main>
    </>
  );
}
