import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { CompareCell, CompareRow } from "@/lib/compare/rows";
import { mediaUrl } from "@/lib/trips/media-url";
import { RemoveLink } from "./compare-page-parts";

// Spec 0008 AC-5 to AC-7: the comparison as a real table. Below 1024 pixels it scrolls inside its own
// region (keyboard focusable) with the header row sticky inside it, the label column sticky at the
// start edge (96 pixels), 144 pixel trip columns, and snapping per column; from 1024 pixels the trip
// columns share the width and the header row sticks while the page scrolls. No cell is coloured or
// marked to favour a trip (rule 2).

const CONTENT = { lang: "en", dir: "auto" } as const;
const linkClass =
  "inline-flex min-h-11 items-center rounded-control font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const labelCell =
  "sticky start-0 z-10 w-24 min-w-24 max-w-24 border-b border-ink-muted/15 bg-bg px-2 py-3 text-start align-top text-small font-semibold text-ink-muted lg:w-48 lg:max-w-48";
const tripCell =
  "w-36 min-w-36 snap-start border-b border-ink-muted/15 bg-surface px-3 py-3 align-top text-body text-ink lg:w-auto lg:min-w-0";

function Cell({ cell }: { cell: CompareCell }) {
  switch (cell.type) {
    case "trip":
      return null;
    case "link":
      return (
        <Link href={cell.href} className={linkClass} {...(cell.content ? CONTENT : {})}>
          {cell.text}
        </Link>
      );
    case "dates":
      return (
        <ul className="flex flex-col gap-2">
          {cell.items.map((item) => (
            <li key={item.iso} className="flex flex-col">
              <time dateTime={item.iso} className="font-semibold">
                {item.day} {item.time}
              </time>
              <span className="text-small text-ink-muted">{item.seats}</span>
            </li>
          ))}
        </ul>
      );
    case "lines":
      return (
        <div className="flex flex-col gap-1">
          {cell.lines.map((line, index) => (
            <span key={index} {...(line.content ? CONTENT : {})}>
              {line.text}
            </span>
          ))}
          {cell.more && (
            <Link href={cell.more.href} className={linkClass}>
              {cell.more.text}
            </Link>
          )}
        </div>
      );
  }
}

export async function CompareTable({
  rows,
  slugs,
  locale,
}: {
  rows: CompareRow[];
  /** The compared slugs in column order (for the remove links). */
  slugs: string[];
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "compare" });
  const [tripRow, ...bodyRows] = rows;
  const tripCells = (tripRow?.cells ?? []).flatMap((cell) => (cell.type === "trip" ? [cell] : []));
  const emptySlot = tripCells.length === 1;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="region"
        aria-label={t("regionLabel")}
        tabIndex={0}
        className="max-h-[calc(100dvh-5rem)] snap-x snap-mandatory scroll-ps-24 overflow-auto rounded-card shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:max-h-none lg:snap-none lg:overflow-visible"
      >
        <table className="w-max border-separate border-spacing-0 text-start lg:w-full lg:table-fixed">
          <caption className="sr-only">{t("caption")}</caption>
          <thead className="sticky top-0 z-20">
            <tr>
              <td className={`${labelCell} z-30`} />
              {tripCells.map((cell) => (
                <th key={cell.href} scope="col" className={`${tripCell} text-start font-normal`}>
                  <div className="flex flex-col gap-2">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-media bg-muted">
                      {cell.cover && (
                        <Image
                          src={mediaUrl(cell.cover.path)}
                          alt={cell.cover.alt}
                          fill
                          sizes="(min-width: 1024px) 20vw, 144px"
                          className="object-cover"
                        />
                      )}
                    </div>
                    <Link
                      href={cell.href}
                      className="inline-flex min-h-11 items-center rounded-control text-body font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      lang={cell.lang}
                      dir="auto"
                    >
                      <span className="line-clamp-3">{cell.title}</span>
                    </Link>
                  </div>
                </th>
              ))}
              {emptySlot && (
                <td className={`${tripCell} text-center`}>
                  <Link href="/trips" className={linkClass}>
                    {t("addAnother")}
                  </Link>
                </td>
              )}
            </tr>
          </thead>
          <tbody>
            {bodyRows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className={labelCell}>
                  {row.label}
                  {row.note && (
                    <span className="mt-1 block text-small font-normal">{row.note}</span>
                  )}
                </th>
                {row.cells.map((cell, index) => (
                  <td key={index} className={tripCell}>
                    <Cell cell={cell} />
                  </td>
                ))}
                {emptySlot && <td className={tripCell} />}
              </tr>
            ))}
            <tr>
              <td className={labelCell} />
              {tripCells.map((cell, index) => (
                <td key={cell.href} className={tripCell}>
                  <div className="flex flex-col items-start gap-1">
                    <Link href={cell.href} className={linkClass}>
                      {t("viewTrip")}
                    </Link>
                    <RemoveLink
                      slug={slugs[index]!}
                      slugs={slugs}
                      title={cell.title}
                      className={linkClass}
                    />
                  </div>
                </td>
              ))}
              {emptySlot && <td className={tripCell} />}
            </tr>
          </tbody>
        </table>
      </div>
      {tripCells.length >= 2 && <p className="text-small text-ink-muted lg:hidden">{t("swipe")}</p>}
    </div>
  );
}
