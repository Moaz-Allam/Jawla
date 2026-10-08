import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { PAGE_SIZE, pageCount, pageWindow } from "@/lib/admin/paging";

/** Numbered pages for admin lists (AC-13). `query` keeps other filters in each link. */
export async function Pagination({
  page,
  total,
  path,
  query = {},
}: {
  page: number;
  total: number;
  path: string;
  query?: Record<string, string>;
}) {
  const t = await getTranslations({ locale: "en", namespace: "admin.pagination" });
  const last = pageCount(total);
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  const href = (p: number) => ({ pathname: path, query: { ...query, page: String(p) } });
  const linkClass =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-3 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  return (
    <nav aria-label={t("label")} className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-small text-ink-muted">{t("summary", { from, to, total })}</p>
      {last > 1 && (
        <ul className="flex flex-wrap items-center gap-1">
          {page > 1 && (
            <li>
              <Link
                href={href(page - 1)}
                className={`${linkClass} text-primary hover:bg-primary/5`}
              >
                {t("previous")}
              </Link>
            </li>
          )}
          {pageWindow(page, last).map((p, index) =>
            p === null ? (
              <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-ink-muted">
                …
              </li>
            ) : (
              <li key={p}>
                <Link
                  href={href(p)}
                  aria-current={p === page ? "page" : undefined}
                  className={`${linkClass} ${
                    p === page ? "bg-primary text-surface" : "text-primary hover:bg-primary/5"
                  }`}
                >
                  {p}
                </Link>
              </li>
            ),
          )}
          {page < last && (
            <li>
              <Link
                href={href(page + 1)}
                className={`${linkClass} text-primary hover:bg-primary/5`}
              >
                {t("next")}
              </Link>
            </li>
          )}
        </ul>
      )}
    </nav>
  );
}
