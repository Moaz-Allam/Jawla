import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgencyCard } from "@/components/agencies/agency-card";
import { EmptyState } from "@/components/discovery/listing-view";
import { ListingPagination } from "@/components/discovery/listing-pagination";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { buttonClasses } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { agenciesFromTrips, agencyList } from "@/lib/agencies/listing";
import { agencyListLink, parseAgencyListParams } from "@/lib/agencies/params";
import { agencyListIndexable } from "@/lib/agencies/profile";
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

  const state = parseAgencyListParams(await searchParams);
  const trips = await loadVisibleTrips();
  const anyAgency = agenciesFromTrips(trips).length > 0;
  const page = pageOf(agencyList(trips, state.words, locale), state.page, platform.listingPageSize);
  if (page.outOfRange) {
    redirect(
      `${localePath(locale, "/agencies")}${listingQuery(agencyListLink({ q: state.q, page: page.lastPage }))}`,
    );
  }

  return (
    <>
      <PublicHeader locale={locale} nav />
      <main className="flex-1">
        <div className="mx-auto flex max-w-page flex-col gap-5 px-4 pb-12 pt-6 lg:px-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
            <p className="max-w-2xl text-body text-ink-muted">
              {t("intro", { brand: brand.name[locale] })}
            </p>
          </div>

          {anyAgency && (
            <form
              action={localePath(locale, "/agencies")}
              method="get"
              role="search"
              className="flex items-center gap-2 rounded-card bg-surface p-2 shadow-card"
            >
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
                className="min-h-11 w-full min-w-0 rounded-control bg-surface px-2 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              />
              <button type="submit" className={buttonClasses("primary", "shrink-0")}>
                {t("searchButton")}
              </button>
            </form>
          )}

          {!anyAgency ? (
            <EmptyState title={t("noAgencies")} hint={t("noAgenciesHint")} />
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
