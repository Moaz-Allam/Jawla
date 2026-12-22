import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

// A chart's frame (admin dashboard plan): title, a one line subtitle, the legend for two or more
// series, the chart, and "Show as table" with every value, so nothing rests on colour or hover.
// With nothing to plot, the chart still draws at zero (its axes, dates, and empty bars) under a
// short note that says so, so an empty period never looks like a page that failed to load.

export type LegendItem = { label: string; color: string };

export function ChartCard({
  id,
  title,
  subtitle,
  legend = [],
  table,
  tableLabel,
  empty,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  legend?: LegendItem[];
  /** The same numbers as a table. */
  table?: { headers: string[]; rows: (string | number)[][] };
  tableLabel: string;
  /** Shown above the chart, drawn at zero, when there is nothing to plot; hides the table. */
  empty?: string | null;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex min-w-0 flex-col gap-3 rounded-card bg-surface p-4 shadow-card md:p-5"
    >
      <div>
        <h3 id={`${id}-title`} className="text-body font-bold text-ink">
          {title}
        </h3>
        {subtitle && <p className="text-small text-ink-muted">{subtitle}</p>}
      </div>
      {empty && <p className="text-small font-semibold text-ink-muted">{empty}</p>}
      {legend.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-muted">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 rounded-full"
                style={{ background: item.color, height: 4 }}
              />
              {item.label}
            </li>
          ))}
        </ul>
      )}
      {children}
      {!empty && table && table.rows.length > 0 && (
        <details className="text-small">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary">
            {tableLabel}
          </summary>
          <div className="mt-2 max-h-80 overflow-auto">
            <table className="w-full text-start">
              <thead className="border-b border-ink-muted/20 text-ink-muted">
                <tr>
                  {table.headers.map((header) => (
                    <th key={header} scope="col" className="px-2 py-2 text-start font-semibold">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, index) => (
                  <tr key={index} className="border-b border-ink-muted/10 last:border-b-0">
                    {row.map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className={`px-2 py-1.5 ${cellIndex > 0 ? "tabular-nums" : ""}`}
                        dir="auto"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

/**
 * Ranked bars in plain HTML (admin dashboard plan, after Tremor's BarList): a name, a bar on one
 * shared scale, and its value at the end. Sorted by the caller.
 */
export function BarList({
  items,
  label,
  emptyValue = "0",
}: {
  items: {
    key: string;
    label: string;
    value: number;
    display: string;
    href?: string;
    note?: string;
  }[];
  label: string;
  /** With no items: the value shown on the placeholder rows (zero in the list's unit). */
  emptyValue?: string;
}) {
  if (items.length === 0) {
    // Nothing ranked yet: three empty rows at zero, read as "nothing yet", not a loading shimmer.
    return (
      <ul aria-label={label} className="flex flex-col gap-2">
        {[0, 1, 2].map((index) => (
          <li key={index} className="flex flex-col gap-1" aria-hidden="true">
            <div className="flex items-baseline justify-between gap-3 text-small text-ink-muted">
              <span>—</span>
              <span className="tabular-nums">{emptyValue}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-chart-grid" />
          </li>
        ))}
      </ul>
    );
  }
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.key} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3 text-small">
            <span className="min-w-0 truncate text-ink" dir="auto">
              {item.href ? (
                <Link
                  href={item.href}
                  className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {item.label}
                </Link>
              ) : (
                item.label
              )}
              {item.note && <span className="text-ink-muted"> · {item.note}</span>}
            </span>
            <span className="shrink-0 font-semibold text-ink tabular-nums">{item.display}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-chart-grid" aria-hidden="true">
            <div
              className="h-2 rounded-full bg-chart-1"
              style={{ width: `${Math.max(item.value > 0 ? 2 : 0, (item.value / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
