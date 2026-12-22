import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatLocalDate } from "@/lib/departures/time";
import {
  type Period,
  RANGE_PRESETS,
  DEFAULT_RANGE,
  type RangePreset,
} from "@/lib/admin/analytics/period";

// The period links of the dashboard pages: presets as plain links, custom dates as a GET form, so
// both work without JavaScript and every view is a link that can be shared.

export async function PeriodBar({
  period,
  path,
  today,
  query = {},
  defaultRange = DEFAULT_RANGE,
}: {
  period: Period;
  path: string;
  today: string;
  /** Other filters kept in every link. */
  query?: Record<string, string>;
  /** The preset the page shows with no `range` (its link carries none). */
  defaultRange?: RangePreset;
}) {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.period" });
  return (
    <section
      aria-label={t("label")}
      className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card"
    >
      <ul className="flex flex-wrap gap-1">
        {RANGE_PRESETS.map((preset) => {
          const current = period.range === preset;
          return (
            <li key={preset}>
              <Link
                href={{
                  pathname: path,
                  query: { ...query, ...(preset === defaultRange ? {} : { range: preset }) },
                }}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "bg-primary text-surface" : "text-primary hover:bg-primary/5"
                }`}
              >
                {t(`presets.${preset}`)}
              </Link>
            </li>
          );
        })}
      </ul>
      <form method="get" className="flex flex-wrap items-end gap-3">
        {Object.entries(query).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <p className="w-full text-small font-semibold text-ink">{t("custom")}</p>
        <label className="flex flex-col gap-1 text-small text-ink-muted">
          {t("from")}
          <input
            type="date"
            name="from"
            max={today}
            defaultValue={period.range === "custom" ? period.from : ""}
            className="min-h-11 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-small text-ink-muted">
          {t("to")}
          <input
            type="date"
            name="to"
            max={today}
            defaultValue={period.range === "custom" ? period.to : ""}
            className="min-h-11 rounded-control border border-ink-muted/40 bg-surface px-3 text-body text-ink"
          />
        </label>
        <button type="submit" className={buttonClasses("secondary")}>
          {t("apply")}
        </button>
      </form>
      <p className="text-small text-ink-muted">
        {t("showing", {
          from: formatLocalDate(period.from),
          to: formatLocalDate(period.to),
          previousFrom: formatLocalDate(period.previous.from),
          previousTo: formatLocalDate(period.previous.to),
        })}
      </p>
    </section>
  );
}
