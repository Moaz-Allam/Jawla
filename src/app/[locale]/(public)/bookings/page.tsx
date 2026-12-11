import type { Metadata } from "next";
import { notFound, redirect as redirectTo } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SupportLink } from "@/components/checkout/support-line";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { ExploreDestinations } from "@/components/tourists/explore-destinations";
import { MyBookingsViewed } from "@/components/tourists/my-bookings-parts";
import { CalendarIcon, ChevronEndIcon } from "@/components/ui/icons";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import { type AppLocale, routing } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { MyBookingLabel } from "@/lib/tourists/labels";
import { countBucket } from "@/lib/tourists/labels";
import { signInPath } from "@/lib/tourists/paths";
import { getTouristSession, loadMyBookings, type MyBookingRow } from "@/lib/tourists/queries";
import { myReviewableReferences } from "@/lib/reviews/queries";
import { localePath } from "@/lib/site";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// My bookings (spec 0012 AC-7, AC-10; spec 0016 AC-4). Signed out, or a tourist the database no longer
// counts: to `/sign-in`, which comes back here. Signed in as a tourist: WhatsApp support and every
// booking made with their confirmed email in the My bookings states (decided in Postgres under their
// own session, rule 3); the email and Sign out live in the account menu. Any other session (staff, or
// a user without the tourist mark) goes to /staff, which routes it. Never indexed. Booking itself
// needs no account (spec 0012 AC-1): nothing in checkout reads this session.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "myBookings" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

// context/ui-rules.md: success for confirmed, danger for cancelled; a refund still on its way is a
// warning (something is pending for the tourist).
const LABEL_TONES: Record<MyBookingLabel, StatusTone> = {
  confirmed: "success",
  completed: "neutral",
  cancelled: "danger",
  refund_pending: "warning",
  refunded: "danger",
};

export default async function MyBookingsPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  if (session.status !== "tourist" || !session.email) {
    redirectTo(signInPath(locale, localePath(locale, "/bookings")));
  }
  const t = await getTranslations({ locale, namespace: "myBookings" });

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        <SignedIn locale={locale} />
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}

async function SignedIn({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "myBookings" });
  const support = await getTranslations({ locale, namespace: "checkout.support" });
  const rows = await loadMyBookings();
  // Spec 0022 AC-4: completed bookings still waiting for a review (none while reviews are off).
  const reviewable = await myReviewableReferences().catch(() => new Set<string>());
  const supportUrl = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    t("supportMessage"),
  );

  return (
    <>
      <MyBookingsViewed bucket={countBucket(rows.length)} />
      {supportUrl && <SupportLink href={supportUrl} label={support("contact")} />}

      <section aria-labelledby="my-bookings-list" className="flex flex-col gap-3">
        <h2 id="my-bookings-list" className="text-body font-bold text-ink">
          {t("listLabel")}
        </h2>
        {!rows.some((row) => row.label === "confirmed") && (
          <ExploreDestinations
            text={rows.length === 0 ? t("empty") : t("noUpcoming")}
            label={t("explore")}
          />
        )}
        {rows.length > 0 && (
          <ul className="flex flex-col gap-3">
            {rows.map((row) => (
              <li key={row.reference}>
                <BookingRow row={row} locale={locale} reviewable={reviewable.has(row.reference)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function BookingRow({
  row,
  locale,
  reviewable,
}: {
  row: MyBookingRow;
  locale: AppLocale;
  reviewable: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "myBookings" });
  const booking = await getTranslations({ locale, namespace: "booking" });
  const summary = await getTranslations({ locale, namespace: "checkout.summary" });
  const agency = locale === "ar" && row.agencyNameAr ? row.agencyNameAr : row.agencyName;
  const travelers = new Intl.ListFormat(localeTag(locale), {
    style: "narrow",
    type: "unit",
  }).format([
    summary("adults", { count: row.adults, number: formatNumber(row.adults, locale) }),
    ...(row.children > 0
      ? [summary("children", { count: row.children, number: formatNumber(row.children, locale) })]
      : []),
  ]);

  return (
    <article className="relative flex flex-col gap-3 rounded-card border border-ink-muted/20 bg-surface p-5 transition-shadow focus-within:shadow-card hover:shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 text-body font-semibold text-ink">
          <Link
            href={`/bookings/${row.reference}`}
            aria-label={t("view", { reference: row.reference })}
            className="after:absolute after:inset-0 after:rounded-card focus-visible:outline-none"
          >
            <span lang="en" dir="auto">
              {row.tripTitle}
            </span>
          </Link>
        </h3>
        <StatusBadge tone={LABEL_TONES[row.label]}>{t(`labels.${row.label}`)}</StatusBadge>
      </div>
      <p className="text-small text-ink-muted">
        <span lang={locale === "ar" && row.agencyNameAr ? "ar" : "en"} dir="auto">
          {agency}
        </span>
      </p>
      <dl className="grid grid-cols-1 gap-2 text-small sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-ink-muted">
            <CalendarIcon className="size-4" />
            {t("departure")}
          </dt>
          <dd className="text-ink">
            <time dateTime={row.departsAt} className="font-semibold">
              {formatDepartureDateTime(row.departsAt, locale)}
            </time>{" "}
            <span className="text-ink-muted">({booking("egyptTime")})</span>
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-ink-muted">{booking("travelers")}</dt>
          <dd className="text-ink">{travelers}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-ink-muted">{t("reference")}</dt>
          <dd className="font-semibold text-ink" dir="ltr">
            {row.reference}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-ink-muted">{t("total")}</dt>
          <dd className="font-semibold text-ink" dir="ltr">
            {formatEgp(row.totalPiasters, locale)}
          </dd>
        </div>
      </dl>
      {reviewable && (
        <p>
          <Link
            href={`/bookings/${row.reference}#review`}
            className="relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-control font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("reviewYourTrip")}
          </Link>
        </p>
      )}
      <ChevronEndIcon className="absolute end-4 bottom-5 size-5 text-ink-muted" aria-hidden />
    </article>
  );
}
