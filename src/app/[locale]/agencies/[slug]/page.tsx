import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { AgencyViewed } from "@/components/agencies/agency-viewed";
import { ListingView } from "@/components/discovery/listing-view";
import { type GalleryItemView, MediaGallery } from "@/components/media/media-gallery";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { CalendarIcon, ChevronEndIcon, PinIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { agencyOgImage, descriptionFromAbout, profileIndexable } from "@/lib/agencies/profile";
import { loadAgencyBySlug, loadAgencyMedia } from "@/lib/agencies/queries";
import { agencyDisplayName } from "@/lib/discovery/home";
import { filterTrips, pageOf, priceRange, sortTrips } from "@/lib/discovery/listing";
import { listingQuery, parseListingParams, type SearchParams } from "@/lib/discovery/params";
import { loadCardDepartures, loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";
import { displayContext } from "@/lib/fx/display";
import { priceFilter } from "@/lib/fx/filter";
import { localePath } from "@/lib/site";
import { paragraphs } from "@/lib/trips/content";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

// An agency's public page (spec 0006 AC-4, AC-5, AC-9, AC-11 to AC-13): header, facts, About, the
// gallery, then its visible trips through the destination page's listing view with the agency fixed.
// An unknown or disabled agency is the localized 404 (row level security returns no row). It never
// shows contacts, staff, a website, or a direct booking link (rule 3, brief §7).

// Agency content is English (Q20); it reads correctly inside Arabic pages with these attributes.
const CONTENT = { lang: "en", dir: "auto" } as const;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const agency = await loadAgencyBySlug(slug);
  if (!agency) return {};
  const state = parseListingParams(await searchParams);
  const [trips, media] = await Promise.all([loadVisibleTrips(), loadAgencyMedia(agency.id)]);
  const hasTrips = trips.some((trip) => trip.agency.id === agency.id);
  const t = await getTranslations({ locale, namespace: "discovery.agency" });
  const name = agencyDisplayName(agency, locale);
  const og = agencyOgImage(media, agency.logoPath);
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { name, brand: brand.name[locale] }),
    description:
      descriptionFromAbout(agency.about) ??
      t("metaDescription", { name, brand: brand.name[locale] }),
    path: `/agencies/${agency.slug}`,
    search: listingQuery(state),
    indexable: profileIndexable(state, hasTrips),
    ogImage: og ? { url: mediaUrl(og.path), width: og.width, height: og.height } : null,
  });
}

export default async function AgencyPage({ params, searchParams }: Props) {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const agency = await loadAgencyBySlug(slug);
  if (!agency) notFound();
  const t = await getTranslations({ locale, namespace: "discovery.agency" });

  // Spec 0005 AC-24: `min` and `max` in the URL's `cur` (EGP without it); dropped without a fresh rate.
  const display = await displayContext();
  const price = priceFilter(parseListingParams(await searchParams), display.fresh, display.chosen);
  const state = price.state;
  const [trips, media] = await Promise.all([loadVisibleTrips(), loadAgencyMedia(agency.id)]);
  const inScope = trips.filter((trip) => trip.agency.id === agency.id);
  const matches = sortTrips(filterTrips(inScope, state, price.bounds), state.sort);
  const page = pageOf(matches, state.page, platform.listingPageSize);
  const basePath = `/agencies/${agency.slug}`;
  if (page.outOfRange) {
    redirect(`${localePath(locale, basePath)}${listingQuery({ ...state, page: page.lastPage })}`);
  }
  const next = await loadCardDepartures(page.items.map((trip) => trip.id));

  const name = agencyDisplayName(agency, locale);
  const nameLang = locale === "ar" && agency.nameAr ? "ar" : "en";
  const about = paragraphs(agency.about);
  const gallery: GalleryItemView[] = media.map((item) => ({
    id: item.id,
    kind: item.kind,
    src: mediaUrl(item.storagePath),
    posterSrc: item.posterPath ? mediaUrl(item.posterPath) : null,
    width: item.width,
    height: item.height,
    // AC-9: the caption, else the agency's name.
    alt: item.caption ?? name,
  }));
  const hasFacts = agency.officeArea !== null || agency.foundedYear !== null;

  return (
    <>
      <PublicHeader locale={locale} search="icon" currency nav />
      <main className="flex-1">
        <section aria-labelledby="agency-title" className="border-b border-ink-muted/20 bg-surface">
          <div className="mx-auto flex max-w-page flex-col gap-4 px-4 pb-6 pt-5 lg:px-6 lg:pb-8">
            <nav aria-label={t("breadcrumb")}>
              <ol className="flex flex-wrap items-center gap-1.5 text-small text-ink-muted">
                <li>
                  {/* 44px tap targets (AC-14); the negative margins keep the row's height. */}
                  <Link
                    href="/"
                    className="-my-3.5 inline-flex min-h-11 min-w-11 items-center rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {t("home")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li>
                  <Link
                    href="/agencies"
                    className="-my-3.5 inline-flex min-h-11 items-center rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {t("agencies")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li aria-current="page" lang={nameLang} dir="auto" className="min-w-0 truncate">
                  {name}
                </li>
              </ol>
            </nav>

            <div className="flex items-center gap-4">
              <AgencyLogo name={name} logoPath={agency.logoPath} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                <h1
                  id="agency-title"
                  lang={nameLang}
                  dir="auto"
                  className="text-h1 font-bold text-primary md:text-h1-lg"
                >
                  {name}
                </h1>
                {agency.tagline && (
                  <p className="text-body text-ink-muted" {...CONTENT}>
                    {agency.tagline}
                  </p>
                )}
                {/* Spec 0006 slice 08b, AC-18: the mark with its explanation control. */}
                {agency.verifiedAt && <VerifiedBadge locale={locale} withInfo size="body" />}
              </div>
            </div>

            {hasFacts && (
              <ul className="flex flex-wrap gap-x-6 gap-y-2 text-body text-ink">
                {agency.officeArea && (
                  <li className="flex items-center gap-2">
                    <PinIcon className="size-5 shrink-0 text-secondary" />
                    <span {...CONTENT}>{agency.officeArea}</span>
                  </li>
                )}
                {agency.foundedYear !== null && (
                  <li className="flex items-center gap-2">
                    <CalendarIcon className="size-5 shrink-0 text-secondary" />
                    {/* A year, never grouped ("1998", not "1,998"); Western digits on Arabic pages. */}
                    {t("operatingSince", { year: String(agency.foundedYear) })}
                  </li>
                )}
              </ul>
            )}
          </div>
        </section>

        {(about.length > 0 || gallery.length > 0) && (
          <div className="mx-auto flex max-w-page flex-col gap-8 px-4 pt-8 lg:px-6">
            {about.length > 0 && (
              <section aria-labelledby="agency-about" className="flex flex-col gap-3">
                <h2 id="agency-about" className="text-h2 font-bold text-ink md:text-h2-lg">
                  {t("aboutTitle")}
                </h2>
                <div className="flex max-w-prose flex-col gap-4 text-body text-ink" {...CONTENT}>
                  {about.map((paragraph, index) => (
                    <p key={index} className="whitespace-pre-line">
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            )}
            {gallery.length > 0 && (
              <section aria-labelledby="agency-gallery" className="flex flex-col gap-3">
                <h2 id="agency-gallery" className="text-h2 font-bold text-ink md:text-h2-lg">
                  {t("galleryTitle")}
                </h2>
                {/* Full width on phones, like the trip page; a rounded mosaic from 1024px. */}
                <div className="-mx-4 lg:mx-0">
                  <MediaGallery
                    items={gallery}
                    title={name}
                    label={t("galleryLabel", { name })}
                    overlay="flush"
                  />
                </div>
              </section>
            )}
          </div>
        )}

        <ListingView
          locale={locale}
          state={state}
          basePath={basePath}
          formAction={localePath(locale, basePath)}
          heading={
            <div className="flex flex-col gap-1">
              <h2 className="text-h2 font-bold text-ink md:text-h2-lg">
                {t.rich("tripsTitle", {
                  name,
                  agency: (chunks) => (
                    <bdi lang={nameLang} dir="auto">
                      {chunks}
                    </bdi>
                  ),
                })}
              </h2>
              {/* No count line without trips: the empty state right below says it. */}
              {inScope.length > 0 && (
                <p className="text-small text-ink-muted">
                  {t("tripCount", {
                    count: inScope.length,
                    number: formatNumber(inScope.length, locale),
                  })}
                </p>
              )}
            </div>
          }
          page={page}
          nextByTrip={next}
          destinations={[]}
          currentDestination={null}
          priceRange={priceRange(inScope)}
          priceForm={price.form}
          filterDropped={price.dropped}
          emptyScope={inScope.length === 0}
          emptyScopeMessage={{
            title: t("noTrips"),
            hint: t("noTripsHint"),
            action: { href: "/trips", label: t("allTrips") },
          }}
          cardHeadingLevel="h3"
        />
      </main>
      <PublicFooter locale={locale} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <AgencyViewed slug={agency.slug} locale={locale} />
    </>
  );
}
