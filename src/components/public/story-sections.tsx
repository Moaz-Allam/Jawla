import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { PinIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { brandPhotos } from "@/config/brand-photos";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { AgencySpotlight, HomeNumbers } from "@/lib/discovery/home";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import type { PhotoCredit as PhotoCreditData } from "@/lib/discovery/listing";
import { Carousel } from "./carousel";
import { PhotoCredit } from "./photo-credit";
import { DisplayHeading, Eyebrow, type HeadingParts } from "./display-heading";

// Spec 0013 round 2: sections the reference repeats across its pages (page hero, numbers band,
// agencies spotlight, closing call to action). Every figure is counted from live data (rule 2);
// the owner's photos (src/config/brand-photos.ts) only fill decorative slots.

const SECTION = "mx-auto w-full max-w-page px-4 lg:px-8";

/**
 * The reference's inner page hero (its Tours, About, Contact, and Locations pages, read live): the
 * photo under a 70% ink overlay with a frame inset 10px at 30px corners, room at the top for the
 * header, a 1060px centred column, the white display title, and a muted line (max 600px). Spec 0013
 * round 4, AC-23: the one hero of every browse page, kept compact so the content starts sooner.
 */
export function PageHero({
  id,
  eyebrow,
  parts,
  intro,
  imageSrc,
  breadcrumb,
  credit,
  children,
}: {
  id: string;
  /** Spec 0026: the photo's credit, linked, in the hero's bottom corner. */
  credit?: PhotoCreditData | null;
  /** A `nav` above the eyebrow (the destination page, spec 0005 AC-18). */
  breadcrumb?: ReactNode;
  eyebrow?: string;
  parts: HeadingParts;
  intro?: string;
  /** A storage photo through `mediaUrl`, or one of `brandPhotos`; null shows plain deep blue. */
  imageSrc: string | null;
  children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="relative isolate flex w-full flex-col items-center bg-ink pt-20.5 md:pt-29.5"
    >
      <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden">
        {imageSrc && (
          <>
            <Image src={imageSrc} alt="" fill sizes="100vw" preload className="object-cover" />
            <div className="absolute inset-0 bg-ink/70" />
          </>
        )}
        <div className="absolute inset-2.5 rounded-card border border-surface/15" />
      </div>
      <div className="flex w-full max-w-265 flex-col items-center gap-5 px-5 pt-12 pb-14 text-center text-surface md:px-7.5 md:pt-16 md:pb-20 xl:pb-24">
        {breadcrumb}
        {eyebrow && <Eyebrow tone="dark">{eyebrow}</Eyebrow>}
        <DisplayHeading as="h1" id={id} size="display" tone="dark" reveal parts={parts} />
        {intro && <p className="max-w-150 text-body text-ink-faint md:text-lead">{intro}</p>}
        {children}
      </div>
      <PhotoCredit credit={credit ?? null} linked className="absolute end-5 bottom-4" />
    </section>
  );
}

/*
 * The reference's "Stats" section, rebuilt from its exported CSS (spec 0013): a full width butter
 * section (180 / 120 / 80px top padding); an Inter Display 700 counter at 190px (-3px) with a white
 * pill rotated 16deg on its corner; four 50px avatars at the reference's offsets; a 1700px dotted
 * world map; three Source Serif 600 italic figures (120 / 70 / 40px) with tinted pills rotated
 * -3, -3, 3deg at bottom 10px, end -40px; 75% dashed dividers; Stack Sans notes; and the photo row in
 * perspective(1200px) rotateY(-20deg), 350 x 400 cards, fading into white. Figures are live counts
 * (rule 2); the circles and photos are the owner's own Sinai photos (decorative). The row is
 * static (the reference animates it; spec 0013 AC-7 keeps marquees out).
 */
const PILL_TINTS = ["bg-blush", "bg-peach", "bg-sky"] as const;
const PILL_TILTS = ["-rotate-3", "-rotate-3", "rotate-3"] as const;
const AVATAR_SPOTS = [
  "-top-[30px] start-[80px]",
  "-bottom-[30px] start-[50px]",
  "top-[50px] end-[150px]",
  "-bottom-[30px] end-[90px]",
] as const;

export async function NumbersBand({
  locale,
  numbers,
}: {
  locale: AppLocale;
  numbers: HomeNumbers;
}) {
  if (numbers.trips === 0) return null;
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const hours = formatNumber(platform.freeCancellationHoursBeforeDeparture, locale);
  const stats = [
    {
      key: "agencies",
      value: formatNumber(numbers.agencies, locale),
      note: t("design.numberNotes.agencies"),
    },
    {
      key: "destinations",
      value: formatNumber(numbers.destinations, locale),
      note: t("design.numberNotes.destinations"),
    },
    { key: "cancel", value: hours, note: t("facts.cancelBody", { hours }) },
  ] as const;

  return (
    <section
      aria-labelledby="home-numbers"
      className="relative flex w-full flex-col items-center gap-12.5 overflow-clip bg-butter pt-20 pb-12.5 md:gap-25 md:pt-30 md:pb-17.5 xl:pt-45"
    >
      <h2 id="home-numbers" className="sr-only">
        {t("design.numbersTitle", { brand: brand.name[locale] })}
      </h2>
      <div className="relative z-2 flex w-full max-w-[91.25rem] flex-col items-center px-5 md:px-7.5">
        <dl className="flex w-full flex-col items-center gap-10 md:gap-30">
          <div className="relative flex w-full flex-col items-center gap-10 md:gap-15">
            <Eyebrow tone="surface">{t("design.numbersEyebrow")}</Eyebrow>
            {brandPhotos.dots.map((src, i) => (
              <span
                key={src}
                aria-hidden="true"
                className={`absolute z-1 hidden size-12.5 overflow-hidden rounded-full md:block ${AVATAR_SPOTS[i]}`}
              >
                <Image src={src} alt="" fill sizes="50px" className="object-cover" />
              </span>
            ))}
            <div className="relative flex flex-col-reverse items-center">
              <dt className="absolute -top-5 start-[70%] z-1 rotate-16 rounded-pill bg-surface px-5 py-2.5 text-body whitespace-nowrap text-ink shadow-float xl:top-2.5 xl:text-lead">
                {t("design.numberLabels.trips")}
              </dt>
              <dd className="font-display text-mega font-bold tracking-display text-ink md:text-mega-md xl:text-mega-xl">
                {formatNumber(numbers.trips, locale)}
              </dd>
            </div>
          </div>

          <div className="relative flex w-full justify-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-0 mx-auto aspect-[2.2738] w-[62.5rem] max-w-none opacity-50 md:-top-[70px] md:w-[106.25rem] md:opacity-100"
            >
              <Image
                src="/design/framer/world-map.png"
                alt=""
                fill
                sizes="1700px"
                className="object-contain"
              />
            </div>
            <div className="relative z-2 grid w-full max-w-75 grid-cols-1 gap-10 md:max-w-none md:grid-cols-3 md:gap-12.5 xl:gap-50">
              {stats.map((stat, i) => (
                <div
                  key={stat.key}
                  className="flex flex-col items-center gap-2.5 md:gap-4 xl:gap-5"
                >
                  <div className="relative flex flex-col-reverse items-center pb-5">
                    <dt
                      className={`absolute -end-10 bottom-0 z-1 rounded-pill px-3.5 py-2 text-small whitespace-nowrap text-ink md:bottom-[-5px] xl:bottom-2.5 ${PILL_TINTS[i]} ${PILL_TILTS[i]}`}
                    >
                      {t(`design.numberPills.${stat.key}`)}
                    </dt>
                    <dd className="font-accent text-section leading-none font-semibold tracking-display text-ink italic md:text-display-md xl:text-mega rtl:not-italic">
                      {stat.value}
                    </dd>
                  </div>
                  <span
                    aria-hidden="true"
                    className="h-px w-[65%] border-b border-dashed border-ink/50 md:w-3/4"
                  />
                  <dd className="w-full text-center text-small text-balance text-ink-muted md:text-body">
                    {stat.note}
                  </dd>
                </div>
              ))}
            </div>
          </div>
        </dl>
      </div>

      <ul
        aria-hidden="true"
        className="relative z-2 flex w-[150%] shrink-0 items-center gap-5 [transform:perspective(1200px)_rotateY(-20deg)] md:gap-7.5 rtl:[transform:perspective(1200px)_rotateY(20deg)]"
      >
        {brandPhotos.strip.map((src) => (
          <li
            key={src}
            className="relative h-60 w-52.5 shrink-0 overflow-hidden rounded-card md:h-100 md:w-87.5"
          >
            <Image src={src} alt="" fill sizes="350px" className="object-cover" />
          </li>
        ))}
      </ul>
      {/* The reference's fade from butter into the white page under the photo row. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-[-10px] -bottom-2.5 z-1 h-75 bg-linear-to-b from-butter to-bg"
      />
    </section>
  );
}

/**
 * The reference's peach "Top destinations this season" section (its export), used for agencies
 * (owner, 2026-11-30): full width peach, 270 / 240 / 110px top padding (room for the country band
 * that sits over it), the 570px title block, the dotted arc with agency logos on it, a 680 x 325
 * white card (photo with rounded inner corners, 26px name, 16px text, the black button), 50px white
 * arrow buttons, then a 600px line and the white pill with stacked logos. Verified agencies first,
 * then by trips; nothing is called "top rated" (no ratings exist, rule 2).
 */
export async function AgencySpotlightSection({
  locale,
  agencies,
  id = "home-agencies",
  eyebrow,
  parts,
  band,
}: {
  locale: AppLocale;
  agencies: readonly AgencySpotlight[];
  id?: string;
  /** Override the home wording (the About page). */
  eyebrow?: string;
  parts?: HeadingParts;
  /** The tilted band laid over the section's top (home). */
  band?: ReactNode;
}) {
  if (agencies.length === 0) return null;
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const dots = agencies.slice(0, 3);
  const dotSpots = [
    "start-1/2 top-[13.5rem] -ms-6",
    "start-[23%] top-[9rem]",
    "end-[23%] top-[9rem]",
  ];

  return (
    <section
      aria-labelledby={id}
      className={`relative flex w-full flex-col items-center bg-peach pb-20 md:pb-30 xl:pb-45 ${band ? "pt-27.5 md:pt-60 xl:pt-67.5" : "pt-20 md:pt-30 xl:pt-45"}`}
    >
      {band}
      <div className="relative z-3 flex w-full max-w-[91.25rem] flex-col items-center px-5 py-2.5 md:px-7.5">
        <div className="relative flex w-full flex-col items-center gap-10">
          <div className="relative z-2 flex w-full max-w-142.5 flex-col items-center gap-2.5 text-center md:gap-5">
            <Eyebrow>{eyebrow ?? t("design.agenciesEyebrow")}</Eyebrow>
            <DisplayHeading
              id={id}
              parts={
                parts ?? {
                  before: t("design.agencies.before"),
                  accent: t("design.agencies.accent"),
                  after: t("design.agencies.after"),
                }
              }
            />
          </div>

          <div className="relative w-full">
            {/* The reference's dotted arc with a dot per place; here, agency logos (decorative). */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-24 hidden h-64 md:block"
            >
              <svg
                viewBox="0 0 1000 260"
                preserveAspectRatio="none"
                className="absolute inset-0 size-full text-ink/40"
              >
                <path
                  d="M-20 0 Q500 460 1020 0"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="3 6"
                />
              </svg>
              {dots.map((agency, i) => (
                <span
                  key={agency.id}
                  className={`absolute overflow-hidden rounded-full ring-4 ring-surface ${dotSpots[i]}`}
                >
                  <AgencyLogo name={agency.name} logoPath={agency.logoPath} />
                </span>
              ))}
            </div>

            <div className="relative mx-auto max-w-285 md:pt-24">
              <Carousel
                count={agencies.length}
                prevLabel={t("design.agencyPrev")}
                nextLabel={t("design.agencyNext")}
              >
                {agencies.map((agency) => (
                  <li
                    key={agency.id}
                    className="flex w-full shrink-0 snap-center justify-center px-1"
                  >
                    <article className="grid w-full max-w-170 overflow-hidden rounded-card bg-surface text-start md:min-h-81.25 md:grid-cols-2 md:gap-7.5">
                      <div className="relative aspect-[1.8] overflow-hidden bg-secondary md:aspect-auto md:h-full md:rounded-e-card">
                        {agency.coverPath && (
                          <Image
                            src={mediaUrl(agency.coverPath)}
                            alt=""
                            fill
                            sizes="(min-width: 768px) 340px, 90vw"
                            className="object-cover"
                          />
                        )}
                      </div>
                      <div className="flex flex-col justify-between gap-5 px-5 pt-5 pb-7.5 md:ps-0 md:pe-7.5 md:pt-7.5 md:pb-10">
                        <div className="flex flex-col gap-5">
                          <div className="flex flex-col gap-1.5 md:gap-2.5">
                            <div className="flex items-center gap-3">
                              <AgencyLogo name={agency.name} logoPath={agency.logoPath} />
                              <h3
                                dir="auto"
                                className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md"
                              >
                                {agency.name}
                              </h3>
                            </div>
                            {agency.tagline && (
                              <p
                                lang="en"
                                dir="auto"
                                className="line-clamp-4 text-body text-balance text-ink-muted"
                              >
                                {agency.tagline}
                              </p>
                            )}
                          </div>
                          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-ink">
                            {agency.officeArea && (
                              <span className="inline-flex items-center gap-1.5">
                                <PinIcon className="size-4 text-ink-muted" />
                                <span lang="en" dir="auto">
                                  {agency.officeArea}
                                </span>
                              </span>
                            )}
                            <span>
                              {t("tripCount", {
                                count: agency.tripCount,
                                number: formatNumber(agency.tripCount, locale),
                              })}
                            </span>
                          </p>
                          {agency.verifiedAt && <VerifiedBadge locale={locale} />}
                        </div>
                        <Link
                          href={`/agencies/${agency.slug}`}
                          className={buttonClasses("dark", "self-start", {
                            arrow: true,
                          })}
                        >
                          {t("design.agencyCta")}
                          <ButtonArrow />
                        </Link>
                      </div>
                    </article>
                  </li>
                ))}
              </Carousel>
            </div>
          </div>

          <div className="flex w-full max-w-150 flex-col items-center gap-5 text-center">
            <p className="text-body text-balance text-ink-muted">
              {t("design.agenciesIntro", { brand: brand.name[locale] })}
            </p>
            <Link
              href="/agencies"
              className="inline-flex min-h-15 items-center gap-5 rounded-pill bg-surface py-1.25 ps-1.25 pe-7.5 text-lead font-semibold text-ink transition-colors hover:bg-butter focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="flex">
                {agencies.slice(0, 3).map((agency, i) => (
                  <span
                    key={agency.id}
                    className={`overflow-hidden rounded-full ring-2 ring-surface ${i ? "-ms-4" : ""}`}
                  >
                    <AgencyLogo name={agency.name} logoPath={agency.logoPath} />
                  </span>
                ))}
              </span>
              {t("allAgencies")}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A closing photo band with a heading, a line, and one or two actions. */
export function CtaBand({
  id,
  eyebrow,
  parts,
  body,
  imageSrc,
  children,
}: {
  id: string;
  eyebrow: string;
  parts: HeadingParts;
  body?: string;
  imageSrc: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} data-fade className={`${SECTION} pt-8 pb-16 lg:pb-25`}>
      <div className="relative isolate flex min-h-120 flex-col items-center justify-center gap-6 overflow-hidden rounded-card bg-primary px-6 py-16 text-center text-surface">
        <Image
          src={imageSrc}
          alt=""
          fill
          sizes="(min-width: 1200px) 1136px, 100vw"
          className="-z-10 object-cover"
        />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/70" />
        <Eyebrow tone="butter">{eyebrow}</Eyebrow>
        <DisplayHeading id={id} size="display" tone="dark" className="max-w-4xl" parts={parts} />
        {body && <p className="max-w-xl text-lead">{body}</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-3">{children}</div>
      </div>
    </section>
  );
}
