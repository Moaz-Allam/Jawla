import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { LocaleSwitch } from "@/components/locale-switch";
import { ArrowEndIcon, MenuIcon, SearchIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { localePath } from "@/lib/site";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * Public page header (spec 0003; search from spec 0005 AC-19; look from spec 0013). Spec 0013 round
 * 4, AC-24: one header with the same items on every browse and detail page: the "Menu" button (three
 * lines and its word), the logo, search (a pill from 1024px, an icon below), "Agencies" (from
 * 1280px), currency, the language switch, and the peach "Find a trip" pill (from 768px). `overlay`
 * sits in white over a full photo hero (home and the browse page hero). `checkout` (checkout, payment
 * return, booking pages) keeps only the logo and the language switch: an enclosed checkout.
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
  const search = site ? "full" : "none";
  const currency = site;
  const nav = site;
  const t = await getTranslations({ locale, namespace: "trip.header" });
  const ts = await getTranslations({ locale, namespace: "discovery.header" });
  const tone = overlay
    ? `text-surface hover:bg-surface/15 ${FOCUS} focus-visible:outline-surface`
    : `text-ink hover:bg-muted ${FOCUS} focus-visible:outline-primary`;
  const pill = `min-h-11 items-center rounded-pill px-4 text-small font-semibold transition-colors ${tone}`;

  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-20" : "bg-bg"}>
      <div className="mx-auto flex max-w-page items-center justify-between gap-4 px-4 py-3 lg:px-8">
        <div className="flex items-center gap-2">
          {nav && (
            // Spec 0013: the reference's Menu button; a `details` panel, so it works without JavaScript.
            <details className="group/menu relative">
              <summary
                className={`flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-pill ps-1.5 pe-3 text-small font-semibold sm:pe-4 [&::-webkit-details-marker]:hidden ${tone}`}
              >
                <span
                  className={`grid size-8 place-items-center rounded-full ${overlay ? "bg-surface text-ink" : "bg-primary text-surface"}`}
                >
                  <MenuIcon className="size-4" />
                </span>
                {/* AC-24: the word shows at every width, so the button says what it is. */}
                <span>{ts("menu")}</span>
              </summary>
              <nav
                aria-label={ts("menuLabel")}
                className="absolute start-0 top-full z-30 mt-2 flex w-64 flex-col rounded-card bg-surface p-3 shadow-float"
              >
                {(
                  [
                    ["/", "home"],
                    ["/trips", "trips"],
                    ["/destinations", "destinations"],
                    ["/agencies", "agencies"],
                    ["/compare", "compare"],
                    ["/about", "about"],
                    ["/contact", "contact"],
                  ] as const
                ).map(([href, key]) => (
                  <Link
                    key={key}
                    href={href}
                    className="flex min-h-11 items-center rounded-field px-4 font-display text-lead font-semibold text-ink hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {ts(key)}
                  </Link>
                ))}
                {/* AC-24: phones have no room for the currency in the bar; it lives here. */}
                {currency && (
                  <div className="mt-2 border-t border-ink-muted/20 pt-2 sm:hidden">
                    <CurrencyPicker locale={locale} inline />
                  </div>
                )}
              </nav>
            </details>
          )}
          <Link
            href="/"
            aria-label={t("homeLabel", { brand: brand.name[locale] })}
            className={`inline-flex min-h-11 items-center rounded-control ${FOCUS} ${overlay ? "text-surface focus-visible:outline-surface" : "text-primary focus-visible:outline-primary"}`}
          >
            <Logo className="h-7" />
          </Link>
        </div>

        {search === "full" && (
          <form
            action={localePath(locale, "/trips")}
            method="get"
            role="search"
            className="hidden max-w-md flex-1 items-center gap-1 rounded-pill bg-muted p-1 ps-5 lg:flex"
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
          {search !== "none" && (
            <Link
              href="/trips"
              aria-label={ts("searchLink")}
              className={`inline-flex size-11 items-center justify-center rounded-full lg:hidden ${tone}`}
            >
              <SearchIcon />
            </Link>
          )}
          {nav && (
            <Link href="/agencies" className={`hidden xl:inline-flex ${pill}`}>
              {ts("agencies")}
            </Link>
          )}
          {currency && (
            <div className="hidden sm:block">
              <CurrencyPicker locale={locale} tone={overlay ? "light" : "default"} />
            </div>
          )}
          <LocaleSwitch
            className={`rounded-pill border ${overlay ? "border-surface/40 text-surface focus-visible:outline-surface" : "border-ink/15 text-ink focus-visible:outline-primary"}`}
          />
          {nav && (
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
    </header>
  );
}
