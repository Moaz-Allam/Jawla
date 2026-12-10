import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { BookingSignIn } from "@/components/tourists/booking-sign-in";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { bookingLinkExpired, parseBookingLinkToken } from "@/lib/tourists/booking-link";
import { getTouristSession } from "@/lib/tourists/queries";

type Props = {
  params: Promise<{ locale: string; reference: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
};

// Spec 0020 AC-2: where the confirmation email's "Sign in and save my details" button lands. One
// button, so only a person pressing it uses the link (Referrer-Policy no-referrer; the `token`
// parameter is scrubbed from analytics and error URLs). Loading the page checks only the token's
// shape and expiry, never the secret or the booking, so it reveals nothing and counts nothing; a
// malformed or expired link shows the failure at once. A staff session goes to /staff. Never indexed.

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

export default async function BookingSignInPage({ params, searchParams }: Props) {
  await connection();
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale) || !REFERENCE_PATTERN.test(reference)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  const t = await getTranslations({ locale, namespace: "myBookings.bookingLink" });
  const raw = (await searchParams).token;
  const parsed = parseBookingLinkToken(raw);
  const token = parsed && !bookingLinkExpired(parsed) && typeof raw === "string" ? raw : null;

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        <section className="rounded-card bg-muted p-5 md:p-8">
          <BookingSignIn reference={reference} token={token} />
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
