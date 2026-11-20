import { AgencyLogo } from "@/components/agencies/agency-logo";
import { RatesNote } from "@/components/fx/price-estimate";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import {
  CalendarIcon,
  ChatIcon,
  ChevronEndIcon,
  MailIcon,
  SearchIcon,
  ShieldIcon,
  TicketIcon,
} from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import type { NextDeparture } from "@/lib/discovery/cards";
import type { DestinationSummary, PartnerAgency } from "@/lib/discovery/home";
import type { ListingTrip } from "@/lib/discovery/listing";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { TripGrid } from "./trip-grid";

// The home page sections (spec 0005 AC-9 to AC-12), in the brief's order: hero with search,
// featured destinations, featured trips, how booking works, trust, support. Every number comes from
// platform settings; no claim about comparison, and verification only as the per agency mark that
// the database keeps (spec 0006 slice 08b, rule 2).

const SECTION = "mx-auto w-full max-w-page px-4 lg:px-6";
const H2 = "text-h2 font-bold text-ink md:text-h2-lg";

/** AC-9: the admin's hero image under a flat dark overlay (AA text), else the brand colour. */
export async function HomeHero({
  locale,
  heroImagePath,
}: {
  locale: AppLocale;
  heroImagePath: string | null;
}) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const tHome = await getTranslations({ locale, namespace: "home" });

  return (
    <section
      aria-labelledby="home-title"
      className={`relative isolate overflow-hidden ${heroImagePath ? "bg-ink" : "bg-primary"}`}
    >
      {heroImagePath && (
        <>
          <Image
            src={mediaUrl(heroImagePath)}
            alt=""
            fill
            sizes="100vw"
            preload
            fetchPriority="high"
            className="-z-10 object-cover"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/70" />
        </>
      )}
      <div className={`${SECTION} flex flex-col gap-4 py-12 text-surface lg:py-20`}>
        <h1 id="home-title" className="max-w-3xl text-h1 font-bold md:text-h1-lg">
          {tHome("tagline")}
        </h1>
        <p className="max-w-2xl text-body">{t("supporting")}</p>
        <form
          action={localePath(locale, "/trips")}
          method="get"
          role="search"
          className="mt-2 flex w-full max-w-2xl flex-col gap-2 rounded-card bg-surface p-2 shadow-card sm:flex-row sm:items-center"
        >
          <label htmlFor="home-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <div className="flex flex-1 items-center gap-2">
            <SearchIcon className="ms-2 size-5 text-ink-muted" />
            <input
              id="home-search"
              type="search"
              name="q"
              maxLength={platform.searchMaxLength}
              placeholder={t("searchPlaceholder")}
              className="min-h-11 w-full rounded-control bg-surface px-2 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            />
          </div>
          <button type="submit" className={buttonClasses("primary")}>
            {t("searchButton")}
          </button>
        </form>
      </div>
    </section>
  );
}

/** AC-11: destinations with trips; the image is decorative (the name is text beside it). */
export async function DestinationTiles({
  locale,
  destinations,
}: {
  locale: AppLocale;
  destinations: readonly DestinationSummary[];
}) {
  if (destinations.length === 0) return null;
  const t = await getTranslations({ locale, namespace: "discovery.home" });

  return (
    <section aria-labelledby="home-destinations" className={SECTION}>
      <h2 id="home-destinations" className={H2}>
        {t("destinationsTitle")}
      </h2>
      <ul className="-mx-4 mt-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-6">
        {destinations.map((destination) => (
          <li key={destination.id} className="flex w-40 shrink-0 snap-start sm:w-auto">
            <Link
              href={`/destinations/${destination.slug}`}
              className="group flex w-full flex-col overflow-hidden rounded-card bg-surface shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="relative aspect-[4/5] bg-primary">
                {destination.imagePath && (
                  <Image
                    src={mediaUrl(destination.imagePath)}
                    alt=""
                    fill
                    sizes="(min-width: 1200px) 192px, (min-width: 1024px) 16vw, (min-width: 640px) 33vw, 160px"
                    className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
                  />
                )}
              </div>
              <div className="flex flex-col p-3">
                <span lang="en" dir="auto" className="text-body font-semibold text-ink">
                  {destination.name}
                </span>
                <span className="text-small text-ink-muted">
                  {t("tripCount", {
                    count: destination.tripCount,
                    number: formatNumber(destination.tripCount, locale),
                  })}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** AC-10: flagged trips first, then the newest; a swipeable row on phones. */
export async function FeaturedTrips({
  locale,
  trips,
  nextByTrip,
}: {
  locale: AppLocale;
  trips: readonly ListingTrip[];
  nextByTrip: ReadonlyMap<string, NextDeparture> | null;
}) {
  if (trips.length === 0) return null;
  const t = await getTranslations({ locale, namespace: "discovery.home" });

  return (
    <section aria-labelledby="home-trips" className={SECTION}>
      <div className="flex items-end justify-between gap-4">
        <h2 id="home-trips" className={H2}>
          {t("tripsTitle")}
        </h2>
        <Link
          href="/trips"
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("seeAll")}
          <ChevronEndIcon className="size-4" />
        </Link>
      </div>
      <div className="mt-4">
        <TripGrid trips={trips} nextByTrip={nextByTrip} locale={locale} layout="row" />
      </div>
      {/* Spec 0005 AC-25: the one estimates note on the home page, under the converted card prices. */}
      <div className="mt-3">
        <RatesNote locale={locale} />
      </div>
    </section>
  );
}

/** AC-12: four plain steps; the hold time comes from platform settings. */
export async function HowBookingWorks({
  locale,
  emailOn,
}: {
  locale: AppLocale;
  emailOn: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const steps = [
    { title: t("steps.chooseTitle"), body: t("steps.chooseBody") },
    { title: t("steps.dateTitle"), body: t("steps.dateBody") },
    {
      title: t("steps.holdTitle"),
      body: t("steps.holdBody", {
        count: platform.holdTtlMinutes,
        minutes: formatNumber(platform.holdTtlMinutes, locale),
      }),
    },
    {
      title: t("steps.confirmTitle"),
      body: emailOn ? t("steps.confirmBodyEmail") : t("steps.confirmBody"),
    },
  ];

  return (
    <section aria-labelledby="home-how" className={SECTION}>
      <h2 id="home-how" className={H2}>
        {t("howTitle")}
      </h2>
      <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4 rounded-card bg-surface p-5 shadow-card">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-body font-bold text-surface"
            >
              {formatNumber(index + 1, locale)}
            </span>
            <div className="flex flex-col gap-1">
              <h3 className="text-body font-semibold text-ink">{step.title}</h3>
              <p className="text-small text-ink-muted">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** AC-12: facts that are true today, then the partner agencies row (linked since spec 0006 AC-6). */
export async function TrustSection({
  locale,
  emailOn,
  agencies,
}: {
  locale: AppLocale;
  emailOn: boolean;
  agencies: readonly PartnerAgency[];
}) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const hours = formatNumber(platform.freeCancellationHoursBeforeDeparture, locale);
  const facts = [
    { icon: CalendarIcon, title: t("facts.seatsTitle"), body: t("facts.seatsBody") },
    { icon: TicketIcon, title: t("facts.feesTitle"), body: t("facts.feesBody") },
    {
      icon: ShieldIcon,
      title: t("facts.cancelTitle", { hours }),
      body: t("facts.cancelBody", { hours }),
    },
    ...(emailOn
      ? [{ icon: MailIcon, title: t("facts.emailTitle"), body: t("facts.emailBody") }]
      : []),
  ];

  return (
    <section aria-labelledby="home-trust" className={SECTION}>
      <h2 id="home-trust" className={H2}>
        {t("trustTitle", { brand: brand.name[locale] })}
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((fact) => (
          <li
            key={fact.title}
            className="flex flex-col gap-2 rounded-card bg-surface p-5 shadow-card"
          >
            <fact.icon className="size-6 text-secondary" />
            <h3 className="text-body font-semibold text-ink">{fact.title}</h3>
            <p className="text-small text-ink-muted">{fact.body}</p>
          </li>
        ))}
      </ul>

      {agencies.length > 0 && (
        <div className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-body font-semibold text-ink">
              {t("agenciesTitle", { brand: brand.name[locale] })}
            </h3>
            {/* Spec 0006 AC-6: the row ends with the way to every agency. */}
            <Link
              href="/agencies"
              className="inline-flex min-h-11 items-center gap-1 rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t("allAgencies")}
              <ChevronEndIcon className="size-4" />
            </Link>
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {agencies.map((agency) => (
              <li key={agency.id}>
                {/* Spec 0006 AC-6: each agency links to its page. */}
                <Link
                  href={`/agencies/${agency.slug}`}
                  className="flex min-h-16 items-center gap-3 rounded-card bg-surface p-3 shadow-card hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <AgencyLogo name={agency.name} logoPath={agency.logoPath} />
                  <span className="flex min-w-0 flex-col">
                    <span dir="auto" className="truncate text-body font-semibold text-ink">
                      {agency.name}
                    </span>
                    {agency.tagline && (
                      <span lang="en" dir="auto" className="truncate text-small text-ink-muted">
                        {agency.tagline}
                      </span>
                    )}
                    {/* Spec 0006 slice 08b, AC-18: the plain mark (the item is one link). */}
                    {agency.verifiedAt && <VerifiedBadge locale={locale} />}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** AC-12: our WhatsApp support when the number is set, else the "coming soon" line. */
export async function SupportBand({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const url = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    t("supportMessage", { brand: brand.name[locale] }),
  );

  return (
    <section aria-labelledby="home-support" className={SECTION}>
      <div className="flex flex-col items-start gap-3 rounded-card bg-sand/30 p-6 lg:flex-row lg:items-center lg:justify-between lg:p-8">
        <div className="flex items-start gap-3">
          <ChatIcon className="mt-1 size-6 text-primary" />
          <div className="flex flex-col gap-1">
            <h2 id="home-support" className="text-body font-semibold text-ink">
              {t("supportTitle")}
            </h2>
            <p className="text-small text-ink-muted">{url ? t("supportBody") : t("supportSoon")}</p>
          </div>
        </div>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses("primary")}
          >
            {t("supportCta")}
          </a>
        )}
      </div>
    </section>
  );
}
