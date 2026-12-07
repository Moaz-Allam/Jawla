import { RatesNote } from "@/components/fx/price-estimate";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { OvalSlider } from "@/components/public/oval-slider";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { ArrowEndIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { standIn } from "@/config/stand-in-media";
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

// The home page sections (spec 0005 AC-9 to AC-12; order from spec 0013 round 4, AC-21): hero with
// search, featured trips, destinations, how booking works with the trust facts, support. Every number
// comes from platform settings; no claim about comparison, and verification only as the per agency
// mark that the database keeps (spec 0006 slice 08b, rule 2). Look (spec 0013 AC-6): display headings
// with one accent word, oval destination tiles, a dark steps band, a support band. Sections fade up as
// they enter (`data-fade`, CSS only, off under reduced motion).

/**
 * AC-9, spec 0013: the reference's hero (its export), at most about 70% of the screen (round 4, AC-21,
 * so the first trips show sooner): ink ground, a 700px centred column with
 * the butter label, the 90 / 60 / 44px title, the 20px line, and the 560px white search pill with
 * its 50px dark button; the photo (the admin's, else the stand-in) under the reference's overlay
 * (darker at the top here so white text stays readable), and three clouds melting into the page.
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
      className="relative isolate z-1 flex min-h-[70svh] w-full flex-col items-center justify-center bg-ink pt-28 pb-60 md:pt-36 md:pb-80 xl:pb-96"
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
        <span className="absolute start-[-150px] bottom-[-180px] w-125 md:bottom-[-270px] md:w-150 xl:bottom-[-380px] xl:w-245">
          <Image
            src={standIn.clouds[0]!}
            alt=""
            width={980}
            height={637}
            className="h-auto w-full"
          />
        </span>
        <span className="absolute inset-x-0 bottom-[-170px] mx-auto w-125 md:bottom-[-260px] md:w-200 xl:bottom-[-380px] xl:w-250">
          <Image
            src={standIn.clouds[1]!}
            alt=""
            width={1000}
            height={533}
            className="h-auto w-full"
          />
        </span>
        <span className="absolute end-[-220px] bottom-[-110px] w-125 md:bottom-[-140px] md:w-150 xl:bottom-[-250px] xl:w-225">
          <Image
            src={standIn.clouds[1]!}
            alt=""
            width={900}
            height={480}
            className="h-auto w-full"
          />
        </span>
        <span className="absolute inset-x-[-70px] bottom-[-150px] h-50 bg-bg blur-[15px]" />
      </div>
      {/* Owner 2026-12-05: wide enough on desktop that the title takes two lines, not four. */}
      <div className="relative z-3 flex w-full max-w-360 flex-col items-center gap-1.5 px-5 text-center text-surface md:gap-2.5 md:px-7.5">
        {/* Owner 2026-12-07: transparent over the photo (no blur: ui-rules bans glassmorphism). */}
        <Eyebrow tone="dark">{t("design.heroEyebrow")}</Eyebrow>
        <DisplayHeading
          as="h1"
          id="home-title"
          size="display"
          reveal
          parts={{
            before: t("design.hero.before"),
            accent: t("design.hero.accent"),
            after: t("design.hero.after"),
          }}
        />
        <p className="text-body text-balance md:text-lead">{t("supporting")}</p>
        <form
          action={localePath(locale, "/trips")}
          method="get"
          role="search"
          className="mt-5 flex w-full max-w-140 items-center justify-between gap-2 rounded-pill bg-surface p-1 ps-6 md:mt-7.5"
        >
          <label htmlFor="home-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <input
            id="home-search"
            type="search"
            name="q"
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
 * AC-11: destinations with trips, as the reference's categories slideshow (spec 0013, values from its
 * export): 180 / 120 / 80px top padding, two stamps, a 570px title block, a 1071px slider of 350 x 510
 * ovals (280 / 250 on smaller screens) with white edge fades and dots, and "View all destinations".
 * The image is decorative (the name is text under it); a destination without a photo gets a stand-in.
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

  const items = destinations.map((destination, index) => (
    <Link
      key={destination.id}
      href={`/destinations/${destination.slug}`}
      className="group flex w-62.5 flex-col items-center gap-2.5 rounded-card text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary md:w-70 xl:w-87.5 xl:gap-5"
    >
      <span className="relative block h-75 w-full overflow-hidden rounded-oval bg-muted md:h-90 xl:h-112.5">
        <Image
          src={
            destination.imagePath
              ? mediaUrl(destination.imagePath)
              : standIn.categories[index % standIn.categories.length]!
          }
          alt=""
          fill
          sizes="(min-width: 1280px) 350px, (min-width: 768px) 280px, 250px"
          className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
        />
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-10 mx-auto grid size-12.5 scale-80 place-items-center rounded-full bg-surface text-ink opacity-0 transition duration-300 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100"
        >
          <ArrowEndIcon className="size-4.5" />
        </span>
      </span>
      <span className="flex flex-col items-center gap-0.5">
        <span
          lang={destinationName(destination, locale).lang}
          dir="auto"
          className="font-display text-h3 font-semibold text-ink md:text-h3-md"
        >
          {destinationName(destination, locale).text}
        </span>
        <span className="text-small text-ink-muted">
          {t("tripCount", {
            count: destination.tripCount,
            number: formatNumber(destination.tripCount, locale),
          })}
        </span>
      </span>
    </Link>
  ));

  return (
    <section
      aria-labelledby="home-destinations"
      className="relative flex w-full flex-col items-center pt-20 pb-20 md:pt-30 md:pb-30 xl:pt-45 xl:pb-40"
    >
      {/* The reference's two stamps (stand-ins, decorative). */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute start-0 top-55 z-1 hidden aspect-[179/169] w-45 md:block xl:start-12.5 xl:top-27.5"
      >
        <Image src={standIn.stampLeft} alt="" fill sizes="180px" className="object-contain" />
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute end-5 top-12.5 z-1 hidden aspect-[153/185] w-30 md:block xl:end-25 xl:top-35"
      >
        <Image src={standIn.stampRight} alt="" fill sizes="120px" className="object-contain" />
      </span>
      <div className="relative z-3 flex w-full max-w-[91.25rem] flex-col items-center gap-7.5 px-5 md:gap-10 md:px-7.5">
        <div className="flex w-full max-w-[35.625rem] flex-col items-center gap-2.5 text-center md:gap-5">
          <Eyebrow>{t("design.destinationsEyebrow")}</Eyebrow>
          <DisplayHeading
            id="home-destinations"
            parts={{
              before: t("design.destinations.before"),
              accent: t("design.destinations.accent"),
            }}
          />
        </div>
        <OvalSlider
          items={items}
          label={t("design.destinationsList")}
          dotLabels={destinations.map((d) =>
            t("design.destinationsShow", { name: destinationName(d, locale).text }),
          )}
        />
        <Link href="/destinations" className={buttonClasses("dark", "", { arrow: true })}>
          {t("design.destinationsCta")}
          <ButtonArrow />
        </Link>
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
            <Eyebrow>{t("design.tripsEyebrow")}</Eyebrow>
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
          <RatesNote locale={locale} />
        </div>
      </div>
    </section>
  );
}

/**
 * AC-12, spec 0013: the reference's "Ready to plan?" card (its export): 630px, sky ground, 30px
 * corners, 10px padding; inside, a 20px panel with a dashed white line, the fan of three 90 x 130
 * photos, the 26px heading with its accent, and the white button with a pink arrow. Our WhatsApp
 * only when the number is set (round 4, AC-20).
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
  const fan = [
    "start-0 z-1 -rotate-6",
    "start-11.25 z-2 -translate-y-1",
    "start-22.5 z-1 rotate-6",
  ];

  const band = (
    <section
      aria-labelledby="home-support"
      className={`relative mt-5 w-full max-w-157.5 rounded-card p-2.5 ${tone === "sky" ? "bg-sky" : "bg-blush"}`}
    >
      <div className="relative flex flex-col items-start gap-7.5 rounded-[20px] border border-dashed border-surface p-5 md:flex-row md:items-center md:p-7.5">
        <div aria-hidden="true" className="relative h-32.5 w-45 shrink-0">
          {standIn.cta.map((src, i) => (
            <span
              key={src}
              className={`absolute bottom-0 block h-32.5 w-22.5 overflow-hidden rounded-[20px] ${fan[i]}`}
            >
              <Image src={src} alt="" fill sizes="90px" className="object-cover" />
            </span>
          ))}
        </div>
        <div className="flex flex-1 flex-col items-start gap-4">
          <h2
            id="home-support"
            className="max-w-[90%] font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md"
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
            className={buttonClasses("light", "", { arrow: true })}
          >
            {t("supportCta")}
            <ButtonArrow tone={tone === "sky" ? "blush" : "dark"} />
          </a>
        </div>
        <Image
          src="/design/framer/doodle.svg"
          alt=""
          width={80}
          height={50}
          unoptimized
          aria-hidden="true"
          className="pointer-events-none absolute end-[-20px] top-10 h-8.5 w-auto md:end-[-50px] md:h-10 xl:end-[-80px] xl:h-12.5"
        />
      </div>
    </section>
  );
  return wrapperClassName ? <div className={wrapperClassName}>{band}</div> : band;
}
