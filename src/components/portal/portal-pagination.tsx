import { getTranslations } from "next-intl/server";
import { ChevronEndIcon, ChevronStartIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { pageWindow } from "@/lib/pagination";
import { formatNumber } from "@/lib/trips/format";

// Spec 0007 AC-5, AC-8: numbered portal pages (25 per page). `hrefFor` builds each page's address
// with the page's other filters; hidden when everything fits on one page.

const ITEM =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export async function PortalPagination({
  current,
  lastPage,
  hrefFor,
  locale,
}: {
  current: number;
  lastPage: number;
  hrefFor: (page: number) => string;
  locale: AppLocale;
}) {
  if (lastPage <= 1) return null;
  const t = await getTranslations({ locale, namespace: "portal.pagination" });

  return (
    <nav aria-label={t("label")} className="flex justify-center pt-4">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        {current > 1 && (
          <li>
            <Link
              href={hrefFor(current - 1)}
              className={`${ITEM} gap-1 text-primary hover:bg-surface`}
            >
              <ChevronStartIcon className="size-4" />
              {t("previous")}
            </Link>
          </li>
        )}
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
                  href={hrefFor(page)}
                  aria-label={t("page", { page: formatNumber(page, locale) })}
                  className={`${ITEM} text-primary hover:bg-surface`}
                >
                  {formatNumber(page, locale)}
                </Link>
              )}
            </li>
          ),
        )}
        {current < lastPage && (
          <li>
            <Link
              href={hrefFor(current + 1)}
              className={`${ITEM} gap-1 text-primary hover:bg-surface`}
            >
              {t("next")}
              <ChevronEndIcon className="size-4" />
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
