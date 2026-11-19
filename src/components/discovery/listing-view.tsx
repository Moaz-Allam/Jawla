import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { RatesNote } from "@/components/fx/price-estimate";
import { buttonClasses } from "@/components/ui/button";
import { CloseIcon, SearchIcon, SlidersIcon } from "@/components/ui/icons";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { NextDeparture } from "@/lib/discovery/cards";
import type { DestinationSummary } from "@/lib/discovery/home";
import { type ChosenCurrency, convertPiasters, formatUnits } from "@/lib/fx/convert";
import type { ListingPage } from "@/lib/discovery/listing";
import {
  DEFAULT_LINK,
  DURATION_BUCKETS,
  hasFilters,
  type ListingLink,
  type ListingState,
  listingQuery,
  SORT_KEYS,
  withChanges,
} from "@/lib/discovery/params";
import { formatEgp, formatNumber } from "@/lib/trips/format";
import { ListingPagination } from "./listing-pagination";
import { TripGrid } from "./trip-grid";

// The listing body shared by /trips and /destinations/<slug> (spec 0005 AC-1 to AC-8): search,
// destination chips, filters in a `details` panel (plain GET forms that work without JavaScript),
// sort, removable filter chips, the cards, numbered pages, and the empty states.

const CHIP =
  "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-control border px-4 text-small font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const INPUT =
  "min-h-11 w-full rounded-control border border-ink-muted bg-surface px-3 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";

/** Hidden inputs that carry the rest of the state through a form that edits one part of it. */
function Carry({ state, omit }: { state: ListingLink; omit: readonly (keyof ListingLink)[] }) {
  const keep = (key: keyof ListingLink) => !omit.includes(key);
  return (
    <>
      {/* Both replay recorders keep hidden input values unmasked: block the search text (AC-16). */}
      {keep("q") && state.q && (
        <input type="hidden" name="q" value={state.q} className="ph-no-capture sentry-block" />
      )}
      {keep("min") && state.min !== null && <input type="hidden" name="min" value={state.min} />}
      {keep("max") && state.max !== null && <input type="hidden" name="max" value={state.max} />}
      {keep("min") &&
        keep("max") &&
        state.cur !== null &&
        (state.min !== null || state.max !== null) && (
          <input type="hidden" name="cur" value={state.cur} />
        )}
      {keep("dur") &&
        state.dur.map((bucket) => <input key={bucket} type="hidden" name="dur" value={bucket} />)}
      {keep("sort") && state.sort !== "newest" && (
        <input type="hidden" name="sort" value={state.sort} />
      )}
    </>
  );
}

export type ListingViewProps = {
  locale: AppLocale;
  state: ListingState;
  /** The page path without a language prefix, for links ("/trips", "/destinations/dahab"). */
  basePath: string;
  /** The same path with the language prefix, for GET forms. */
  formAction: string;
  heading: ReactNode;
  page: ListingPage;
  nextByTrip: ReadonlyMap<string, NextDeparture> | null;
  destinations: readonly DestinationSummary[];
  currentDestination: string | null;
  /** Lowest and highest price (piasters) among the visible trips in scope, for the hint. */
  priceRange: { min: number; max: number } | null;
  /** 06b (AC-24): the currency of the price fields, chips, and hint, and its rate (null for EGP). */
  priceForm: { currency: ChosenCurrency; rateE10: bigint | null };
  /** 06b (AC-24): a `cur` without a fresh rate dropped the price filter. */
  filterDropped: boolean;
  /** No visible trip in scope at all, before any search or filter. */
  emptyScope: boolean;
  emptyScopeMessage: { title: string; hint: string; action?: { href: string; label: string } };
  /** Card titles: `h2` when the list is the page's main content, `h3` under a section heading. */
  cardHeadingLevel?: "h2" | "h3";
};

export async function ListingView({
  locale,
  state,
  basePath,
  formAction,
  heading,
  page,
  nextByTrip,
  destinations,
  currentDestination,
  priceRange,
  priceForm,
  filterDropped,
  emptyScope,
  emptyScopeMessage,
  cardHeadingLevel = "h2",
}: ListingViewProps) {
  const t = await getTranslations({ locale, namespace: "discovery.listing" });
  const tFx = await getTranslations({ locale, namespace: "fx" });
  // Whole units in the form's currency (AC-24); piasters converted the same way the cards round them.
  const money = (whole: number) =>
    priceForm.currency === "EGP"
      ? formatEgp(whole * 100, locale)
      : formatUnits(whole, priceForm.currency, locale);
  // AC-21: in the hint a converted figure always carries its EGP amount.
  const fromPiasters = (piasters: number) =>
    priceForm.rateE10 === null
      ? formatEgp(piasters, locale)
      : `${formatUnits(convertPiasters(piasters, priceForm.rateE10), priceForm.currency, locale)} (${formatEgp(piasters, locale)})`;
  const filterCount = (state.min !== null || state.max !== null ? 1 : 0) + state.dur.length;
  const clearAll = `${basePath}${listingQuery({ ...DEFAULT_LINK, q: state.q, sort: state.sort })}`;
  const clearSearch = `${basePath}${listingQuery(withChanges(state, { q: "" }))}`;
  const chipQuery = listingQuery({ ...state, page: 1 });

  const priceChip =
    state.min !== null && state.max !== null
      ? t("chipPriceRange", { min: money(state.min), max: money(state.max) })
      : state.min !== null
        ? t("chipPriceMin", { min: money(state.min) })
        : state.max !== null
          ? t("chipPriceMax", { max: money(state.max) })
          : null;

  return (
    <div className="mx-auto flex max-w-page flex-col gap-5 px-4 pb-12 pt-6 lg:px-6">
      {heading}

      {!emptyScope && (
        <form
          action={formAction}
          method="get"
          role="search"
          className="flex items-center gap-2 rounded-card bg-surface p-2 shadow-card"
        >
          <label htmlFor="listing-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <SearchIcon className="ms-2 size-5 text-ink-muted" />
          <input
            id="listing-search"
            type="search"
            name="q"
            defaultValue={state.q}
            maxLength={platform.searchMaxLength}
            placeholder={t("searchPlaceholder")}
            className="min-h-11 w-full rounded-control bg-surface px-2 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
          />
          <Carry state={state} omit={["q", "page"]} />
          <button type="submit" className={buttonClasses("primary", "shrink-0")}>
            {t("searchButton")}
          </button>
        </form>
      )}

      {destinations.length > 0 && (
        <nav aria-label={t("destinationsLabel")}>
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
            <li>
              <Link
                href={`/trips${chipQuery}`}
                aria-current={currentDestination === null ? "page" : undefined}
                className={`${CHIP} ${
                  currentDestination === null
                    ? "border-primary bg-primary text-surface"
                    : "border-ink-muted/30 bg-surface text-ink hover:border-primary"
                }`}
              >
                {t("allDestinations")}
              </Link>
            </li>
            {destinations.map((destination) => (
              <li key={destination.id}>
                <Link
                  href={`/destinations/${destination.slug}${chipQuery}`}
                  aria-current={currentDestination === destination.slug ? "page" : undefined}
                  lang="en"
                  className={`${CHIP} ${
                    currentDestination === destination.slug
                      ? "border-primary bg-primary text-surface"
                      : "border-ink-muted/30 bg-surface text-ink hover:border-primary"
                  }`}
                >
                  {destination.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {!emptyScope && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <details
              open={filterCount > 0}
              className="group w-full rounded-card bg-surface shadow-card lg:w-auto lg:min-w-96"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-card px-4 text-body font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                <SlidersIcon className="size-5" />
                {filterCount > 0
                  ? t("filtersCount", {
                      count: filterCount,
                      number: formatNumber(filterCount, locale),
                    })
                  : t("filters")}
              </summary>
              <form
                action={formAction}
                method="get"
                className="flex flex-col gap-5 border-t border-ink-muted/20 p-4"
              >
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-small font-semibold text-ink">{t("priceLegend")}</legend>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="filter-min" className="text-small text-ink-muted">
                        {t("minPrice", { currency: priceForm.currency })}
                      </label>
                      <input
                        id="filter-min"
                        name="min"
                        inputMode="numeric"
                        autoComplete="off"
                        dir="ltr"
                        defaultValue={state.min ?? ""}
                        aria-describedby={priceRange ? "filter-price-hint" : undefined}
                        className={INPUT}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="filter-max" className="text-small text-ink-muted">
                        {t("maxPrice", { currency: priceForm.currency })}
                      </label>
                      <input
                        id="filter-max"
                        name="max"
                        inputMode="numeric"
                        autoComplete="off"
                        dir="ltr"
                        defaultValue={state.max ?? ""}
                        aria-describedby={priceRange ? "filter-price-hint" : undefined}
                        className={INPUT}
                      />
                    </div>
                  </div>
                  {priceRange && (
                    <p id="filter-price-hint" className="text-small text-ink-muted">
                      {priceRange.min === priceRange.max
                        ? t("priceHintOne", { price: fromPiasters(priceRange.min) })
                        : t("priceHint", {
                            min: fromPiasters(priceRange.min),
                            max: fromPiasters(priceRange.max),
                          })}
                    </p>
                  )}
                </fieldset>
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-small font-semibold text-ink">
                    {t("durationLegend")}
                  </legend>
                  {DURATION_BUCKETS.map((bucket) => (
                    <label
                      key={bucket}
                      className="flex min-h-11 items-center gap-3 text-body text-ink"
                    >
                      <input
                        type="checkbox"
                        name="dur"
                        value={bucket}
                        defaultChecked={state.dur.includes(bucket)}
                        className="size-5 accent-primary"
                      />
                      {t(`duration.${bucket}`)}
                    </label>
                  ))}
                </fieldset>
                <Carry state={state} omit={["min", "max", "dur", "page"]} />
                {priceForm.currency !== "EGP" && (
                  <input type="hidden" name="cur" value={priceForm.currency} />
                )}
                <div className="flex flex-wrap gap-3">
                  <button type="submit" className={buttonClasses("primary")}>
                    {t("apply")}
                  </button>
                  {filterCount > 0 && (
                    <Link href={clearAll} className={buttonClasses("secondary")}>
                      {t("clearAll")}
                    </Link>
                  )}
                </div>
              </form>
            </details>

            <form
              action={formAction}
              method="get"
              className="flex w-full items-center gap-2 sm:w-auto"
            >
              <label
                htmlFor="listing-sort"
                className="whitespace-nowrap text-small font-semibold text-ink"
              >
                {t("sortLabel")}
              </label>
              <select
                id="listing-sort"
                name="sort"
                defaultValue={state.sort}
                className="min-h-11 min-w-0 flex-1 rounded-control border border-ink-muted bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              >
                {SORT_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {t(`sort.${key}`)}
                  </option>
                ))}
              </select>
              <Carry state={state} omit={["sort", "page"]} />
              <button type="submit" className={buttonClasses("secondary", "px-4")}>
                {t("sortApply")}
              </button>
            </form>
          </div>

          {filterCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="sr-only">{t("activeFilters")}</span>
              <ul className="flex flex-wrap gap-2">
                {priceChip && (
                  <li>
                    <Link
                      href={`${basePath}${listingQuery(withChanges(state, { min: null, max: null }))}`}
                      aria-label={t("removeFilter", { label: priceChip })}
                      className={`${CHIP} gap-2 border-primary/40 bg-surface text-primary hover:border-primary`}
                    >
                      {priceChip}
                      <CloseIcon className="size-4" />
                    </Link>
                  </li>
                )}
                {state.dur.map((bucket) => (
                  <li key={bucket}>
                    <Link
                      href={`${basePath}${listingQuery(
                        withChanges(state, { dur: state.dur.filter((other) => other !== bucket) }),
                      )}`}
                      aria-label={t("removeFilter", { label: t(`duration.${bucket}`) })}
                      className={`${CHIP} gap-2 border-primary/40 bg-surface text-primary hover:border-primary`}
                    >
                      {t(`duration.${bucket}`)}
                      <CloseIcon className="size-4" />
                    </Link>
                  </li>
                ))}
              </ul>
              <Link
                href={clearAll}
                className="inline-flex min-h-11 items-center rounded-control px-2 text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t("clearAll")}
              </Link>
            </div>
          )}

          <p className="text-small text-ink-muted">
            {t("count", { count: page.total, number: formatNumber(page.total, locale) })}
          </p>
          <RatesNote locale={locale} />
          {filterDropped && (
            <p role="status" className="text-small text-ink">
              {tFx("filterDropped")}
            </p>
          )}
        </div>
      )}

      {emptyScope ? (
        <EmptyState
          title={emptyScopeMessage.title}
          hint={emptyScopeMessage.hint}
          action={emptyScopeMessage.action}
        />
      ) : page.total === 0 && state.q ? (
        <EmptyState
          title={t("noMatchSearch", { q: state.q })}
          maskTitle
          hint={locale === "ar" ? t("englishNote") : t("noMatchSearchHint")}
          action={{ href: clearSearch, label: t("clearSearch") }}
        />
      ) : page.total === 0 && hasFilters(state) ? (
        <EmptyState
          title={t("noMatchFilters")}
          hint={t("noMatchFiltersHint")}
          action={{ href: clearAll, label: t("clearAll") }}
        />
      ) : (
        <>
          <TripGrid
            trips={page.items}
            nextByTrip={nextByTrip}
            locale={locale}
            headingLevel={cardHeadingLevel}
          />
          <ListingPagination
            state={state}
            basePath={basePath}
            lastPage={page.lastPage}
            locale={locale}
          />
        </>
      )}
    </div>
  );
}

/** A list with nothing to show: what happened, why, and one way on (also used by the agency list). */
export function EmptyState({
  title,
  maskTitle = false,
  hint,
  action,
}: {
  title: string;
  /** The title repeats the visitor's search text: masked in session replay (AC-16). */
  maskTitle?: boolean;
  hint: string;
  action?: { href: string; label: string };
}) {
  return (
    <section className="flex flex-col items-start gap-3 rounded-card bg-surface p-6 shadow-card lg:p-8">
      <h2
        data-ph-mask={maskTitle || undefined}
        className="text-h2 font-bold text-ink md:text-h2-lg"
      >
        {title}
      </h2>
      <p className="max-w-prose text-body text-ink-muted">{hint}</p>
      {action && (
        <Link href={action.href} className={buttonClasses("secondary")}>
          {action.label}
        </Link>
      )}
    </section>
  );
}
