import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { LocaleSwitch } from "@/components/locale-switch";
import { HeaderShell } from "./header-shell";
import { ArrowEndIcon, SearchIcon, TicketIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { localePath } from "@/lib/site";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2";

/** Switches an overlay class to its solid look once the header sticks (see `HeaderShell`). */
const STUCK_TONE =
  "group-data-[stuck]/header:text-ink group-data-[stuck]/header:hover:bg-muted group-data-[stuck]/header:focus-visible:outline-primary";

/**
 * Public page header (spec 0003; search from spec 0005 AC-19; look from spec 0013). Owner 2026-12-05
 * (replacing round 4's Menu button): the logo, page links (from 1280px), search, My bookings (spec
 * 0012), currency, the language switch, and the "Find a trip" pill (from 768px), across the full
 * width. `overlay` sits in
 * white over a full photo hero, then sticks in its solid look once the hero scrolls away; its search
 * shows only then (the hero has its own). Other site pages stick from the start. `checkout`
 * (checkout, payment return, booking pages) keeps only the logo and the language switch: an
 * enclosed checkout.
 */
export async function PublicHeader({
  locale,
  variant = "site",
  overlay = false,
}: {
  locale: AppLocale;
  variant?: "site" | "checkout";
  /** Over a full photo hero: transparent, white text (spec 0013 AC-6). */
  overlay?: boolean;
}) {
  const site = variant === "site";
  const ts = await getTranslations({ locale, namespace: "discovery.header" });
  const t = await getTranslations({ locale, namespace: "trip.header" });
  const tone = overlay
    ? `text-surface hover:bg-surface/15 ${FOCUS} focus-visible:outline-surface ${STUCK_TONE}`
    : `text-ink hover:bg-muted ${FOCUS} focus-visible:outline-primary`;
  const pill = `min-h-11 items-center rounded-pill px-4 text-small font-semibold transition-colors ${tone}`;

  return (
    <HeaderShell overlay={overlay} sticky={site}>
      <div className="flex w-full items-center justify-between gap-4 px-5 py-3 md:px-7.5 xl:px-10">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            aria-label={t("homeLabel", { brand: brand.name[locale] })}
            className={`inline-flex min-h-11 items-center rounded-control ${FOCUS} ${overlay ? "text-surface focus-visible:outline-surface group-data-[stuck]/header:text-primary group-data-[stuck]/header:focus-visible:outline-primary" : "text-primary focus-visible:outline-primary"}`}
          >
            <Logo className="h-7" />
          </Link>
          {site && (
            <nav aria-label={ts("menuLabel")} className="hidden items-center gap-1 xl:flex">
              {(
                [
                  ["/destinations", "destinations"],
                  ["/agencies", "agencies"],
                  ["/compare", "compare"],
                  ["/about", "about"],
                  ["/contact", "contact"],
                ] as const
              ).map(([href, key]) => (
                <Link key={key} href={href} className={`inline-flex ${pill}`}>
                  {ts(key)}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {site && (
          <form
            action={localePath(locale, "/trips")}
            method="get"
            role="search"
            className={`hidden max-w-md min-w-0 flex-1 items-center gap-1 rounded-pill bg-muted p-1 ps-5 ${overlay ? "lg:group-data-[stuck]/header:flex" : "lg:flex"}`}
          >
            <label htmlFor="header-search" className="sr-only">
              {ts("searchLabel")}
            </label>
            <input
              id="header-search"
              type="search"
              name="q"
              maxLength={platform.searchMaxLength}
              placeholder={ts("searchPlaceholder")}
              className="min-h-10 w-full rounded-pill bg-transparent text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            <button
              type="submit"
              aria-label={ts("searchButton")}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <SearchIcon className="size-4" />
            </button>
          </form>
        )}

        <div className="flex items-center gap-1">
          {site && (
            <Link
              href="/trips"
              aria-label={ts("searchLink")}
              className={`size-11 items-center justify-center rounded-full ${overlay ? "hidden max-lg:group-data-[stuck]/header:inline-flex" : "inline-flex lg:hidden"} ${tone}`}
            >
              <SearchIcon />
            </Link>
          )}
          {site && (
            // Spec 0012 AC-13: My bookings on every public page (an icon below 640px, as there is no
            // phone menu since 2026-12-05).
            <Link
              href="/bookings"
              aria-label={ts("myBookings")}
              className={`inline-flex min-w-11 justify-center gap-2 max-sm:px-0 ${pill}`}
            >
              <TicketIcon className="size-5 shrink-0" />
              <span className="hidden sm:inline" aria-hidden>
                {ts("myBookings")}
              </span>
            </Link>
          )}
          {site && <CurrencyPicker locale={locale} tone={overlay ? "light" : "default"} />}
          <LocaleSwitch
            className={`rounded-pill border ${overlay ? "border-surface/40 text-surface focus-visible:outline-surface group-data-[stuck]/header:border-ink/15 group-data-[stuck]/header:text-ink group-data-[stuck]/header:focus-visible:outline-primary" : "border-ink/15 text-ink focus-visible:outline-primary"}`}
          />
          {site && (
            // Spec 0013: the reference's "Plan a Trip" pill, pointing at every trip.
            <Link
              href="/trips"
              className="group ms-1 hidden min-h-11 items-center gap-2 rounded-pill bg-primary ps-4 pe-1.5 text-small font-semibold text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:inline-flex"
            >
              {ts("findTrip")}
              <span className="grid size-8 place-items-center rounded-full bg-surface text-primary transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5">
                <ArrowEndIcon className="size-4" />
              </span>
            </Link>
          )}
        </div>
      </div>
    </HeaderShell>
  );
}
