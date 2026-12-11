import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { BookingSignIn, type BookingSignInState } from "@/components/tourists/booking-sign-in";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { logger } from "@/lib/observability/logger";
import { bookingLinkCookie, checkBookingLink } from "@/lib/tourists/booking-link-check";
import { getTouristSession } from "@/lib/tourists/queries";

type Props = { params: Promise<{ locale: string; reference: string }> };

// Spec 0020 AC-2: where the confirmation email's "Sign in and save my details" button ends, after
// `/sign-in/open` moved the token into an httpOnly cookie (so this address carries none). The link is
// checked here (failed checks counted, rule 9), and the page names the email the button signs in
// with (security review 2026-12-10: a link someone sends you would sign you in to their account), or
// says that this device is signed in with another email. One button, so only a person pressing it
// uses the link. A malformed, expired, or used link shows the failure. A staff session goes to
// /staff. Never indexed, no referrer.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "myBookings.bookingLink" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function BookingSignInPage({ params }: Props) {
  await connection();
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale) || !REFERENCE_PATTERN.test(reference)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  const t = await getTranslations({ locale, namespace: "myBookings.bookingLink" });

  let initial: BookingSignInState = { kind: "expired" };
  let email: string | null = null;
  try {
    const check = await checkBookingLink(reference, await bookingLinkCookie(reference));
    if (!check.ok) {
      if (check.code === "rate_limited") initial = { kind: "limited", minutes: check.minutes ?? 1 };
    } else if (session.status === "tourist" && session.email !== check.leadEmail) {
      initial = { kind: "other_account" };
    } else {
      initial = { kind: "ready" };
      email = check.leadEmail;
    }
  } catch (error) {
    logger.warn("tourist.booking_link_page_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    initial = { kind: "unavailable" };
  }

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        <section className="rounded-card bg-muted p-5 md:p-8">
          <BookingSignIn reference={reference} email={email} initial={initial} />
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
