import { getTranslations } from "next-intl/server";
import { ChevronEndIcon, ChevronStartIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { pageWindow } from "@/lib/admin/paging";
import { type ListingLink, listingQuery, withChanges } from "@/lib/discovery/params";
import { formatNumber } from "@/lib/trips/format";

// Numbered pages for public lists (spec 0005 AC-1): `?page=N` links that keep every other
// parameter, previous and next, the current page marked. Hidden when everything fits on one page.

const ITEM =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export async function ListingPagination({
  state,
  basePath,
  lastPage,
  locale,
}: {
  state: ListingLink;
  basePath: string;
  lastPage: number;
  locale: AppLocale;
}) {
  if (lastPage <= 1) return null;
  const t = await getTranslations({ locale, namespace: "discovery.listing" });
  const href = (page: number) => `${basePath}${listingQuery(withChanges(state, { page }))}`;
  const current = state.page;

  return (
    <nav aria-label={t("pagination")} className="flex justify-center pt-4">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>
          {current > 1 ? (
            <Link
              href={href(current - 1)}
              className={`${ITEM} gap-1 text-primary hover:bg-surface`}
            >
              <ChevronStartIcon className="size-4" />
              {t("previous")}
            </Link>
          ) : (
            <span className={`${ITEM} gap-1 text-ink-muted`} aria-disabled="true">
              <ChevronStartIcon className="size-4" />
              {t("previous")}
            </span>
          )}
        </li>
        {pageWindow(current, lastPage).map((page, index) =>
          page === null ? (
            <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-ink-muted">
              …
            </li>
          ) : (
            <li key={page}>
              {page === current ? (
                <span
                  aria-current="page"
                  className={`${ITEM} bg-primary font-semibold text-surface`}
                >
                  <span className="sr-only">
                    {t("currentPage", { page: formatNumber(page, locale) })}
                  </span>
                  <span aria-hidden="true">{formatNumber(page, locale)}</span>
                </span>
              ) : (
                <Link
                  href={href(page)}
                  aria-label={t("page", { page: formatNumber(page, locale) })}
                  className={`${ITEM} text-primary hover:bg-surface`}
                >
                  {formatNumber(page, locale)}
                </Link>
              )}
            </li>
          ),
        )}
        <li>
          {current < lastPage ? (
            <Link
              href={href(current + 1)}
              className={`${ITEM} gap-1 text-primary hover:bg-surface`}
            >
              {t("next")}
              <ChevronEndIcon className="size-4" />
            </Link>
          ) : (
            <span className={`${ITEM} gap-1 text-ink-muted`} aria-disabled="true">
              {t("next")}
              <ChevronEndIcon className="size-4" />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
