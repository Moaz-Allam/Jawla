import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { BookingActions } from "@/components/bookings/booking-actions";
import { CancellationRequestForm } from "@/components/bookings/cancellation-request-form";
import { OwnReview, ReviewForm } from "@/components/reviews/review-form";
import { formatReviewDate } from "@/components/reviews/review-item";
import { CheckoutPolicy } from "@/components/checkout/checkout-policy";
import { PaymentReturn } from "@/components/checkout/payment-return";
import { OfferPanel } from "@/components/custom-trips/offer-panel";
import { OfferView } from "@/components/custom-trips/offer-view";
import { SupportLine, SupportLink } from "@/components/checkout/support-line";
import { LegalFooter } from "@/components/legal/legal-links";
import { PublicHeader } from "@/components/public/public-header";
import { Itinerary } from "@/components/trips/itinerary";
import { Plan, Sentences } from "@/components/trips/standard-parts";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { buttonClasses } from "@/components/ui/button";
import { CalendarIcon, ClockIcon, TicketIcon } from "@/components/ui/icons";
import { Link, redirect } from "@/i18n/navigation";
import { type AppLocale, routing } from "@/i18n/routing";
import {
  type BookingPageData,
  loadBookingPageForTourist,
  openBookingPage,
} from "@/lib/bookings/booking-page";
import {
  canRequestCancellation,
  freeCancellationDeadline,
  isFreeCancellationOpen,
} from "@/lib/bookings/cancellation";
import { rawClientAddress } from "@/lib/bookings/client-address";
import { bookingLinkUrl } from "@/lib/bookings/links";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { isHoldActive, isHoldStatus, isOpenPayment } from "@/lib/bookings/status";
import { checkoutCookieName, viewCookieName } from "@/lib/bookings/tokens";
import { loadBookedTrip } from "@/lib/custom-trips/booked";
import {
  formatDepartureDateTime,
  formatDepartureDay,
  formatDepartureTime,
} from "@/lib/departures/time";
import { localePath } from "@/lib/site";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import { emailStatus } from "@/lib/email";
import { logger } from "@/lib/observability/logger";
import { bookingReview, reviewsEnabled } from "@/lib/reviews/queries";
import { touristBookingAccess } from "@/lib/tourists/queries";
import { costName } from "@/lib/trips/display";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";
import { meetingFor } from "@/lib/trips/standard/page";
import { cityName } from "@/lib/trips/standard/words";

type Props = {
  params: Promise<{ locale: string; reference: string }>;
  searchParams: Promise<{ token?: string | string[]; trip?: string | string[] }>;
};

// The booking page (spec 0004 AC-28): `/bookings/<reference>?token=<link token>`, or the checkout
// cookie in the browser that booked. Confirmed: everything the tourist needs on the day, with Share
// and a print layout; no email, phone, or nationality anywhere, so the link is safe to share. Other
// states: confirming, refunded, expired, cancelled; an active hold goes back to checkout. A wrong or
// missing token renders the 404 page; 30 failed checks in 10 minutes block an address. Never indexed;
// `Referrer-Policy: no-referrer` (next.config.ts); PostHog and Sentry strip `token` from URLs.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "booking" });
  return {
    title: t("metaTitle", { reference }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

function money(amount: { amountPiasters: number; currency: string }, locale: AppLocale): string {
  if (amount.currency === "EGP") return formatEgp(amount.amountPiasters, locale);
  return new Intl.NumberFormat(localeTag(locale), {
    style: "currency",
    currency: amount.currency,
  }).format(amount.amountPiasters / 100);
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`flex flex-col gap-4 rounded-card bg-muted p-5 print:border-0 print:p-0 ${className}`}
    >
      {children}
    </section>
  );
}

export default async function BookingPage({ params, searchParams }: Props) {
  const { locale, reference } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  // A link token in the address (older links): move it into the view cookie before anything renders,
  // so no recorder ever sees it (G1 review 2026-10-11).
  const query = await searchParams;
  const tokenParam = query.token;
  if (typeof tokenParam === "string" && REFERENCE_PATTERN.test(reference)) {
    redirect({
      href: `/bookings/${reference}/open?token=${encodeURIComponent(tokenParam)}`,
      locale,
    });
  }
  const jar = await cookies();
  const cookieToken = REFERENCE_PATTERN.test(reference)
    ? jar.get(checkoutCookieName(reference))?.value
    : undefined;
  const viewToken = REFERENCE_PATTERN.test(reference)
    ? jar.get(viewCookieName(reference))?.value
    : undefined;
  // AC-28: an address over its failed check limit gets no check; a failed check is counted.
  // Spec 0012 AC-8: otherwise a signed in tourist may view a booking made with their confirmed
  // email (decided in Postgres under their own session); that check is never counted as a failure.
  const loaded =
    (await openBookingPage(
      reference,
      { linkToken: viewToken ?? null, cookieToken },
      rawClientAddress(await headers()),
    )) ??
    (REFERENCE_PATTERN.test(reference) && (await touristBookingAccess(reference))
      ? await loadBookingPageForTourist(reference)
      : null);
  if (!loaded) notFound();
  const { booking, via } = loaded;
  const t = await getTranslations({ locale, namespace: "booking" });

  let content: ReactNode;
  if (isHoldStatus(booking.status)) {
    // A payment left CREATED by a crash is not open (AC-21): the hold or its end decides instead.
    const paymentOpen = booking.latestPayment !== null && isOpenPayment(booking.latestPayment);
    if (paymentOpen && via === "cookie") {
      content = (
        <PaymentReturn
          reference={booking.reference}
          bookingPath={localePath(locale, `/bookings/${booking.reference}`)}
          checkoutPath={localePath(locale, `/checkout/${booking.reference}`)}
          support={<SupportLine reference={booking.reference} locale={locale} />}
        />
      );
    } else if (paymentOpen) {
      content = (
        <Card>
          <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
            {t("confirmingTitle")}
          </h1>
          <p role="status" className="text-body text-ink">
            {t("confirmingBody")}
          </p>
          <SupportLine reference={booking.reference} locale={locale} />
        </Card>
      );
    } else if (isHoldActive(booking.status, booking.holdExpiresAt)) {
      redirect({ href: `/checkout/${booking.reference}`, locale });
    } else {
      content = (
        <Card>
          <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
            {t("expiredTitle")}
          </h1>
          <p className="text-body text-ink">
            {booking.trip.custom ? t("expiredBodyCustom") : t("expiredBody")}
          </p>
          <div>
            <Link
              href={booking.trip.custom ? "/custom-trips" : `/trips/${booking.trip.slug}#dates`}
              className={buttonClasses("primary")}
            >
              {booking.trip.custom ? t("backToOffers") : t("backToTrip")}
            </Link>
          </div>
          <SupportLine reference={booking.reference} locale={locale} />
        </Card>
      );
    }
  } else if (booking.status === "CONFIRMED" || booking.status === "COMPLETED") {
    content = (
      <>
        <Confirmed booking={booking} locale={locale} />
        {booking.trip.custom && query.trip === "1" && (
          <BookedTrip booking={booking} locale={locale} />
        )}
      </>
    );
  } else if (booking.status === "ADMIN_CANCELLED" && booking.cancelledBy === "system") {
    const amount = booking.refund ?? { amountPiasters: booking.totalPiasters, currency: "EGP" };
    content = (
      <Card>
        <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
          {t("refundTitle")}
        </h1>
        <p role="status" className="text-body text-ink">
          <span dir="auto">{t("refundBody", { amount: money(amount, locale) })}</span>
        </p>
        <p className="text-small text-ink-muted" dir="auto">
          {t("reference")}: {booking.reference}
        </p>
        <SupportLine reference={booking.reference} locale={locale} />
      </Card>
    );
  } else {
    content = (
      <Card>
        <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
          {t("cancelledTitle")}
        </h1>
        {booking.cancelRefund &&
          (booking.cancelledBy === "customer" ||
            booking.cancelledBy === "agency" ||
            booking.cancelledBy === "admin") && (
            <>
              {/* Spec 0009 AC-13: who cancelled and the same refund line as the email. */}
              <p className="text-body text-ink">
                {t(`cancelledBy.${booking.cancelledBy}`, { brand: brand.name[locale] })}
              </p>
              <p role="status" className="text-body text-ink">
                <span dir="auto">
                  {booking.cancelRefund === "full"
                    ? t("cancelRefundFull", {
                        amount: money(
                          booking.refund ?? {
                            amountPiasters: booking.totalPiasters,
                            currency: "EGP",
                          },
                          locale,
                        ),
                        days: formatNumber(platform.refundDaysEstimate, locale),
                      })
                    : booking.cancelRefund === "already"
                      ? t("cancelRefundAlready")
                      : t("cancelRefundNone", {
                          hours: formatNumber(booking.freeCancellationHours, locale),
                        })}
                </span>
              </p>
            </>
          )}
        <p className="text-small text-ink-muted" dir="auto">
          {t("reference")}: {booking.reference}
        </p>
        <SupportLine reference={booking.reference} locale={locale} />
      </Card>
    );
  }

  return (
    <>
      <div className="print:hidden">
        <PublicHeader locale={locale} variant="checkout" />
      </div>
      {/* A custom trip's plan can carry its traveler's own words (spec 0033): replays mask the page. */}
      <main
        data-ph-mask={booking.trip.custom || undefined}
        className={`mx-auto flex max-w-page flex-col gap-6 px-4 pt-6 pb-16 lg:px-6 print:max-w-none print:p-0 ${booking.trip.custom ? "ph-no-capture" : ""}`}
      >
        {content}
        {/* Spec 0012 AC-13: every booking made with one email, after signing in with it. */}
        <p className="text-small print:hidden">
          <Link
            href="/bookings"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <TicketIcon className="size-4" />
            {t("allBookings")}
          </Link>
        </p>
      </main>
      <LegalFooter locale={locale} />
    </>
  );
}

/** Spec 0033 AC-18: the whole booked trip over the page, as it was offered (`?trip=1`; Back closes it). */
async function BookedTrip({ booking, locale }: { booking: BookingPageData; locale: AppLocale }) {
  const trip = await loadBookedTrip(booking.id, locale);
  if (!trip) return null;
  const t = await getTranslations({ locale, namespace: "booking" });
  return (
    <OfferPanel
      title={trip.page.title}
      closeLabel={t("closeTrip")}
      closeHref={`/bookings/${booking.reference}`}
    >
      <OfferView
        offer={trip}
        locale={locale}
        discount={
          booking.promo && (
            <>
              {t("promo", { code: booking.promo.code })}:{" "}
              <span dir="ltr" className="whitespace-nowrap">
                −{formatEgp(booking.promo.discountPiasters, locale)}
              </span>
              <span className="block">
                {t("totalPaid")}: {formatEgp(booking.totalPiasters, locale)}
              </span>
            </>
          )
        }
      />
    </OfferPanel>
  );
}

async function Confirmed({ booking, locale }: { booking: BookingPageData; locale: AppLocale }) {
  // Spec 0035: the city the travelers start from, on a trip that leaves from several.
  const startsFrom = booking.departureCity ? await cityName(booking.departureCity, locale) : null;
  const meeting = meetingFor(booking.trip.page?.[locale], booking.departureCity);
  const t = await getTranslations({ locale, namespace: "booking" });
  const summary = await getTranslations({ locale, namespace: "checkout.summary" });
  const costs = await getTranslations({ locale, namespace: "trip.extraCosts" });
  const tItinerary = await getTranslations({ locale, namespace: "trip.itinerary" });
  const tStandard = await getTranslations({ locale, namespace: "trip.standard" });
  const page = booking.trip.page?.[locale] ?? null;
  const shareUrl = bookingLinkUrl({
    id: booking.id,
    tokenVersion: booking.tokenVersion,
    reference: booking.reference,
    locale,
  });
  const travelers = [
    summary("adults", { count: booking.adults, number: formatNumber(booking.adults, locale) }),
    ...(booking.children > 0
      ? [
          summary("children", {
            count: booking.children,
            number: formatNumber(booking.children, locale),
          }),
        ]
      : []),
  ].join(locale === "ar" ? "، " : ", ");

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-10 print:block">
      <div className="flex flex-col gap-6">
        <Card className="border-success/40 print:border-0">
          <h1 className="font-display text-section font-semibold tracking-display text-success md:text-section-md">
            {t("confirmed")}
          </h1>
          <p className="text-body text-ink">{t("confirmedIntro")}</p>
          <dl className="flex flex-col gap-3 border-t border-ink-muted/20 pt-4 text-small">
            <div className="flex items-start justify-between gap-4">
              <dt className="text-ink-muted">{t("reference")}</dt>
              <dd className="text-body font-bold text-ink" dir="ltr">
                {booking.reference}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="text-ink-muted">{t("trip")}</dt>
              <dd className="text-end font-semibold text-ink" lang="en" dir="auto">
                {booking.trip.title}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="text-ink-muted">{t("agency")}</dt>
              <dd className="text-end text-ink" lang="en" dir="auto">
                {booking.agencyName}
              </dd>
            </div>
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
              <dd className="text-end text-ink">{travelers}</dd>
            </div>
            {booking.addOns.length > 0 && (
              <div className="flex items-start justify-between gap-4">
                <dt className="text-ink-muted">{t("addOns")}</dt>
                <dd className="flex flex-col items-end gap-0.5 text-end text-ink">
                  {booking.addOns.map((addOn, index) => (
                    <span key={index} dir="auto">
                      {locale === "ar" ? addOn.labelAr : addOn.label}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {booking.hotelPickup && (
              <div className="flex items-start justify-between gap-4">
                <dt className="text-ink-muted">{t("joins")}</dt>
                <dd className="text-end text-ink">{t("hotelPickup")}</dd>
              </div>
            )}
            {startsFrom && (
              <div className="flex items-start justify-between gap-4">
                <dt className="text-ink-muted">{t("startsFrom")}</dt>
                <dd className="text-end text-ink">{startsFrom}</dd>
              </div>
            )}
            {booking.promo && (
              <div className="flex items-start justify-between gap-4">
                <dt className="text-ink-muted">{t("promo", { code: booking.promo.code })}</dt>
                <dd className="text-end font-semibold text-success" dir="ltr">
                  −{formatEgp(booking.promo.discountPiasters, locale)}
                </dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-4 border-t border-ink-muted/20 pt-3">
              <dt className="text-body font-semibold text-ink">{t("totalPaid")}</dt>
              <dd
                className="font-display text-h3 font-semibold tracking-display text-ink"
                dir="ltr"
              >
                {formatEgp(booking.totalPiasters, locale)}
              </dd>
            </div>
          </dl>
          {booking.trip.custom && (
            <Link
              href={`/bookings/${booking.reference}?trip=1`}
              scroll={false}
              className={buttonClasses("primary", "w-full sm:w-fit print:hidden")}
            >
              {t("fullTrip")}
            </Link>
          )}
          <BookingActions url={shareUrl} reference={booking.reference} />
          <p className="text-small text-ink-muted print:hidden">{t("linkNote")}</p>
        </Card>

        {booking.status === "COMPLETED" && <ReviewCard booking={booking} locale={locale} />}

        <WhatHappensNext booking={booking} locale={locale} />

        <Card>
          <h2 className="text-body font-bold text-ink">{t("pickupTitle")}</h2>
          <dl className="flex flex-col gap-3 text-small">
            {meeting ? (
              <div className="flex flex-col gap-0.5">
                <dt className="text-ink-muted">{t("pickupArea")}</dt>
                <dd className="text-body text-ink">{meeting}</dd>
              </div>
            ) : (
              booking.trip.pickupArea && (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-ink-muted">{t("pickupArea")}</dt>
                  <dd className="text-body text-ink" lang="en" dir="auto">
                    {booking.trip.pickupArea}
                  </dd>
                </div>
              )
            )}
            {booking.trip.pickupInstructions && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-ink-muted">{t("pickupInstructions")}</dt>
                <dd className="text-body whitespace-pre-line text-ink" lang="en" dir="auto">
                  {booking.trip.pickupInstructions}
                </dd>
              </div>
            )}
          </dl>
          <p className="text-small font-semibold text-ink">{t("pickupTime")}</p>
        </Card>

        {page && page.bring.length > 0 && (
          <Card>
            <h2 className="text-body font-bold text-ink">{tStandard("bring")}</h2>
            <Sentences lines={page.bring} icon="check" />
          </Card>
        )}

        <Card>
          <h2 className="text-body font-bold text-ink">{t("itineraryTitle")}</h2>
          {page ? (
            <Plan steps={page.plan} prices={false} />
          ) : (
            <Itinerary
              steps={booking.trip.itinerary}
              dayLabel={(day) => t("day", { day: formatNumber(day, locale) })}
              emptyLabel={t("itineraryEmpty")}
              optional={{
                lang: locale,
                badge: tItinerary("optional"),
                price: (amount) =>
                  tItinerary("optionalPrice", { amount: formatEgp(amount, locale) }),
              }}
            />
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-6 print:mt-6">
        {booking.mandatoryFees.length > 0 && (
          <Card>
            <h2 className="text-body font-bold text-ink">{t("feesTitle")}</h2>
            <ul className="flex flex-col gap-1.5 text-small">
              {booking.mandatoryFees.map((fee) => (
                <li key={fee.label} className="flex items-baseline justify-between gap-4">
                  <span className="text-ink" {...costName(fee, locale)} />
                  <span className="shrink-0 text-ink">
                    {costs(fee.per === "person" ? "perPerson" : "perBooking", {
                      amount: formatEgp(fee.amountPiasters, locale),
                    })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-small text-ink-muted">{t("feesIntro")}</p>
          </Card>
        )}
        <Card>
          <CheckoutPolicy
            hours={booking.freeCancellationHours}
            locale={locale}
            showAcceptance={false}
          />
        </Card>
        {canRequestCancellation(booking.status, booking.departsAt) && (
          <CancellationCard booking={booking} locale={locale} />
        )}
        {/* Support: inside What happens next (AC-19), and beside a cancellation request (spec 0019). */}
      </div>
    </div>
  );
}

/**
 * Spec 0022 AC-4: "Review your trip" on a completed booking, however the page opened (the page
 * checked access first, so the review is read with the service role). The form while it may be
 * written, the review with Edit and Delete for 30 days, then "Your review"; Leal's reason when an
 * admin hid it; nothing past the 90 days without a review, or while reviews are off. The email's
 * button lands here (`#review`).
 */
async function ReviewCard({ booking, locale }: { booking: BookingPageData; locale: AppLocale }) {
  let state: Awaited<ReturnType<typeof bookingReview>>;
  try {
    if (!(await reviewsEnabled())) return null;
    state = await bookingReview(booking.id);
  } catch (error) {
    // The booking page never fails for its review card.
    logger.warn("booking.review_read_failed", {
      reference: booking.reference,
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
  const review = state.review;
  if (!review && !state.canWrite) return null;
  const t = await getTranslations({ locale, namespace: "booking.review" });
  const tReviews = await getTranslations({ locale, namespace: "reviews" });

  return (
    <section id="review" aria-labelledby="review-title" className="scroll-mt-24 print:hidden">
      <Card>
        <h2 id="review-title" className="text-body font-bold text-ink">
          {review ? t("yours") : t("title")}
        </h2>
        {!review ? (
          <>
            <p className="text-small text-ink">{t("intro")}</p>
            <ReviewForm reference={booking.reference} />
          </>
        ) : review.status === "HIDDEN" ? (
          <div role="status" className="flex flex-col gap-1 rounded-control bg-surface px-4 py-3">
            <p className="text-small font-semibold text-ink">
              {t("hidden", { brand: brand.name[locale] })}
            </p>
            {review.hiddenReason && (
              <p className="text-body whitespace-pre-line text-ink" dir="auto">
                {review.hiddenReason}
              </p>
            )}
          </div>
        ) : (
          <OwnReview
            reference={booking.reference}
            review={{
              rating: review.rating,
              comment: review.comment,
              reviewerName: review.reviewerName,
              edited: review.editedAt !== null,
            }}
            canEdit={state.canEdit}
            editableUntil={
              state.canEdit && state.editableUntil
                ? formatReviewDate(state.editableUntil, locale)
                : null
            }
            verified={tReviews("verified", {
              month: new Intl.DateTimeFormat(localeTag(locale), {
                month: "long",
                year: "numeric",
                timeZone: "Africa/Cairo",
              }).format(new Date(booking.departsAt)),
            })}
          />
        )}
      </Card>
    </section>
  );
}

/**
 * Spec 0019 AC-13 (owner 2026-12-10): ask to cancel a confirmed booking before it departs, from any
 * way the page opens. The refund that applies now, then the open request, the last decline's note,
 * or the form (at most 3 requests), and our WhatsApp support (only with a number). Nothing changes on
 * the booking until an admin confirms. The reason is never shown back; the admin's note renders
 * escaped (rule 11).
 */
async function CancellationCard({
  booking,
  locale,
}: {
  booking: BookingPageData;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "booking.cancelRequest" });
  const support = await getTranslations({ locale, namespace: "checkout.support" });
  const supportUrl = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    support("message", { reference: booking.reference }),
  );
  const deadline = freeCancellationDeadline(booking.departsAt, booking.freeCancellationHours);
  const request = booking.cancellationRequest;
  const ltr = (chunks: ReactNode) => <span dir="ltr">{chunks}</span>;

  return (
    <section aria-labelledby="cancel-request-title" className="print:hidden">
      <Card>
        <h2 id="cancel-request-title" className="text-body font-bold text-ink">
          {t("title")}
        </h2>
        <p className="text-small text-ink">
          {/* Terms 16.5: an open request keeps the refund that applied when it arrived. */}
          {isFreeCancellationOpen(
            deadline,
            request?.status === "PENDING" ? new Date(request.createdAt) : undefined,
          )
            ? t.rich("refundFull", {
                deadline: formatDepartureDateTime(deadline.toISOString(), locale),
                amount: formatEgp(booking.totalPiasters, locale),
                ltr,
              })
            : t("refundNone")}
        </p>
        {request?.status === "PENDING" ? (
          <p role="status" className="rounded-control bg-sky px-4 py-3 text-body text-ink">
            {t("pending", { date: formatDepartureDay(request.createdAt, locale) })}
          </p>
        ) : (
          <>
            {request?.status === "DECLINED" && request.declineNote && (
              <div className="flex flex-col gap-1 rounded-control bg-muted px-4 py-3">
                <p className="text-small font-semibold text-ink">{t("declined")}</p>
                <p className="text-body whitespace-pre-line text-ink" dir="auto">
                  {request.declineNote}
                </p>
              </div>
            )}
            {booking.cancellationRequestCount >= platform.cancellationRequestsPerBooking ? (
              <p className="text-small text-ink">{t("limit")}</p>
            ) : (
              <>
                <p className="text-small text-ink-muted">{t("review")}</p>
                <CancellationRequestForm reference={booking.reference} />
              </>
            )}
          </>
        )}
        {supportUrl && <SupportLink href={supportUrl} label={support("contact")} />}
      </Card>
    </section>
  );
}

/**
 * Spec 0013 round 4, AC-19: what the tourist does next, after the confirmation card. The email line
 * shows only when email delivery is on, and never the address (anyone with the link can open this
 * page). The cancellation deadline is the booking's own snapshotted hours, in Egypt time. The support
 * link shows only when our number is set (AC-20).
 */
async function WhatHappensNext({
  booking,
  locale,
}: {
  booking: BookingPageData;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "booking.next" });
  const support = await getTranslations({ locale, namespace: "checkout.support" });
  const supportUrl = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    support("message", { reference: booking.reference }),
  );
  const deadline = freeCancellationDeadline(booking.departsAt, booking.freeCancellationHours);
  const written = booking.trip.page?.[locale].meeting ?? null;
  const meeting = written ?? booking.trip.pickupArea;
  const ltr = (chunks: ReactNode) => <span dir="ltr">{chunks}</span>;

  return (
    <Card>
      <h2 className="text-body font-bold text-ink">{t("title")}</h2>
      <ol className="flex list-decimal flex-col gap-3 ps-5 text-body text-ink marker:font-semibold marker:text-ink-muted">
        {emailStatus().on && <li>{t("email")}</li>}
        <li>
          {t.rich("day", {
            date: formatDepartureDay(booking.departsAt, locale),
            time: formatDepartureTime(booking.departsAt, locale),
            ltr,
          })}
          {meeting && (
            <>
              {" "}
              {t.rich("where", {
                area: meeting,
                place: (chunks) => (
                  <span lang={written ? locale : "en"} dir="auto">
                    {chunks}
                  </span>
                ),
              })}
            </>
          )}
        </li>
        <li>
          {isFreeCancellationOpen(deadline)
            ? t.rich("cancelUntil", {
                deadline: formatDepartureDateTime(deadline.toISOString(), locale),
                ltr,
              })
            : t("cancelEnded")}
        </li>
      </ol>
      {supportUrl && (
        <div className="print:hidden">
          <SupportLink href={supportUrl} label={support("contact")} />
        </div>
      )}
    </Card>
  );
}
