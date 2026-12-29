import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgencyCard } from "@/components/agencies/agency-card";
import { ApplyOnChange } from "@/components/discovery/apply-on-change";
import { EmptyState } from "@/components/discovery/listing-view";
import { ListingPagination } from "@/components/discovery/listing-pagination";
import { PublicFooter } from "@/components/public/public-footer";
import { BROWSE_BODY, SEARCH_INPUT, SEARCH_PILL } from "@/components/public/layout";
import { PublicHeader } from "@/components/public/public-header";
import { PageHero } from "@/components/public/story-sections";
import { brandPhotos } from "@/config/brand-photos";
import { mediaUrl } from "@/lib/trips/media-url";
import { buttonClasses } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { agenciesFromTrips, agencyList } from "@/lib/agencies/listing";
import { agencyListLink, parseAgencyListParams } from "@/lib/agencies/params";
import { agencyListIndexable } from "@/lib/agencies/profile";
import { destinationsWithTrips } from "@/lib/discovery/home";
import { destinationName } from "@/lib/discovery/localized";
import { pageOf } from "@/lib/discovery/listing";
import { listingQuery, type SearchParams } from "@/lib/discovery/params";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
};

// The agency list (spec 0006 AC-1 to AC-3, AC-11, AC-12): every active agency with a visible trip,
// derived from the discovery pages' one anonymous read, searched and paged in application code.
// Rendered on every request, so a disabled agency or its last unpublished trip drops out at once.

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const state = parseAgencyListParams(await searchParams);
  const t = await getTranslations({ locale, namespace: "discovery.agencies" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription", { brand: brand.name[locale] }),
    path: "/agencies",
    search: listingQuery(agencyListLink(state)),
    indexable: agencyListIndexable(state),
    ogImage: null,
  });
}

export default async function AgenciesPage({ params, searchParams }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "discovery.agencies" });

  const parsed = parseAgencyListParams(await searchParams);
  const trips = await loadVisibleTrips();
  const anyAgency = agenciesFromTrips(trips).length > 0;
  const destinations = destinationsWithTrips(trips);
  // Owner 2026-12-05: a destination with no visible trip is ignored, as on /trips.
  const dest = destinations.some((d) => d.slug === parsed.dest) ? parsed.dest : null;
  const state = { ...parsed, dest };
  const filtered = dest !== null || state.verified;
  const heroCover = trips.find((trip) => trip.cover)?.cover?.path ?? null;
  const page = pageOf(
    agencyList(trips, state.words, locale, { dest, verified: state.verified }),
    state.page,
    platform.listingPageSize,
  );
  if (page.outOfRange) {
    redirect(
      `${localePath(locale, "/agencies")}${listingQuery(agencyListLink({ ...state, page: page.lastPage }))}`,
    );
  }
  const formAction = localePath(locale, "/agencies");

  return (
    <>
      <PublicHeader locale={locale} overlay />
      <main className="relative flex-1">
        {/* Spec 0013 round 4, AC-23: the browse page hero, then the list. */}
        <PageHero
          id="agencies-title"
          imageSrc={heroCover ? mediaUrl(heroCover) : brandPhotos.agenciesHero}
          intro={t("intro", { brand: brand.name[locale] })}
          parts={{ before: t("title") }}
        />
        <div className={BROWSE_BODY}>
          {anyAgency && (
            <form action={formAction} method="get" role="search" className={SEARCH_PILL}>
              <label htmlFor="agency-search" className="sr-only">
                {t("searchLabel")}
              </label>
              <SearchIcon className="ms-2 size-5 shrink-0 text-ink-muted" />
              <input
                id="agency-search"
                type="search"
                name="q"
                defaultValue={state.q}
                maxLength={platform.searchMaxLength}
                placeholder={t("searchPlaceholder")}
                className={SEARCH_INPUT}
              />
              {dest && <input type="hidden" name="dest" value={dest} />}
              {state.verified && <input type="hidden" name="verified" value="1" />}
              <button type="submit" className={buttonClasses("primary", "shrink-0")}>
                {t("searchButton")}
              </button>
            </form>
          )}

          {/* Owner 2026-12-05: destination and verified filters, a GET form applied on change. */}
          {anyAgency && (
            <ApplyOnChange>
              <form
                action={formAction}
                method="get"
                aria-label={t("filtersLabel")}
                className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6"
              >
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <label
                    htmlFor="agency-destination"
                    className="whitespace-nowrap text-small font-semibold text-ink"
                  >
                    {t("destinationLabel")}
                  </label>
                  <select
                    id="agency-destination"
                    name="dest"
                    defaultValue={dest ?? ""}
                    className="min-h-11 min-w-0 flex-1 rounded-pill border border-ink-muted bg-surface px-4 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary sm:min-w-56"
                  >
                    <option value="">{t("allDestinations")}</option>
                    {destinations.map((destination) => (
                      <option
                        key={destination.id}
                        value={destination.slug}
                        lang={destinationName(destination, locale).lang}
                      >
                        {destinationName(destination, locale).text}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink">
                  <input
                    type="checkbox"
                    name="verified"
                    value="1"
                    defaultChecked={state.verified}
                    className="size-5 accent-primary"
                  />
                  {t("verifiedOnly")}
                </label>
                {state.q && <input type="hidden" name="q" value={state.q} />}
                <noscript>
                  <button type="submit" className={buttonClasses("secondary", "px-4")}>
                    {t("filtersApply")}
                  </button>
                </noscript>
              </form>
            </ApplyOnChange>
          )}

          {!anyAgency ? (
            <EmptyState title={t("noAgencies")} hint={t("noAgenciesHint")} />
          ) : page.total === 0 && filtered ? (
            <EmptyState
              title={t("noMatchFilters")}
              hint={t("noMatchFiltersHint")}
              action={{ href: "/agencies", label: t("clearFilters") }}
            />
          ) : page.total === 0 ? (
            <EmptyState
              title={t("noMatchSearch", { q: state.q })}
              maskTitle
              hint={locale === "ar" ? t("englishNote") : t("noMatchSearchHint")}
              action={{ href: "/agencies", label: t("clearSearch") }}
            />
          ) : (
            <>
              <p className="text-small text-ink-muted">
                {t("count", { count: page.total, number: formatNumber(page.total, locale) })}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                {page.items.map((agency) => (
                  <li key={agency.id}>
                    <AgencyCard agency={agency} locale={locale} />
                  </li>
                ))}
              </ul>
              <ListingPagination
                state={agencyListLink(state)}
                basePath="/agencies"
                lastPage={page.lastPage}
                locale={locale}
              />
            </>
          )}
        </div>
      </main>
      <PublicFooter locale={locale} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
    </>
  );
}
