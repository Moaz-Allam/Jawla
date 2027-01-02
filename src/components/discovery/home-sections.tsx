import { RatesNote } from "@/components/fx/display-currency";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { SearchSuggest } from "@/components/discovery/search-suggest";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { PhotoCredit } from "@/components/public/photo-credit";
import { ScrollRow } from "@/components/public/scroll-row";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { brandPhotos } from "@/config/brand-photos";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import type { NextDeparture } from "@/lib/discovery/cards";
import type { DestinationSummary } from "@/lib/discovery/home";
import { destinationName } from "@/lib/discovery/localized";
import type { ListingTrip } from "@/lib/discovery/listing";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { TripGrid } from "./trip-grid";

// The home page sections (spec 0005 AC-9 to AC-12; order from spec 0013 round 4, AC-21, and spec 0019
// AC-3): hero with search, destinations, featured trips, the agencies, support. Every number
// comes from platform settings; no claim about comparison, and verification only as the per agency
// mark that the database keeps (spec 0006 slice 08b, rule 2). Look (spec 0013 AC-6): display headings
// with one accent word, box destination cards (spec 0019 AC-3), a support band. Sections fade up as
// they enter (`data-fade`, CSS only, off under reduced motion).

/**
 * AC-9, spec 0013: the reference's hero (its export), at most about 70% of the screen (round 4, AC-21,
 * so the first trips show sooner): ink ground, a 700px centred column with
 * the butter label, the 90 / 60 / 44px title, the 20px line, and the 560px white search pill with
 * its 50px dark button; the photo (the admin's, else the owner's) under the reference's overlay
 * (darker at the top here so white text stays readable), fading into the page (no white clouds since
 * 2026-12-29: they showed an edge on the warm white page).
 */
/** The owner's photo of Sharm el Sheikh bay (2026-12-05), the home hero when no admin image is set. */
const HOME_HERO_PHOTO = "/images/home-hero.jpg";

export async function HomeHero({
  locale,
  heroImageSrc,
}: {
  locale: AppLocale;
  /** The admin's hero photo (through `mediaUrl`), else the owner's Red Sea photo (2026-12-05). */
  heroImageSrc: string | null;
}) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });

  return (
    <section
      aria-labelledby="home-title"
      className="relative isolate z-1 flex min-h-[56svh] w-full flex-col items-center justify-center bg-ink pt-36.75 pb-47.25 md:pt-48.75 md:pb-63.25 xl:pt-60.75 xl:pb-67.25"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <Image
          src={heroImageSrc ?? HOME_HERO_PHOTO}
          alt=""
          fill
          sizes="100vw"
          preload
          fetchPriority="high"
          className="object-cover"
        />
        {/* Owner 2026-12-05: a dark overlay over the whole photo, deeper behind the header. */}
        <div className="absolute inset-0 bg-black/60" />
        <div className="absolute inset-0 bg-linear-to-b from-black/50 via-black/10 via-50% to-transparent" />
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-2">
        <span className="absolute inset-x-[-70px] bottom-[-165px] h-50 bg-bg blur-[15px]" />
      </div>
      {/* Owner 2026-12-21: a shorter hero (56% of the screen, less space under the search). Owner 2026-12-05: wide enough on desktop that the title takes two lines, not four. */}
      <div className="relative z-3 flex w-full max-w-360 flex-col items-center gap-1.5 px-5 text-center text-surface md:gap-2.5 md:px-7.5">
        {/* Owner 2026-12-07: transparent over the photo (no blur: ui-rules bans glassmorphism). */}
        <Eyebrow tone="dark">{t("design.heroEyebrow")}</Eyebrow>
        <DisplayHeading
          as="h1"
          id="home-title"
          size="display"
          tone="dark"
          reveal
          parts={{
            before: t("design.hero.before"),
            accent: t("design.hero.accent"),
          }}
        />
        <p className="text-body text-balance md:text-lead">{t("supporting")}</p>
        <form
          action={localePath(locale, "/trips")}
          method="get"
          role="search"
          className="relative mt-5 flex w-full max-w-140 items-center justify-between gap-2 rounded-pill bg-surface p-1 ps-6 md:mt-7.5"
        >
          <label htmlFor="home-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <SearchSuggest
            id="home-search"
            maxLength={platform.searchMaxLength}
            placeholder={t("searchPlaceholder")}
            className="min-h-11 w-full min-w-0 rounded-pill bg-transparent text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          <button
            type="submit"
            aria-label={t("searchButton")}
            className="grid size-12.5 shrink-0 place-items-center rounded-full bg-primary transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Image
              src="/design/framer/search.svg"
              alt=""
              width={20}
              height={20}
              unoptimized
              className="size-5"
            />
          </button>
        </form>
      </div>
    </section>
  );
}

/**
 * AC-11: destinations with trips. Spec 0019 AC-3 (owner 2026-12-10): right after the hero, the label
 * and heading at the start with "View all destinations" at the end (as featured trips), no stamps or
 * flowers, and box cards: the photo fills a `rounded-card` box with the name and trip count over a
 * dark fade at its foot. Owner's second round (2026-12-10): one row that scrolls sideways (snapping
 * to each box), each box a fixed share of the width so the next one peeks in; no scrollbar, arrow
 * buttons at its edges (`ScrollRow`, owner's third round). The image is decorative
 * (the name is text); a destination without a photo gets a stand-in.
 */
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
    <section
      aria-labelledby="home-destinations"
      className="relative flex w-full flex-col items-center pt-20 pb-10 md:pt-28 md:pb-12 xl:pt-24 xl:pb-16"
    >
      <div className="relative z-3 flex w-full max-w-[91.25rem] flex-col items-center gap-10 px-5 md:px-7.5">
        <div className="flex w-full flex-col items-start gap-2.5 md:flex-row md:items-end">
          <div className="flex w-full flex-col items-start gap-2.5 md:flex-1 md:gap-5">
            <Eyebrow>{t("design.destinationsEyebrow")}</Eyebrow>
            <DisplayHeading
              id="home-destinations"
              className="lg:whitespace-nowrap"
              parts={{
                before: t("design.destinations.before"),
                accent: t("design.destinations.accent"),
              }}
            />
          </div>
          <div className="flex w-full flex-col items-start md:w-auto md:shrink-0 md:items-end">
            <Link href="/destinations" className={buttonClasses("dark", "", { arrow: true })}>
              {t("design.destinationsCta")}
              <ButtonArrow />
            </Link>
          </div>
        </div>
        <ScrollRow
          id="home-destinations-row"
          label={t("design.destinationsList")}
          previousLabel={t("design.destinationsPrevious")}
          nextLabel={t("design.destinationsNext")}
          className="-mx-5 scroll-px-5 gap-3 px-5 py-2 md:-mx-7.5 md:scroll-px-7.5 md:gap-5 md:px-7.5 xl:gap-7.5"
        >
          {destinations.map((destination) => {
            const name = destinationName(destination, locale);
            return (
              <li
                key={destination.id}
                className="w-[70%] shrink-0 snap-start md:w-[40%] xl:w-[22%]"
              >
                <Link
                  href={`/destinations/${destination.slug}`}
                  className="group relative block aspect-[4/5] overflow-hidden rounded-card bg-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary md:aspect-[5/4]"
                >
                  {destination.imagePath && (
                    <Image
                      src={mediaUrl(destination.imagePath)}
                      alt=""
                      fill
                      sizes="(min-width: 1460px) 310px, (min-width: 1280px) 22vw, (min-width: 768px) 40vw, 70vw"
                      className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-linear-to-t from-ink/80 via-ink/20 via-45% to-transparent"
                  />
                  <PhotoCredit credit={destination.imageCredit} className="absolute end-3 top-3" />
                  <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 p-4 md:p-6">
                    <span
                      lang={name.lang}
                      dir="auto"
                      className="font-display text-h3 font-semibold tracking-display text-surface md:text-h3-md"
                    >
                      {name.text}
                    </span>
                    <span className="text-small text-surface/85">
                      {t("tripCount", {
                        count: destination.tripCount,
                        number: formatNumber(destination.tripCount, locale),
                      })}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ScrollRow>
      </div>
    </section>
  );
}

/**
 * AC-10, spec 0013: the reference's "Featured Tours" section (its export): label and title (max
 * 550px) at the start, the line (max 500px) and a black "See all" button at the end, a 3 column grid
 * of tour cards (30px gaps), then the reference's sky support card under it. No bottom padding
 * mismatch: 210px under the section on desktop, as the reference.
 */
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
    <section
      aria-labelledby="home-trips"
      className="relative flex w-full flex-col items-center pt-20 pb-20 md:pt-28 md:pb-30 xl:pt-24 xl:pb-52.5"
    >
      <div className="relative z-3 flex w-full max-w-[91.25rem] flex-col items-center gap-10 px-5 md:px-7.5">
        <div className="flex w-full flex-col items-start gap-2.5 md:flex-row md:items-end">
          <div className="flex w-full flex-col items-start gap-2.5 md:flex-1 md:gap-5">
            <DisplayHeading
              id="home-trips"
              className="max-w-137.5"
              parts={{
                before: t("design.trips.before"),
                accent: t("design.trips.accent"),
              }}
            />
          </div>
          <div className="flex w-full flex-col items-start gap-2.5 md:flex-1 md:items-end md:gap-5">
            <p className="hidden max-w-125 text-body text-balance text-ink-muted md:block md:text-end">
              {t("design.tripsIntro")}
            </p>
            <Link href="/trips" className={buttonClasses("dark", "", { arrow: true })}>
              {t("seeAll")}
              <ButtonArrow />
            </Link>
          </div>
        </div>
        <div className="w-full">
          <TripGrid trips={trips} nextByTrip={nextByTrip} locale={locale} layout="row" />
        </div>
        {/* Spec 0005 AC-25: the one estimates note on the home page, under the converted card prices. */}
        <div className="w-full">
          <RatesNote />
        </div>
      </div>
    </section>
  );
}

/**
 * AC-12, spec 0013: the reference's "Ready to plan?" card: sky ground, 30px corners, 10px padding;
 * inside, a 20px panel with a dashed white line, the fan of three photos, the heading with its accent,
 * and the white button. Larger than the reference and centred (owner 2026-12-30): stacked in the
 * middle, side by side from `lg`. Our WhatsApp only when the number is set (round 4, AC-20).
 */
export async function SupportBand({
  locale,
  tone = "sky",
  wrapperClassName,
}: {
  locale: AppLocale;
  /** Sky on home, pink on the trips list, as in the reference. */
  tone?: "sky" | "blush";
  /** Lays the band out in its own row (home), so nothing is left behind when it is hidden. */
  wrapperClassName?: string;
}) {
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const url = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    t("supportMessage", { brand: brand.name[locale] }),
  );
  // Spec 0013 round 4, AC-20: no band without a real number to message.
  if (!url) return null;
  const fan = ["start-0 z-1 -rotate-6", "start-1/4 z-2 -translate-y-1", "start-1/2 z-1 rotate-6"];

  const band = (
    <section
      aria-labelledby="home-support"
      className={`relative mt-5 w-full max-w-225 rounded-card p-2.5 ${tone === "sky" ? "bg-sky" : "bg-blush"}`}
    >
      <div className="relative flex flex-col items-center gap-7.5 rounded-[20px] border border-dashed border-surface px-5 py-10 sm:gap-10 sm:py-14 lg:flex-row lg:justify-center lg:gap-14">
        <div aria-hidden="true" className="relative aspect-18/13 w-56 shrink-0 sm:w-80">
          {brandPhotos.supportFan.map((src, i) => (
            <span
              key={src}
              className={`absolute bottom-0 block h-full w-1/2 overflow-hidden rounded-[20px] sm:rounded-card ${fan[i]}`}
            >
              <Image
                src={src}
                alt=""
                fill
                sizes="(min-width: 640px) 160px, 112px"
                className="object-cover"
              />
            </span>
          ))}
        </div>
        <div className="flex flex-col items-center gap-6 text-center sm:gap-8">
          <h2
            id="home-support"
            className="font-display text-section font-semibold tracking-display text-balance text-ink sm:text-section-md lg:max-w-96"
          >
            {t("design.support.before")}{" "}
            <span className="font-accent font-semibold italic rtl:not-italic">
              {t("design.support.accent")}
            </span>
          </h2>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses("light", "sm:gap-6 sm:py-2 sm:ps-9 sm:pe-2 sm:text-xl", {
              arrow: true,
            })}
          >
            {t("supportCta")}
            <ButtonArrow tone={tone === "sky" ? "amber" : "dark"} />
          </a>
        </div>
        <Image
          src="/design/framer/doodle.svg"
          alt=""
          width={80}
          height={50}
          unoptimized
          aria-hidden="true"
          className="pointer-events-none absolute end-[-20px] top-[-18px] h-9 w-auto sm:top-10 sm:h-14 md:end-[-30px] lg:top-[-32px] xl:end-[-80px] xl:h-17"
        />
      </div>
    </section>
  );
  return wrapperClassName ? <div className={wrapperClassName}>{band}</div> : band;
}
