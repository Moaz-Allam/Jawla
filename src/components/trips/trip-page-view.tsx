import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { SupportLink } from "@/components/checkout/support-line";
import { CompareReserveRow } from "@/components/compare/compare-bar";
import { CompareToggle } from "@/components/compare/compare-toggle";
import { estimateText, RatesNote } from "@/components/fx/price-estimate";
import { buttonClasses } from "@/components/ui/button";
import {
  ChatIcon,
  CheckIcon,
  ChevronEndIcon,
  ClockIcon,
  CrossCircleIcon,
  PinIcon,
  ShieldIcon,
} from "@/components/ui/icons";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { tripPageAddress, whatsAppSupportUrl } from "@/lib/bookings/support";
import { appOrigin } from "@/lib/site";
import {
  galleryOrder,
  hasMandatoryCosts,
  inclusionsWith,
  paragraphs,
  sortExtraCosts,
} from "@/lib/trips/content";
import { CANCELLATION_RULES, extraCostMessage, priceView } from "@/lib/trips/display";
import { durationMessage } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import type { TripPage } from "@/lib/trips/queries";
import type { ExtraCost } from "@/lib/trips/schemas";
import { DeparturePicker, type PickerDeparture } from "./departure-picker";
import { Itinerary } from "./itinerary";
import { SectionTabs } from "./section-tabs";
import { type GalleryItemView, TripGallery } from "./trip-gallery";

// The public trip page (spec 0003 AC-11, AC-12; layout per docs/design/README.md). Rendered for
// tourists by /trips/<slug> and for admins by the preview page, which passes `preview` so empty
// fields show a "Missing" placeholder. Trip content is English: every content block is marked
// lang="en" dir="auto" so it reads correctly inside Arabic pages. No agency contact ever appears.

const CONTENT = { lang: "en", dir: "auto" } as const;
const GALLERY_ID = "trip-gallery";

type MissingField = "summary" | "description" | "price" | "duration" | "pickupArea" | "photo";

function SectionHeading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-3 text-h2 font-bold text-ink md:text-h2-lg">
      <span aria-hidden="true" className="h-6 w-1 shrink-0 rounded-full bg-primary" />
      {children}
    </h2>
  );
}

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
}: {
  trip: TripPage;
  locale: AppLocale;
  /** Spec 0004 AC-7: bookable departures with available seats, read from the database. */
  departures: PickerDeparture[];
  preview?: boolean;
  /** Spec 0004 AC-11: the Turnstile site key while booking is open (never in the admin preview). */
  checkout?: { siteKey: string } | null;
}) {
  const t = await getTranslations({ locale, namespace: "trip" });
  // Spec 0010 AC-1: our WhatsApp, prefilled with this trip's title and public address. Never in the
  // admin preview (a draft's address is not public); without a number, the "coming soon" line.
  const supportUrl = preview
    ? null
    : whatsAppSupportUrl(
        process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
        t("supportMessage", {
          title: trip.title,
          url: tripPageAddress(appOrigin(), trip.slug, locale),
        }),
      );
  const hours = platform.freeCancellationHoursBeforeDeparture;

  const missing = (field: MissingField) =>
    preview ? (
      <p className="rounded-control border border-dashed border-danger/50 bg-danger/5 px-3 py-2 text-small font-semibold text-danger">
        {t("missing.label", { field: t(`missing.${field}`) })}
      </p>
    ) : null;

  const useArabicName = locale === "ar" && trip.agency.name_ar !== null;
  const agencyName = useArabicName ? trip.agency.name_ar! : trip.agency.name;
  const agencyLang = useArabicName ? "ar" : "en";

  // Gallery: cover first, then everything else in order (AC-12).
  let videoNumber = 0;
  const gallery: GalleryItemView[] = galleryOrder(trip.media).map((item) => ({
    id: item.id,
    kind: item.kind,
    src: mediaUrl(item.storage_path),
    posterSrc: item.poster_path ? mediaUrl(item.poster_path) : null,
    width: item.width,
    height: item.height,
    alt:
      item.kind === "photo"
        ? (item.caption ??
          t("gallery.photoAlt", { title: trip.title, number: item.photoNumber ?? 1 }))
        : t("gallery.videoLabel", { number: ++videoNumber }),
  }));

  const duration = durationMessage(trip, locale);
  const durationText = duration
    ? duration.key === "hours"
      ? t("duration.hours", duration.values)
      : t("duration.daysNights", duration.values)
    : null;
  const included = inclusionsWith(trip, "included");
  const notIncluded = inclusionsWith(trip, "not_included");
  const costs = sortExtraCosts(trip.extra_costs);
  const feesLine = hasMandatoryCosts(trip.extra_costs);
  // Spec 0004 AC-8: with a child price the adult price reads "per adult" and the child line follows.
  // Shared with the comparison page (spec 0008 AC-5).
  const { price, child: childPrice, perUnitKey } = priceView(trip, locale);
  const perUnit = t(perUnitKey);
  // Spec 0005 AC-21: the display currency estimate under the adult price, never in the admin preview.
  const estimate =
    preview || trip.price_per_person_piasters === null
      ? null
      : await estimateText(trip.price_per_person_piasters, locale);

  const costAmount = (cost: ExtraCost) => {
    const message = extraCostMessage(cost, locale);
    return message.key === "extraCosts.varies" ? t(message.key) : t(message.key, message.values);
  };

  const priceBlock = (
    <div className="flex flex-col gap-1">
      <p className="text-small text-ink-muted">
        {childPrice ? t("price.labelSplit") : t("price.label")}
      </p>
      {price ? (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-h2 font-bold text-ink md:text-h2-lg" dir="ltr">
            {price}
          </span>
          <span className="text-small text-ink-muted">{perUnit}</span>
        </p>
      ) : (
        (missing("price") ?? <p className="text-body text-ink-muted">{t("price.missing")}</p>)
      )}
      {estimate && (
        <p className="text-body text-ink-muted" dir="auto">
          {estimate}
        </p>
      )}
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
      {estimate && <RatesNote locale={locale} />}
    </div>
  );

  // Until checkout opens (slice 04), Reserve Now outside the Dates section leads to the dates.
  const reserveButton = (className = "") =>
    departures.length > 0 ? (
      <a href="#dates" className={buttonClasses("primary", className)}>
        {t("dates.reserve")}
      </a>
    ) : (
      <button type="button" disabled className={buttonClasses("primary", className)}>
        {t("dates.reserve")}
      </button>
    );

  const itinerary = (
    <Itinerary
      steps={trip.itinerary}
      dayLabel={(day) => t("itinerary.day", { day })}
      emptyLabel={t("itinerary.empty")}
    />
  );

  const tabs = [
    { id: "overview", label: t("sections.overview") },
    { id: "dates", label: t("sections.dates") },
    { id: "details", label: t("sections.details") },
    { id: "expect", label: t("sections.expect") },
    { id: "agency", label: t("sections.agency") },
  ];

  return (
    <article className="bg-surface pb-28 has-[[data-compare-row]]:pb-44 lg:pb-16 lg:has-[[data-compare-row]]:pb-16">
      <SectionTabs sections={tabs} watchId={GALLERY_ID} label={t("sections.tabsLabel")} />

      <div className="mx-auto max-w-page lg:px-6 lg:pt-6">
        <div className="flex flex-col">
          {/* Phones: gallery first, then a sheet over its bottom edge. Desktop: title first. */}
          <div className="relative z-10 order-2 -mt-4 rounded-t-card bg-surface px-4 pt-5 lg:order-1 lg:mt-0 lg:px-0 lg:pt-0">
            <nav aria-label={t("breadcrumb.label")} className="mb-3 hidden lg:block">
              <ol className="flex flex-wrap items-center gap-1.5 text-small text-ink-muted">
                <li>
                  <Link
                    href="/"
                    className="rounded-control text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {t("breadcrumb.home")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li {...CONTENT}>
                  <Link
                    href={`/destinations/${trip.destination.slug}`}
                    className="rounded-control text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {trip.destination.name}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li aria-current="page" className="max-w-md truncate" {...CONTENT}>
                  {trip.title}
                </li>
              </ol>
            </nav>
            <h1
              id="overview"
              className="scroll-mt-20 text-h1 font-bold text-ink md:text-h1-lg"
              {...CONTENT}
            >
              {trip.title}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <PinIcon className="size-4" />
                <span {...CONTENT}>{trip.destination.name}</span>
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
            <ul aria-label={t("chips.label")} className="mt-4 flex flex-wrap gap-2">
              {durationText && (
                <Chip>
                  <ClockIcon className="size-4" />
                  {durationText}
                </Chip>
              )}
              {trip.pickup_area && (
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
              {included.map((key) => (
                <Chip key={key}>
                  <CheckIcon className="size-4 text-success" />
                  {t(`inclusion.${key}`)}
                </Chip>
              ))}
            </ul>
            {preview && (!durationText || !trip.pickup_area) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {!durationText && missing("duration")}
                {!trip.pickup_area && missing("pickupArea")}
              </div>
            )}
          </div>

          <div id={GALLERY_ID} className="order-1 lg:order-2 lg:mt-6">
            <TripGallery items={gallery} title={trip.title} emptyNote={missing("photo")} />
          </div>
        </div>

        {/* Summary and price: stacked on phones, one row with a price card on desktop. */}
        <div className="mt-6 grid gap-6 px-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:px-0">
          <div className="rounded-card bg-sand/30 p-5">
            {trip.summary ? (
              <p className="text-body text-ink" {...CONTENT}>
                {trip.summary}
              </p>
            ) : (
              missing("summary")
            )}
          </div>
          <div className="flex flex-col gap-4 lg:rounded-card lg:border lg:border-ink-muted/20 lg:p-5 lg:shadow-card">
            {priceBlock}
            <div className="hidden flex-col gap-2 lg:flex">
              {reserveButton("w-full")}
              <p className="text-center text-small text-ink-muted">
                {checkout && !preview ? t("dates.pickDate") : t("dates.hint")}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 px-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10 lg:px-0">
          <div className="flex flex-col gap-10">
            <section
              id="dates"
              aria-labelledby="dates-title"
              className="scroll-mt-20 flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <SectionHeading id="dates-title">{t("sections.dates")}</SectionHeading>
                {!preview && (
                  <CompareToggle
                    slug={trip.slug}
                    title={trip.title}
                    tripId={trip.id}
                    source="trip_page"
                  />
                )}
              </div>
              <DeparturePicker
                tripId={trip.id}
                initialDepartures={departures}
                locale={locale}
                adultPiasters={trip.price_per_person_piasters}
                childPiasters={childPrice ? trip.child_price_per_person_piasters : null}
                childMaxAge={childPrice ? trip.child_max_age : null}
                fees={costs.mandatory.map((cost) => ({
                  label: cost.label,
                  amount: costAmount(cost),
                }))}
                live={!preview}
                checkout={preview ? null : checkout}
              />
            </section>

            <section aria-labelledby="itinerary-title" className="flex flex-col gap-4 lg:hidden">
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
                                <span className="text-body text-ink" {...CONTENT}>
                                  {cost.label}
                                </span>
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

            <section aria-labelledby="pickup-title" className="flex flex-col gap-4">
              <SectionHeading id="pickup-title">{t("sections.pickup")}</SectionHeading>
              <dl className="flex flex-col gap-4 rounded-card bg-bg p-5">
                <div className="flex items-start gap-3">
                  <PinIcon className="mt-0.5 size-5 text-primary" />
                  <div>
                    <dt className="text-small text-ink-muted">{t("pickup.area")}</dt>
                    <dd className="text-body font-semibold text-ink">
                      {trip.pickup_area ? (
                        <span {...CONTENT}>{trip.pickup_area}</span>
                      ) : (
                        missing("pickupArea")
                      )}
                    </dd>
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
                    <dd className="text-body text-ink">{t("pickup.timeNote")}</dd>
                  </div>
                </div>
              </dl>
            </section>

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

            <section
              id="expect"
              aria-labelledby="expect-title"
              className="scroll-mt-20 flex flex-col gap-4"
            >
              <SectionHeading id="expect-title">{t("sections.expect")}</SectionHeading>
              {trip.description ? (
                <div className="flex max-w-prose flex-col gap-4 text-body text-ink" {...CONTENT}>
                  {paragraphs(trip.description).map((paragraph, index) => (
                    <p key={index} className="whitespace-pre-line">
                      {paragraph}
                    </p>
                  ))}
                </div>
              ) : (
                missing("description")
              )}
            </section>

            <section
              id="agency"
              aria-labelledby="agency-title"
              className="scroll-mt-20 flex flex-col gap-4"
            >
              <SectionHeading id="agency-title">{t("agency.title")}</SectionHeading>
              {/* Spec 0006 AC-6 (spec 0003 AC-21): logo, name, area, years operating, and a link to
                  the agency's page. Only "View agency" is a link, so the Verified Provider mark and its
                  explanation control sit beside the name (slice 08b, AC-18). Never a contact detail. */}
              <div className="flex flex-wrap items-center gap-4 rounded-card border border-ink-muted/20 p-5">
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

            {supportUrl ? (
              <div className="rounded-card bg-bg px-5 py-2">
                <SupportLink href={supportUrl} label={t("supportContact")} />
              </div>
            ) : (
              <p className="flex items-center gap-3 rounded-card bg-bg px-5 py-4 text-small text-ink-muted">
                <ChatIcon className="size-5" />
                {t("support")}
              </p>
            )}
          </div>

          <aside
            aria-labelledby="trip-details-title"
            className="hidden lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:rounded-card lg:bg-bg lg:p-5"
          >
            <h2 id="trip-details-title" className="text-h2 font-bold text-ink">
              {t("sections.tripDetails")}
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              <Chip>
                <ShieldIcon className="size-4" />
                {t("chips.freeCancellation", { hours })}
              </Chip>
            </ul>
            <h3 className="mt-5 mb-3 border-t border-ink-muted/20 pt-4 text-body font-semibold text-ink">
              {t("sections.itinerary")}
            </h3>
            {itinerary}
          </aside>
        </div>
      </div>

      {/* Phones: sticky bottom bar with the price and Reserve Now (175326 pattern). In the admin
          preview it sticks inside the preview frame instead of over the admin shell. */}
      <div
        className={`${preview ? "sticky" : "fixed inset-x-0"} bottom-0 z-20 border-t border-ink-muted/20 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-bar lg:hidden`}
      >
        {!preview && <CompareReserveRow />}
        <div className="mx-auto flex max-w-page items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col">
            {price ? (
              <p className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-body font-bold text-ink" dir="ltr">
                  {price}
                </span>
                <span className="text-small text-ink-muted">{perUnit}</span>
              </p>
            ) : (
              <p className="text-small text-ink-muted">{t("price.missing")}</p>
            )}
            {estimate && (
              <p className="text-small text-ink-muted" dir="auto">
                {estimate}
              </p>
            )}
            {feesLine && (
              <a
                href="#extra-costs"
                className="relative w-fit text-small font-semibold text-primary underline underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t("price.mandatoryFees")}
              </a>
            )}
          </div>
          {reserveButton("shrink-0")}
        </div>
      </div>
    </article>
  );
}
