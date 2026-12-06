import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SupportLink } from "@/components/checkout/support-line";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { MyBookingsViewed, TouristSignOut } from "@/components/tourists/my-bookings-parts";
import { TouristSignIn } from "@/components/tourists/tourist-sign-in";
import { CalendarIcon, ChevronEndIcon } from "@/components/ui/icons";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import { type AppLocale, routing } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import { turnstileSiteKey } from "@/lib/bookings/turnstile";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { MyBookingLabel } from "@/lib/tourists/labels";
import { countBucket } from "@/lib/tourists/labels";
import { getTouristSession, loadMyBookings, type MyBookingRow } from "@/lib/tourists/queries";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// My bookings (spec 0012 AC-2, AC-7, AC-10, AC-12). Signed out: the email and code sign in. Signed in
// as a tourist: their confirmed email, Sign out, WhatsApp support, and every booking made with that
// email in the My bookings states (decided in Postgres under their own session, rule 3). Any other
// session (staff, or a user without the tourist mark) goes to /staff, which routes it. Never indexed.
// Booking itself needs no account (AC-1): nothing in checkout reads this session.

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
  const t = await getTranslations({ locale, namespace: "myBookings" });
  const email = session.status === "tourist" ? session.email : null;

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        {email ? (
          <SignedIn email={email} locale={locale} />
        ) : (
          <section className="flex flex-col gap-5 rounded-card bg-muted p-5 md:p-8">
            <p className="text-body text-ink">{t("intro")}</p>
            <TouristSignIn locale={locale} siteKey={turnstileSiteKey()} />
            {/* A tourist session the database no longer counts (blocked, or never confirmed) can
                still end itself. */}
            {session.status === "tourist" && (
              <TouristSignOut locale={locale} label={t("signOut")} />
            )}
          </section>
        )}
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}

async function SignedIn({ email, locale }: { email: string; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "myBookings" });
  const support = await getTranslations({ locale, namespace: "checkout.support" });
  const rows = await loadMyBookings();
  const supportUrl = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    t("supportMessage"),
  );
  const shownEmail = (
    <span data-ph-mask dir="ltr" className="font-semibold break-all text-ink">
      {email}
    </span>
  );

  return (
    <>
      <MyBookingsViewed bucket={countBucket(rows.length)} />
      <section className="flex flex-col gap-4 rounded-card bg-muted p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-small text-ink-muted">{t("signedInAs")}</p>
          <p className="text-body">{shownEmail}</p>
          {supportUrl && <SupportLink href={supportUrl} label={support("contact")} />}
        </div>
        <TouristSignOut locale={locale} label={t("signOut")} />
      </section>

      <section aria-labelledby="my-bookings-list" className="flex flex-col gap-3">
        <h2 id="my-bookings-list" className="text-body font-bold text-ink">
          {t("listLabel")}
        </h2>
        {rows.length === 0 ? (
          <p className="rounded-card bg-muted p-5 text-body text-ink">
            {t.rich("empty", { email: () => shownEmail })}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map((row) => (
              <li key={row.reference}>
                <BookingRow row={row} locale={locale} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function BookingRow({ row, locale }: { row: MyBookingRow; locale: AppLocale }) {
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
      <ChevronEndIcon className="absolute end-4 bottom-5 size-5 text-ink-muted" aria-hidden />
    </article>
  );
}
