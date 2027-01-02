import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { SearchSuggest } from "@/components/discovery/search-suggest";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { LocaleSwitch } from "@/components/locale-switch";
import { SearchIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { localePath } from "@/lib/site";
import { AccountControl } from "./account-control";
import { HeaderShell } from "./header-shell";
import { SiteMenu } from "./site-menu";

/** The site pages: listed in the header from 1280px, in the Menu below that (owner 2026-12-10). */
const PAGES = [
  ["/destinations", "destinations"],
  ["/agencies", "agencies"],
  ["/compare", "compare"],
  ["/about", "about"],
  ["/contact", "contact"],
] as const;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2";

/** Switches an overlay class to its solid look once the header sticks (see `HeaderShell`). */
const STUCK_TONE =
  "group-data-[stuck]/header:text-ink group-data-[stuck]/header:hover:bg-muted group-data-[stuck]/header:focus-visible:outline-primary";

/**
 * Public page header (spec 0003; search from spec 0005 AC-19; look from spec 0013). Owner 2026-12-05
 * (replacing round 4's Menu button, which the owner brought back below 1280px on 2026-12-10): the
 * logo with the slogan under it (spec 0019 AC-2), page links (from 1280px, else the Menu), search, currency, the
 * language switch, and the account control (spec 0016 AC-1: "Sign in", or the profile menu with My
 * bookings, which replaced the "Find a trip" pill and the My bookings link), across the full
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
  const th = await getTranslations({ locale, namespace: "home" });
  const tone = overlay
    ? `text-surface hover:bg-surface/15 ${FOCUS} focus-visible:outline-surface ${STUCK_TONE}`
    : `text-ink hover:bg-muted ${FOCUS} focus-visible:outline-primary`;
  const pill = `min-h-11 items-center rounded-pill px-4 text-small font-semibold transition-colors ${tone}`;

  return (
    <HeaderShell overlay={overlay} sticky={site}>
      <div className="flex w-full items-center justify-between gap-4 px-5 py-3 md:px-7.5 xl:px-10">
        <div className="flex min-w-0 items-center gap-6">
          {/* Spec 0019 AC-2 (owner 2026-12-10): the brand's slogan (owner
              2026-12-29) under the logo, outside the home link so the link's name stays "Leal home". The
              long tagline stays the site's description and share image text. */}
          <div className="flex min-w-0 flex-col items-start">
            <Link
              href="/"
              aria-label={t("homeLabel", { brand: brand.name[locale] })}
              className={`inline-flex min-h-11 items-center rounded-control ${FOCUS} ${overlay ? "text-surface focus-visible:outline-surface group-data-[stuck]/header:text-primary group-data-[stuck]/header:focus-visible:outline-primary" : "text-primary focus-visible:outline-primary"}`}
            >
              <Logo className="h-7" />
            </Link>
            <p
              className={`-mt-1.5 text-slogan whitespace-nowrap md:text-[0.75rem] md:leading-snug ${overlay ? "text-surface/85 group-data-[stuck]/header:text-ink-muted" : "text-ink-muted"}`}
            >
              {th("slogan")}
            </p>
          </div>
          {site && (
            <nav aria-label={ts("menuLabel")} className="hidden items-center gap-1 xl:flex">
              {PAGES.map(([href, key]) => (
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
            className={`relative hidden max-w-md min-w-0 flex-1 items-center gap-1 rounded-pill bg-muted p-1 ps-5 ${overlay ? "lg:group-data-[stuck]/header:flex" : "lg:flex"}`}
          >
            <label htmlFor="header-search" className="sr-only">
              {ts("searchLabel")}
            </label>
            <SearchSuggest
              id="header-search"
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
          {/* Owner 2026-12-10: the Menu is back below 1280px, in the place of the phone search icon
              (search trips is its first item), so the header keeps its width at 390px. */}
          {site && (
            <SiteMenu
              label={ts("menu")}
              navLabel={ts("menuLabel")}
              searchLabel={ts("searchLink")}
              links={PAGES.map(([href, key]) => ({ href, label: ts(key) }))}
              buttonClassName={`inline-flex size-11 items-center justify-center rounded-full xl:hidden ${tone}`}
            />
          )}
          {site && <CurrencyPicker locale={locale} tone={overlay ? "light" : "default"} />}
          <LocaleSwitch
            className={`rounded-pill border ${overlay ? "border-surface/40 text-surface focus-visible:outline-surface group-data-[stuck]/header:border-ink/15 group-data-[stuck]/header:text-ink group-data-[stuck]/header:focus-visible:outline-primary" : "border-ink/15 text-ink focus-visible:outline-primary"}`}
          />
          {/* Spec 0016 AC-1: never on checkout, payment return, or booking pages (enclosed checkout). */}
          {site && <AccountControl locale={locale} />}
        </div>
      </div>
    </HeaderShell>
  );
}
