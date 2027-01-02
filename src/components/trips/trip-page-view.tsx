import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { SupportLink } from "@/components/checkout/support-line";
import { CompareToggle } from "@/components/compare/compare-toggle";
import { PriceEstimate, RatesNote } from "@/components/fx/display-currency";
import { buttonClasses } from "@/components/ui/button";
import {
  CheckIcon,
  ChevronEndIcon,
  ClockIcon,
  CrossCircleIcon,
  PeopleIcon,
  PinIcon,
  ShieldIcon,
} from "@/components/ui/icons";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { tripPageAddress, whatsAppSupportUrl } from "@/lib/bookings/support";
import { formatCardDate } from "@/lib/discovery/cards";
import { destinationName, tripText } from "@/lib/discovery/localized";
import { appOrigin } from "@/lib/site";
import {
  galleryOrder,
  hasMandatoryCosts,
  inclusionsWith,
  paragraphs,
  sortExtraCosts,
} from "@/lib/trips/content";
import { pricedAsCheapestDate } from "@/lib/departures/prices";
import { formatDepartureTime } from "@/lib/departures/time";
import { ADULT_AGE, audienceList, childrenAllowed } from "@/lib/trips/audience";
import { CANCELLATION_RULES, costName, extraCostMessage, priceView } from "@/lib/trips/display";
import { durationMessage, formatEgp } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import type { TripPage } from "@/lib/trips/queries";
import { boxDay, type PhotoBox } from "@/lib/trips/standard/lists";
import type { ExtraCost } from "@/lib/trips/schemas";
import { BookingWidget } from "./booking-widget";
import type { PickerDeparture } from "./departure-picker";
import { Itinerary } from "./itinerary";
import { SectionHeading } from "./section-heading";
import { SectionTabs } from "./section-tabs";
import { loadPriceRates } from "@/lib/fx/display";
import { StandardSections } from "./standard-sections";
import { type GalleryItemView, TripGallery } from "./trip-gallery";

// The public trip page (spec 0003 AC-11, AC-12; layout per docs/design/README.md; gallery first and
// no seat counts from spec 0019 AC-5, AC-7, AC-8). Rendered for
// tourists by /trips/<slug> and for admins by the preview page, which passes `preview` so empty
// fields show a "Missing" placeholder. Trip content is English: every content block is marked
// lang="en" dir="auto" so it reads correctly inside Arabic pages. No agency contact ever appears.
// Spec 0031: a trip published from the standard form shows `StandardSections`, written in both
// languages; a trip from before the form keeps the sections below until its agency moves it.

const CONTENT = { lang: "en", dir: "auto" } as const;
const GALLERY_ID = "trip-gallery";

type MissingField = "summary" | "description" | "price" | "duration" | "pickupArea" | "photo";

function Chip({ children }: { children: ReactNode }) {
  return (
    <li className="inline-flex items-center gap-1.5 rounded-control border border-ink-muted/30 bg-surface px-2.5 py-1 text-small text-ink-muted">
      {children}
    </li>
  );
}

export async function TripPageView({
  trip,
  locale,
  departures,
  preview = false,
  checkout = null,
  reviews = null,
}: {
  trip: TripPage;
  locale: AppLocale;
  /** Spec 0004 AC-7: bookable departures with available seats, read from the database. */
  departures: PickerDeparture[];
  preview?: boolean;
  /** Spec 0004 AC-11: the Turnstile site key while booking is open (never in the admin preview). */
  checkout?: { siteKey: string } | null;
  /** Spec 0022 AC-6: the Reviews section's body while reviews are on (never in the admin preview). */
  reviews?: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "trip" });
  // Spec 0018 AC-12: the Arabic title, summary, description, and destination name on Arabic pages
  // where set, each marked with the language of the text it shows.
  const text = tripText(trip, locale);
  const place = destinationName(trip.destination, locale);
  const titleProps = { lang: text.title.lang, dir: "auto" } as const;
  const placeProps = { lang: place.lang, dir: "auto" } as const;
  // Spec 0010 AC-1: our WhatsApp, prefilled with this trip's title and public address. Never in the
  // admin preview (a draft's address is not public); without a number, the "coming soon" line.
  const supportUrl = preview
    ? null
    : whatsAppSupportUrl(
        process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
        t("supportMessage", {
          title: text.title.text,
          url: tripPageAddress(appOrigin(), trip.slug, locale),
        }),
      );
  const hours = platform.freeCancellationHoursBeforeDeparture;

  const missing = (field: MissingField) =>
    preview ? (
      <p className="rounded-field border border-dashed border-danger/50 bg-danger/5 px-3 py-2 text-small font-semibold text-danger">
        {t("missing.label", { field: t(`missing.${field}`) })}
      </p>
    ) : null;

  const useArabicName = locale === "ar" && trip.agency.name_ar !== null;
  const agencyName = useArabicName ? trip.agency.name_ar! : trip.agency.name;
  const agencyLang = useArabicName ? "ar" : "en";

  const standard = trip.page?.[locale] ?? null;

  // Gallery: cover first, then everything else in order (AC-12).
  let videoNumber = 0;
  let extraPhotos = 0;
  const photoAlt = (item: { slot: PhotoBox | null; caption: string | null }, number: number) => {
    if (!standard || !item.slot) {
      return item.caption ?? t("gallery.photoAlt", { title: text.title.text, number });
    }
    const alt = standard.photos[item.slot] ?? text.title.text;
    return item.slot === "more" ? t("standard.photoMore", { alt, number: ++extraPhotos }) : alt;
  };
  const gallery: GalleryItemView[] = galleryOrder(trip.media).map((item) => ({
    id: item.id,
    kind: item.kind,
    src: mediaUrl(item.storage_path),
    posterSrc: item.poster_path ? mediaUrl(item.poster_path) : null,
    width: item.width,
    height: item.height,
    alt:
      item.kind === "photo"
        ? photoAlt(item, item.photoNumber ?? 1)
        : t("gallery.videoLabel", { number: ++videoNumber }),
  }));

  // Spec 0040: a plan of days shows each day's photos under that day too.
  const dayPhotos: Record<number, { src: string; alt: string; width: number; height: number }[]> =
    {};
  for (const item of gallery) {
    const slot = trip.media.find((media) => media.id === item.id)?.slot ?? null;
    const day = boxDay(slot);
    if (day === null || item.kind !== "photo") continue;
    (dayPhotos[day] ??= []).push({
      src: item.src,
      alt: item.alt,
      width: item.width,
      height: item.height,
    });
  }

  const nextDeparture = departures[0] ?? null;
  // Owner 2026-12-21: the departure time is each date's own time (Egypt time), never typed twice.
  // A trip from the standard form leaves at one time, so it has one before its first date too.
  const planned = standard?.plan[0]?.time;
  const departureTimes =
    departures.length === 0 && planned
      ? [planned]
      : [
          ...new Set(
            departures.map((departure) => formatDepartureTime(departure.departsAt, locale)),
          ),
        ].sort();
  const audience = audienceList(trip.audience);
  const ageChip =
    trip.min_age === null
      ? null
      : trip.min_age >= ADULT_AGE
        ? t("audience.adultsOnly", { age: trip.min_age })
        : t("audience.minAge", { age: trip.min_age });
  const tCard = await getTranslations({ locale, namespace: "discovery.card" });

  const duration = durationMessage(trip, locale);
  const durationText = duration
    ? duration.key === "hours"
      ? t("duration.hours", duration.values)
      : t("duration.daysNights", duration.values)
    : null;
  const timesText =
    departureTimes.length > 0
      ? t.rich("pickup.times", {
          times: departureTimes.join(" · "),
          clock: (chunks) => <span dir="ltr">{chunks}</span>,
        })
      : t("pickup.timeNote");
  const included = inclusionsWith(trip, "included");
  const notIncluded = inclusionsWith(trip, "not_included");
  const costs = sortExtraCosts(trip.extra_costs);
  const feesLine = hasMandatoryCosts(trip.extra_costs);
  // Spec 0035: activities every traveler has are paid with the booking; the price block says so, so the
  // price shown is never less than what every booking pays (rule 2).
  const requiredLine = standard?.addOns?.some((addOn) => addOn.required) ?? false;
  // Spec 0004 AC-8: with a child price the adult price reads "per adult" and the child line follows.
  // Shared with the comparison page (spec 0008 AC-5).
  // Spec 0024 AC-6: the lowest open date's prices, with "From" while open dates' prices differ;
  // with no open date, the trip's own.
  const priced = pricedAsCheapestDate(trip, departures);
  const fromPrice = priced.from;
  const { price, child: childPrice, perUnitKey } = priceView(priced.trip, locale);
  const perUnit = t(perUnitKey);
  // Spec 0005 AC-21: the display currency estimate under the adult price, never in the admin preview.
  // Drawn in the browser from the visitor's choice (`display-currency.tsx`), so the page can be cached.
  const estimatePiasters = preview ? null : priced.trip.price_per_person_piasters;
  const fromLabel = fromPrice ? (
    <span className="pb-1.5 text-small text-ink-muted">{t("price.from")}</span>
  ) : null;

  const costAmount = (cost: ExtraCost) => {
    const message = extraCostMessage(cost, locale);
    return message.key === "extraCosts.varies" ? t(message.key) : t(message.key, message.values);
  };

  // Owner (2026-12-10, second and third rounds): no price card and no price block in the booking
  // card. On phones these lines sit under the title as plain text; from lg the booking card's
  // travelers rows carry the price per person and the mandatory fees sit under its total.
  const priceBlock = () => (
    <div className="flex flex-col gap-1">
      <p className="text-body text-ink-muted">
        {childPrice ? t("price.labelSplit") : t("price.label")}
      </p>
      {price ? (
        <p className="flex flex-wrap items-end gap-x-1">
          {fromLabel}
          <span
            className="font-display text-section font-semibold tracking-display text-ink"
            dir="ltr"
          >
            {price}
          </span>
          <span className="pb-1.5 text-small text-ink-muted">{perUnit}</span>
        </p>
      ) : (
        (missing("price") ?? <p className="text-body text-ink-muted">{t("price.missing")}</p>)
      )}
      <PriceEstimate piasters={estimatePiasters} className="text-body text-ink-muted" />
      {price && childPrice && (
        <p className="text-body text-ink" dir="auto">
          {t("price.childLine", childPrice)}
        </p>
      )}
      {feesLine && (
        <a
          href="#extra-costs"
          className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("price.mandatoryFees")}
        </a>
      )}
      {requiredLine && (
        <a
          href="#extra-costs"
          className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("price.requiredAddOns")}
        </a>
      )}
    </div>
  );

  const itinerary = (
    <Itinerary
      steps={trip.itinerary}
      dayLabel={(day) => t("itinerary.day", { day })}
      emptyLabel={t("itinerary.empty")}
      optional={{
        lang: locale,
        badge: t("itinerary.optional"),
        price: (amount) => t("itinerary.optionalPrice", { amount: formatEgp(amount, locale) }),
      }}
    />
  );

  const tabs = [
    { id: "overview", label: t("sections.overview") },
    ...(standard
      ? [
          { id: "plan", label: t("standard.plan") },
          { id: "details", label: t("standard.included") },
          { id: "prepare", label: t("standard.prepare") },
        ]
      : [
          { id: "details", label: t("sections.details") },
          { id: "expect", label: t("sections.expect") },
        ]),
    { id: "agency", label: t("sections.agency") },
    ...(reviews ? [{ id: "reviews", label: t("sections.reviews") }] : []),
  ];

  return (
    <article className="bg-surface pb-28 has-[[data-compare-row]]:pb-44 lg:pb-16 lg:has-[[data-compare-row]]:pb-16">
      <SectionTabs sections={tabs} watchId={GALLERY_ID} label={t("sections.tabsLabel")} />

      {/* Spec 0019 AC-7 (owner 2026-12-10, "like the old version"): every photo and video in the
          collage at the top (a swipe carousel on phones), its first tile the page's only preload;
          then the place, breadcrumb, title, and agency on white. Owner's second round: the title
          opens the main column, so the sticky booking card starts right beside it. */}
      <div className="mx-auto max-w-[91.25rem] px-2.5 pt-2.5 md:px-7.5 lg:pt-6">
        <section
          id={GALLERY_ID}
          aria-label={t("galleryTitle")}
          className="overflow-hidden rounded-card lg:overflow-visible"
        >
          <TripGallery items={gallery} title={text.title.text} emptyNote={missing("photo")} />
        </section>
      </div>

      <div className="mx-auto max-w-[91.25rem] px-5 pt-6 md:px-7.5 lg:pt-10">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_31.25rem] lg:items-start lg:gap-20">
          <div className="flex min-w-0 flex-col gap-12 lg:gap-17.5">
            {/* Round 4 AC-17: the first screen facts sit beside the sticky booking card on desktop. */}
            <div>
              <div className="max-w-225">
                <p className="mb-4 flex flex-wrap gap-2.5">
                  <span
                    {...placeProps}
                    className="rounded-pill bg-sky px-3 pt-1 pb-0.75 text-small leading-tight text-ink"
                  >
                    {place.text}
                  </span>
                </p>
                <nav aria-label={t("breadcrumb.label")} className="mb-3 hidden lg:block">
                  <ol className="flex flex-wrap items-center gap-1.5 text-small text-ink-muted">
                    <li>
                      <Link
                        href="/"
                        className="rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {t("breadcrumb.home")}
                      </Link>
                    </li>
                    <li aria-hidden="true">
                      <ChevronEndIcon className="size-4" />
                    </li>
                    <li {...placeProps}>
                      <Link
                        href={`/destinations/${trip.destination.slug}`}
                        className="rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {place.text}
                      </Link>
                    </li>
                    <li aria-hidden="true">
                      <ChevronEndIcon className="size-4" />
                    </li>
                    <li aria-current="page" className="max-w-md truncate" {...titleProps}>
                      {text.title.text}
                    </li>
                  </ol>
                </nav>
                <h1
                  id="overview"
                  className="scroll-mt-20 font-display text-section font-semibold tracking-display text-balance text-ink md:text-section-md xl:text-section-xl"
                  {...titleProps}
                >
                  {text.title.text}
                </h1>
                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-ink-muted md:text-lead">
                  <span className="inline-flex items-center gap-1.5">
                    <PinIcon className="size-4" />
                    <span {...placeProps}>{place.text}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.rich("metaBy", {
                        name: agencyName,
                        agency: (chunks) => (
                          <span lang={agencyLang} dir="auto">
                            {chunks}
                          </span>
                        ),
                      })}
                    </span>
                  </span>
                </p>
                {preview && (!durationText || !trip.pickup_area) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!durationText && missing("duration")}
                    {!trip.pickup_area && missing("pickupArea")}
                  </div>
                )}
              </div>

              {/* Phones: the prices under the title, plain (owner's second round: no price card);
                  from lg the booking card's travelers rows carry them (third round). */}
              <div className="mt-6 flex flex-col gap-3 lg:hidden">
                {priceBlock()}
                {estimatePiasters !== null && <RatesNote />}
              </div>

              {/* Round 4 AC-17: the next date, and Compare out of the booking path. Spec 0019 AC-5
                  (owner 2026-12-10): never a seat count. */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 lg:mt-6">
                {nextDeparture ? (
                  <p className="text-small text-ink-muted">
                    {tCard("nextDate", { date: formatCardDate(nextDeparture.departsAt, locale) })}
                  </p>
                ) : (
                  <span />
                )}
                {/* The compare bar keeps the English title it stores in the browser, shared by
                    both languages (spec 0018 follow up); the compare page itself is localized. */}
                {!preview && (
                  <CompareToggle
                    slug={trip.slug}
                    title={trip.title}
                    tripId={trip.id}
                    source="trip_page"
                  />
                )}
              </div>
              <ul aria-label={t("chips.label")} className="mt-5 flex flex-wrap gap-2.5">
                {durationText && (
                  <Chip>
                    <ClockIcon className="size-4" />
                    {durationText}
                  </Chip>
                )}
                {standard?.people && (
                  <Chip>
                    <PeopleIcon className="size-4" />
                    {standard.people}
                  </Chip>
                )}
                {!standard && trip.pickup_area && (
                  <Chip>
                    <PinIcon className="size-4" />
                    <span>
                      {t.rich("chips.pickup", {
                        name: trip.pickup_area,
                        area: (chunks) => <span {...CONTENT}>{chunks}</span>,
                      })}
                    </span>
                  </Chip>
                )}
                <Chip>
                  <ShieldIcon className="size-4" />
                  {t("chips.freeCancellation", { hours })}
                </Chip>
                {/* Owner 2026-12-21: who the trip suits and the youngest age allowed. */}
                {ageChip && (
                  <Chip>
                    <PeopleIcon className="size-4" />
                    {ageChip}
                  </Chip>
                )}
                {audience.map((value) => (
                  <Chip key={value}>
                    <PeopleIcon className="size-4" />
                    <span>
                      <span className="sr-only">{t("audience.label")} </span>
                      {t(`audience.${value}`)}
                    </span>
                  </Chip>
                ))}
                {(standard ? [] : included).map((key) => (
                  <Chip key={key}>
                    <CheckIcon className="size-4 text-success" />
                    {t(`inclusion.${key}`)}
                  </Chip>
                ))}
              </ul>
              {text.summary ? (
                <p
                  className="mt-6 max-w-196 text-lead text-ink-muted lg:mt-8"
                  lang={text.summary.lang}
                  dir="auto"
                >
                  {text.summary.text}
                </p>
              ) : (
                <div className="mt-6">{missing("summary")}</div>
              )}
            </div>

            {standard ? (
              <StandardSections
                page={standard}
                mapUrl={trip.meeting_point_map_url}
                times={timesText}
                rates={await loadPriceRates()}
                locale={locale}
                dayPhotos={dayPhotos}
              />
            ) : (
              <>
                {/* Spec 0025: the agency's highlighted notes, in its order. */}
                {trip.notes.length > 0 && (
                  <section
                    aria-labelledby="notes-title"
                    className="rounded-card bg-butter p-5 md:p-6"
                  >
                    <h2 id="notes-title" className="font-display text-lead font-semibold text-ink">
                      {t("notes.title")}
                    </h2>
                    <ul className="mt-3 flex list-disc flex-col gap-2 ps-5 text-body text-ink">
                      {trip.notes.map((note, index) => (
                        <li key={index} lang="en" dir="auto">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section aria-labelledby="itinerary-title" className="flex flex-col gap-5">
                  <SectionHeading id="itinerary-title">{t("sections.itinerary")}</SectionHeading>
                  {itinerary}
                </section>

                <section
                  id="details"
                  aria-labelledby="included-title"
                  className="scroll-mt-20 grid gap-8 md:grid-cols-2"
                >
                  <div className="flex flex-col gap-4">
                    <SectionHeading id="included-title">{t("sections.included")}</SectionHeading>
                    {included.length + trip.included_other.length === 0 ? (
                      <p className="text-body text-ink-muted">{t("lists.includedEmpty")}</p>
                    ) : (
                      <ul className="flex flex-col gap-2.5">
                        {included.map((key) => (
                          <li key={key} className="flex items-start gap-3 text-body text-ink">
                            <CheckIcon className="mt-0.5 size-5 text-success" />
                            {t(`inclusion.${key}`)}
                          </li>
                        ))}
                        {trip.included_other.map((item, index) => (
                          <li
                            key={`other-${index}`}
                            className="flex items-start gap-3 text-body text-ink"
                          >
                            <CheckIcon className="mt-0.5 size-5 text-success" />
                            <span {...CONTENT}>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex flex-col gap-4">
                    <SectionHeading>{t("sections.notIncluded")}</SectionHeading>
                    {notIncluded.length + trip.not_included_other.length === 0 ? (
                      <p className="text-body text-ink-muted">{t("lists.notIncludedEmpty")}</p>
                    ) : (
                      <ul className="flex flex-col gap-2.5">
                        {notIncluded.map((key) => (
                          <li key={key} className="flex items-start gap-3 text-body text-ink">
                            <CrossCircleIcon className="mt-0.5 size-5 text-ink-muted" />
                            {t(`inclusion.${key}`)}
                          </li>
                        ))}
                        {trip.not_included_other.map((item, index) => (
                          <li
                            key={`other-${index}`}
                            className="flex items-start gap-3 text-body text-ink"
                          >
                            <CrossCircleIcon className="mt-0.5 size-5 text-ink-muted" />
                            <span {...CONTENT}>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>

                <section
                  id="extra-costs"
                  aria-labelledby="extra-costs-title"
                  className="scroll-mt-20 flex flex-col gap-4"
                >
                  <SectionHeading id="extra-costs-title">{t("sections.extraCosts")}</SectionHeading>
                  {trip.extra_costs.length === 0 ? (
                    <p className="text-body text-ink-muted">{t("extraCosts.none")}</p>
                  ) : (
                    <>
                      <p className="text-small text-ink-muted">{t("extraCosts.intro")}</p>
                      {(
                        [
                          ["mandatory", costs.mandatory],
                          ["optional", costs.optional],
                        ] as const
                      ).map(([group, list]) =>
                        list.length === 0 ? null : (
                          <div key={group} className="flex flex-col gap-2">
                            <h3 className="text-body font-semibold text-ink">
                              {t(`extraCosts.${group}`)}
                            </h3>
                            <ul className="divide-y divide-ink-muted/15 rounded-card border border-ink-muted/20">
                              {list.map((cost, index) => (
                                <li
                                  key={index}
                                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3"
                                >
                                  <div className="flex flex-col">
                                    <span
                                      className="text-body text-ink"
                                      {...costName(cost, locale)}
                                    />
                                    <span className="text-small text-ink-muted">
                                      {t("extraCosts.paidOnSite")}
                                    </span>
                                  </div>
                                  <span className="text-body font-semibold text-ink">
                                    {costAmount(cost)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ),
                      )}
                    </>
                  )}
                </section>

                {/* Owner 2026-12-21: where the trip starts, how travelers get there and move around,
                the meeting point with its Google Maps link, and the departure time. */}
                <section aria-labelledby="pickup-title" className="flex flex-col gap-4">
                  <SectionHeading id="pickup-title">{t("sections.pickup")}</SectionHeading>
                  <dl className="flex flex-col gap-4 rounded-card bg-muted p-5">
                    {trip.departure_location && (
                      <div className="flex items-start gap-3">
                        <PinIcon className="mt-0.5 size-5 text-primary" />
                        <div>
                          <dt className="text-small text-ink-muted">
                            {t("pickup.departureLocation")}
                          </dt>
                          <dd className="text-body font-semibold text-ink" {...CONTENT}>
                            {trip.departure_location}
                          </dd>
                        </div>
                      </div>
                    )}
                    {trip.transport_to_destination && (
                      <div className="flex items-start gap-3">
                        <ChevronEndIcon className="mt-0.5 size-5 text-primary" />
                        <div>
                          <dt className="text-small text-ink-muted">
                            {trip.departure_location
                              ? t("pickup.transportFrom", { place: trip.departure_location })
                              : t("pickup.transportTo")}
                          </dt>
                          <dd className="text-body whitespace-pre-line text-ink" {...CONTENT}>
                            {trip.transport_to_destination}
                          </dd>
                        </div>
                      </div>
                    )}
                    {trip.transport_at_destination && (
                      <div className="flex items-start gap-3">
                        <ChevronEndIcon className="mt-0.5 size-5 text-primary" />
                        <div>
                          <dt className="text-small text-ink-muted">
                            {t("pickup.transportAt", { place: place.text })}
                          </dt>
                          <dd className="text-body whitespace-pre-line text-ink" {...CONTENT}>
                            {trip.transport_at_destination}
                          </dd>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-3">
                      <PinIcon className="mt-0.5 size-5 text-primary" />
                      <div className="flex flex-col gap-1">
                        <dt className="text-small text-ink-muted">{t("pickup.area")}</dt>
                        <dd className="text-body font-semibold text-ink">
                          {trip.pickup_area ? (
                            <span {...CONTENT}>{trip.pickup_area}</span>
                          ) : (
                            missing("pickupArea")
                          )}
                        </dd>
                        {trip.meeting_point_map_url && (
                          <dd>
                            <a
                              href={trip.meeting_point_map_url}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                              {t("pickup.map")}
                              <span className="sr-only"> {t("pickup.mapNewTab")}</span>
                            </a>
                          </dd>
                        )}
                      </div>
                    </div>
                    {trip.pickup_instructions && (
                      <div className="flex items-start gap-3">
                        <ChevronEndIcon className="mt-0.5 size-5 text-primary" />
                        <div>
                          <dt className="text-small text-ink-muted">{t("pickup.instructions")}</dt>
                          <dd className="text-body whitespace-pre-line text-ink" {...CONTENT}>
                            {trip.pickup_instructions}
                          </dd>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-3">
                      <ClockIcon className="mt-0.5 size-5 text-primary" />
                      <div>
                        <dt className="text-small text-ink-muted">{t("pickup.timeLabel")}</dt>
                        <dd className="text-body text-ink">{timesText}</dd>
                      </div>
                    </div>
                  </dl>
                </section>
              </>
            )}

            <section aria-labelledby="cancellation-title" className="flex flex-col gap-4">
              <SectionHeading id="cancellation-title">{t("sections.cancellation")}</SectionHeading>
              <ul className="flex flex-col gap-2.5">
                {CANCELLATION_RULES.map((rule) => (
                  <li key={rule} className="flex items-start gap-3 text-body text-ink">
                    <ShieldIcon className="mt-0.5 size-5 text-primary" />
                    {t(`cancellation.${rule}`, { hours })}
                  </li>
                ))}
              </ul>
            </section>

            {!standard && (
              <section
                id="expect"
                aria-labelledby="expect-title"
                className="scroll-mt-20 flex flex-col gap-4"
              >
                <SectionHeading id="expect-title">{t("sections.expect")}</SectionHeading>
                {text.description ? (
                  <div
                    className="flex max-w-prose flex-col gap-4 text-body text-ink"
                    lang={text.description.lang}
                    dir="auto"
                  >
                    {paragraphs(text.description.text).map((paragraph, index) => (
                      <p key={index} className="whitespace-pre-line">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                ) : (
                  missing("description")
                )}
              </section>
            )}

            <section
              id="agency"
              aria-labelledby="agency-title"
              className="scroll-mt-20 flex flex-col gap-4"
            >
              <SectionHeading id="agency-title">{t("agency.title")}</SectionHeading>
              {/* Spec 0006 AC-6 (spec 0003 AC-21): logo, name, area, years operating, and a link to
                  the agency's page. Only "View agency" is a link, so the Verified Provider mark and its
                  explanation control sit beside the name (slice 08b, AC-18). Never a contact detail. */}
              <div className="flex flex-wrap items-center gap-4 rounded-card bg-muted p-5">
                <AgencyLogo name={agencyName} logoPath={trip.agency.logo_path} size="md" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="text-small text-ink-muted">{t("agency.operatedBy")}</p>
                  <p className="text-body font-semibold text-ink" lang={agencyLang} dir="auto">
                    {agencyName}
                  </p>
                  {trip.agency.verified_at && <VerifiedBadge locale={locale} withInfo />}
                  {(trip.agency.office_area || trip.agency.founded_year !== null) && (
                    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-small text-ink-muted">
                      {trip.agency.office_area && (
                        <span className="inline-flex items-center gap-1">
                          <PinIcon className="size-4 shrink-0" />
                          <span {...CONTENT}>{trip.agency.office_area}</span>
                        </span>
                      )}
                      {trip.agency.founded_year !== null && (
                        <span>
                          {t("agency.operatingSince", { year: String(trip.agency.founded_year) })}
                        </span>
                      )}
                    </p>
                  )}
                </div>
                <Link
                  href={`/agencies/${trip.agency.slug}`}
                  aria-label={t("agency.viewProfileLabel", { name: agencyName })}
                  className={buttonClasses("secondary", "shrink-0")}
                >
                  {t("agency.viewProfile")}
                  <ChevronEndIcon className="size-4" />
                </Link>
              </div>
            </section>

            {reviews && (
              <section
                id="reviews"
                aria-labelledby="reviews-title"
                className="scroll-mt-20 flex flex-col gap-5"
              >
                <SectionHeading id="reviews-title">{t("sections.reviews")}</SectionHeading>
                {reviews}
              </section>
            )}

            {/* Round 4 AC-20: the help block shows only with a support number (no "coming soon"). */}
            {supportUrl && (
              <div className="rounded-card bg-muted px-5 py-2 lg:hidden">
                <SupportLink href={supportUrl} label={t("supportContact")} />
              </div>
            )}
          </div>

          {/* Round 4 AC-14: the sticky card IS the booking widget from lg; on phones only the fixed
              bar and the sheet render from here. */}
          <aside
            aria-label={t("sections.tripDetails")}
            className="lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto lg:rounded-card lg:bg-muted"
          >
            <BookingWidget
              locale={locale}
              preview={preview}
              picker={{
                tripId: trip.id,
                initialDepartures: departures,
                adultPiasters: trip.price_per_person_piasters,
                childPiasters:
                  trip.child_max_age === null ? null : trip.child_price_per_person_piasters,
                childMaxAge: childPrice ? trip.child_max_age : null,
                minAge: trip.min_age,
                childrenAllowed: childrenAllowed(
                  trip.min_age,
                  childPrice ? trip.child_max_age : null,
                ),
                fees: costs.mandatory.map((cost) => ({
                  label: costName(cost, locale).children,
                  amount: costAmount(cost),
                })),
                checkout: preview ? null : checkout,
              }}
              priceSlot={
                <>
                  {price ? (
                    <p className="flex flex-wrap items-baseline gap-x-1.5">
                      {fromPrice && (
                        <span className="text-small text-ink-muted">{t("price.from")}</span>
                      )}
                      <span className="text-body font-bold text-ink" dir="ltr">
                        {price}
                      </span>
                      <span className="text-small text-ink-muted">{perUnit}</span>
                    </p>
                  ) : (
                    <p className="text-small text-ink-muted">{t("price.missing")}</p>
                  )}
                  <PriceEstimate piasters={estimatePiasters} />
                  {feesLine && (
                    <a
                      href="#extra-costs"
                      className="relative w-fit text-small font-semibold text-primary underline underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {t("price.mandatoryFees")}
                    </a>
                  )}
                  {requiredLine && (
                    <a
                      href="#extra-costs"
                      className="relative w-fit text-small font-semibold text-primary underline underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {t("price.requiredAddOns")}
                    </a>
                  )}
                </>
              }
            />
            {supportUrl && (
              <div className="hidden flex-col gap-3 border-t border-dashed border-ink/30 p-5 lg:flex">
                <p className="font-display text-lead font-semibold text-ink">{t("helpTitle")}</p>
                <SupportLink href={supportUrl} label={t("supportContact")} />
              </div>
            )}
          </aside>
        </div>
      </div>
    </article>
  );
}
