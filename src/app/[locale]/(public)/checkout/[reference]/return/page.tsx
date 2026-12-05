import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PaymentReturn } from "@/components/checkout/payment-return";
import { SupportLine } from "@/components/checkout/support-line";
import { PublicHeader } from "@/components/public/public-header";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { loadCheckoutBooking } from "@/lib/bookings/queries";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { isHoldStatus, isOpenPayment } from "@/lib/bookings/status";
import { checkoutCookieName } from "@/lib/bookings/tokens";
import { localePath } from "@/lib/site";

type Props = { params: Promise<{ locale: string; reference: string }> };

// Spec 0004 AC-27: XPay's return URL. In the browser that booked (checkout cookie) it waits for the
// verified result and moves on; anywhere else (another browser, an in app browser) it shows a neutral
// "check your email" page with no booking data. The `session_id` XPay appends is ignored: the return
// proves nothing. Never indexed.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "checkout.return" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function PaymentReturnPage({ params }: Props) {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "checkout.return" });
  const validReference = REFERENCE_PATTERN.test(reference);

  const token = validReference
    ? (await cookies()).get(checkoutCookieName(reference))?.value
    : undefined;
  const booking = validReference ? await loadCheckoutBooking(reference, token) : null;

  let content;
  if (!booking) {
    content = (
      <section className="flex flex-col gap-4 rounded-card bg-muted p-5">
        <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
          {t("title")}
        </h1>
        <p role="status" className="text-body text-ink">
          {t("neutral")}
        </p>
        {validReference && <SupportLine reference={reference} locale={locale} />}
      </section>
    );
  } else {
    if (!isHoldStatus(booking.status)) {
      redirect({ href: `/bookings/${booking.reference}`, locale });
    }
    const latest = booking.payments.at(-1);
    if (!latest || !isOpenPayment(latest)) {
      redirect({ href: `/checkout/${booking.reference}`, locale });
    }
    content = (
      <PaymentReturn
        reference={booking.reference}
        bookingPath={localePath(locale, `/bookings/${booking.reference}`)}
        checkoutPath={localePath(locale, `/checkout/${booking.reference}`)}
        support={<SupportLine reference={booking.reference} locale={locale} />}
      />
    );
  }

  return (
    <>
      <PublicHeader locale={locale} variant="checkout" />
      <main className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-6 pb-16 lg:px-6">
        {content}
      </main>
    </>
  );
}
