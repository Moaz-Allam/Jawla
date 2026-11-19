import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { LocaleSwitch } from "@/components/locale-switch";
import { SearchIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { localePath } from "@/lib/site";

/**
 * Public page header (spec 0003; search from spec 0005 AC-19): the logo, search, and the language
 * switch. `full` (trip pages): an inline search field from 1024px and a search icon below it.
 * `icon` (destination and agency pages, which have their own field): the icon on phones only. `none`
 * (home, listings, checkout, payment return, booking pages): nothing competes with the page.
 */
export async function PublicHeader({
  locale,
  search = "none",
  currency = false,
  nav = false,
}: {
  locale: AppLocale;
  search?: "none" | "icon" | "full";
  /** The display currency picker (spec 0005 AC-20): discovery and trip pages only. */
  currency?: boolean;
  /**
   * The "Agencies" link (spec 0006 AC-6), from 640px up: phones have no room beside the search icon,
   * the currency picker, and the language switch. Off on checkout, payment return, and booking pages,
   * which keep their minimal header.
   */
  nav?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "trip.header" });
  const ts = await getTranslations({ locale, namespace: "discovery.header" });

  return (
    <header className="border-b border-ink-muted/20 bg-surface">
      <div className="mx-auto flex max-w-page items-center justify-between gap-4 px-4 py-1.5 lg:px-6">
        <Link
          href="/"
          aria-label={t("homeLabel", { brand: brand.name[locale] })}
          className="inline-flex min-h-11 items-center rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Logo className="h-7" />
        </Link>

        {search === "full" && (
          <form
            action={localePath(locale, "/trips")}
            method="get"
            role="search"
            className="hidden max-w-md flex-1 items-center gap-2 lg:flex"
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
              className="min-h-11 w-full rounded-control border border-ink-muted/40 bg-bg px-4 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            />
            <button
              type="submit"
              aria-label={ts("searchButton")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-primary text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <SearchIcon />
            </button>
          </form>
        )}

        <div className="flex items-center gap-1">
          {search !== "none" && (
            <Link
              href="/trips"
              aria-label={ts("searchLink")}
              className="inline-flex size-11 items-center justify-center rounded-control text-primary hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:hidden"
            >
              <SearchIcon />
            </Link>
          )}
          {nav && (
            <Link
              href="/agencies"
              className="hidden min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:inline-flex"
            >
              {ts("agencies")}
            </Link>
          )}
          {currency && <CurrencyPicker locale={locale} />}
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}
