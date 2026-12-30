import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { customTripsOpen } from "@/lib/custom-trips/queries";

/**
 * The way from the site's own trips to a custom one (spec 0033 AC-25): on home, and at the end of the trips
 * list, where an empty search also ends. Only while custom trips are on for everyone.
 */
export async function CustomTripsEntry({
  locale,
  className,
}: {
  locale: AppLocale;
  /** The row it stands in, so nothing is left behind when it is hidden. */
  className: string;
}) {
  if (!(await customTripsOpen())) return null;
  const t = await getTranslations({ locale, namespace: "customTrips.entry" });
  return (
    <div className={className}>
      <section
        aria-labelledby="custom-trips-entry"
        className="flex w-full max-w-225 flex-col items-start gap-5 rounded-card bg-sky p-6 md:flex-row md:items-center md:justify-between md:gap-10 md:p-10"
      >
        <div className="flex flex-col gap-2">
          <h2
            id="custom-trips-entry"
            className="font-display text-h3 font-semibold tracking-display text-balance text-ink md:text-h3-md"
          >
            {t("title")}
          </h2>
          <p className="max-w-prose text-body text-ink">{t("body")}</p>
        </div>
        <Link href="/custom-trips" className={buttonClasses("primary", "w-full shrink-0 sm:w-fit")}>
          {t("button")}
        </Link>
      </section>
    </div>
  );
}
