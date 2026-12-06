# 0005. Discovery pages, search, and display currency

**Date**: 2026-10-12
**Status**: Accepted (ratified by owner 2026-10-12)

> Amended by [spec 0016](../0016-account-menu-settings-currency-window.md) (2026-12-06): the picker (AC-20) is a full screen window that needs JavaScript, with 31 currencies, each with its own first rate bounds.

> Decision history (context, options considered, rationale, references, cross check): [rationale.md](rationale.md).

## Summary

Tourists get a real front door: a home page, a trips listing with search, filters, and sort, and one page per destination. Admins choose which trips are featured, upload a hero image and destination images, and give each agency a short title. Prices can also be shown as an estimate in USD, EUR, or GBP from a free daily rates feed, while everything a tourist pays stays in EGP. The work is two slices, so the currency part can slip without touching the pages the brief asks for.

## Requirements

**User stories**:
- As a tourist on a phone, I want to search by destination or trip name and narrow by price and duration, so I find a trip I can afford and fit in.
- As a tourist, I want a page per destination, so I can see what is on offer where I am going.
- As a tourist, I want to see at a glance whether a trip has an open date and seats, so I do not open trips I cannot book.
- As a tourist who thinks in dollars, euros, or pounds, I want an estimate of each price in my currency, while knowing I pay in EGP, so I can judge cost.
- As an admin, I want to feature trips, upload a hero image and destination images, and set each agency's short title, so the home page reflects what we want to promote.
- As a search engine, I want a sitemap and clean canonical pages, so the public pages can be found.

**Acceptance criteria**:

*Slice 06a: discovery core*

- **AC-1**: `/trips` and `/ar/trips` list every trip a visitor may see (published, agency active), 12 per page (`platform.listingPageSize`), newest first by default (newest means `first_published_at`, so republishing cannot lift a trip). The page number is `?page=N`; anything that is not a whole number above 0 counts as 1. Page 1 never redirects (an empty list shows its empty state). The last page is the larger of 1 and the number of matches divided by 12 rounded up; a page past it, or above 10,000, redirects (HTTP 307) to the last page with the other normalized parameters kept and `page` left out when it is 1. The page shows how many trips match ("14 trips") and numbered page links with previous and next.
- **AC-2**: Each trip card shows, in this order: the cover photo (the first photo in the trip's order, alt text is its caption, else the trip title), a "Featured" mark when the trip is flagged (AC-10), the destination and agency name on one line (`name_ar` on Arabic pages when set), the title, the duration, the price per person in EGP (labelled "per adult" when the trip has a child price, as the trip page does), the line "+ mandatory fees paid on site" when any extra cost is mandatory (rule 2), the date line (AC-3), and a "View trip" label. The whole card is one link to the trip page. No rating, booked count, or wishlist appears; from position 09 a compare toggle sits on the cover corner above the link (spec 0008 AC-1, amended 2026-10-14). Cards sit in 1 column below 640 pixels, 2 from 640, 3 from 1024; the first 3 photos load eagerly and the rest lazily, all resized by Next.js for the column width.
- **AC-3**: The date line starts "Next date:" and comes from the database, never from the browser. It is the earliest scheduled departure that is still open for sales (later than now plus `platform.bookingCutoffHours`) and has at least one available seat, chosen among the 60 earliest open departures (the same ones the trip page lists). It shows a day and date in Egypt time ("Sat 18 Oct", with the year when it is not the current Egypt year) followed by "Only N seats left" when N is `platform.lowSeatsThreshold` or fewer, else "N seats available". When the trip has open dates but none has a seat the line says "Sold out". When it has no open date (none created, all cancelled, or all inside the cutoff), or the dates query returns nothing for it, the line says "No dates available yet". Such trips stay in the list in their normal place (owner decision).
- **AC-4**: Search `q` is trimmed, whitespace collapsed, cut to 80 characters, and split into at most 6 words (more are ignored). A trip matches when every word appears anywhere, ignoring case, in at least one of: trip title, summary, destination name, agency name, agency Arabic name. An empty search means no search. A search with no match shows an empty state that repeats the search, offers "Clear search" (which drops only `q`), and on Arabic pages says that trip names are in English.
- **AC-5**: Filters. (a) Destination: chips for every destination that has a visible trip plus "All destinations", alphabetical by name, each a link to `/destinations/<slug>` or `/trips` that keeps `q`, price, duration, and sort; the current one carries `aria-current="page"`. (b) Price: optional minimum and maximum, whole numbers from 0 to 1,000,000, compared with the adult price per person, both ends inclusive; Arabic Indic digits, spaces, and commas in a typed value are accepted; a value that is still not a whole number in range drops only that bound; a minimum above the maximum are swapped. (c) Duration: any of "Under 4 hours" (hours below 4), "4 to 8 hours" (4 up to and including 8), "Over 8 hours" (above 8), "Multi day" (stored as days and nights); several ticked buckets combine with OR and the three kinds of filter combine with AND. Active price and duration filters show as removable chips with a "Clear all" that drops price and duration and keeps `q`, `sort`, and the destination; `q` is not a chip. When filters alone leave no trip the page says "No trips match these filters" with "Clear all". Under the price fields a hint gives the lowest and highest price among the visible trips in scope ("Prices here run from EGP 300 to EGP 4,500", or "Trips here cost EGP 300" when equal), left out when there are none.
- **AC-6**: Sort options are "Newest" (default), "Price: low to high", and "Price: high to low", on the adult price. Ties break by newest then trip id, so pages never repeat or skip a trip. There is no "best", "recommended", or ranked order (rule 2).
- **AC-7**: All listing state lives in the URL (`q`, `min`, `max`, `dur`, `sort`, `page`; `cur` joins in 06b). A parameter counts only when it is valid and not its default; an empty value counts as absent (a GET form without JavaScript always sends empty fields). Invalid values are dropped silently, never an error page, and the address is not redirected to a tidier one. `dur` accepts repeated keys and comma lists; links the app writes use repeated keys. `noindex`, canonical, chips, and analytics read this normalized state. The filter form is a plain GET form that works without JavaScript; applying a filter resets `page`. Reload, back, and a shared link reproduce the same results.
- **AC-8**: `/destinations/<slug>` (and `/ar/...`) shows the destination name as the page heading, its image as a decorative banner when set (else a plain brand colour banner), the number of visible trips, and the same search, filters, sort, and paging as AC-1 to AC-7 with the destination fixed. An unknown slug renders the same localized 404 as an unknown trip. A known destination with no visible trip shows "No trips here yet" with a link to all trips and is `noindex`. The trip page breadcrumb's destination becomes a link to this page.
- **AC-9**: `/` and `/ar` show, in this order: a hero with the tagline "Discover and book trusted experiences across Egypt.", one supporting line "Check live availability and reserve directly online.", and a search field that goes to `/trips?q=`; Featured destinations (AC-11); Featured trips (AC-10); How booking works, Trust, and Support (AC-12). A section with nothing to show is left out (no destination with a trip, no tiles; no visible trip, no featured row). The hero shows the admin's hero image when set, as a decorative image under a flat dark overlay (no gradient) that keeps its text at WCAG AA contrast, else a plain brand colour; no stock photo ships. The page makes no claim about comparison or verification (rule 2).
- **AC-10**: Admins can mark any trip "Featured on home page" in the trip editor (a checkbox saved with the trip's other fields; the editor already asks to save before publishing; audited). The home featured row shows up to 6 trips (`platform.homeFeaturedCount`): visible flagged trips first, newest first, then the newest visible unflagged trips to fill the row. A "Featured" mark appears on every flagged trip's card (home, listing, destination pages) and on no unflagged one. Flagging never makes a trip visible that is not already visible. The row's heading line carries a "See all trips" link to `/trips` at its end side (Klook layout; it stays beside the heading on phones).
- **AC-11**: Featured destinations tiles show every destination that has at least one visible trip (up to `platform.homeDestinationsMax`, 12), alphabetical. Each tile shows the name and "N trips", and links to its destination page. The image (decorative, the name is text beside it) is the destination's own image, else the cover of its newest visible trip, else a brand colour tile. Phones show a horizontally scrolling row; desktop wraps into a grid.
- **AC-12**: Below the featured row the home page has: **How booking works**, four steps (choose a trip; pick a date and see live seats; hold your seats for `platform.holdTtlMinutes` minutes and pay in EGP; get your confirmation on screen straight after payment, and by email when email is configured, `emailStatus().on`). **Trust**: four facts whose numbers come from `platform` (seat counts are live; mandatory fees are shown before you book; free cancellation until `platform.freeCancellationHoursBeforeDeparture` hours before departure; confirmation by email after payment, shown only when email is configured) and a partner agencies row of up to `platform.partnerAgenciesMax` (8) active agencies that have a visible trip, alphabetical, each with its logo when set (else an initials tile), name (`name_ar` on Arabic pages when set), and its title when set; the row does not link anywhere until position 08. **Support**: a WhatsApp link (not agency contact details) when `NEXT_PUBLIC_SUPPORT_WHATSAPP` is set, else the line "WhatsApp support coming soon". No page copy says "verified", "licensed", or "best" on the platform's own authority.
- **AC-13**: Admin content tools, all admin only, `noindex`, each change audited in the same transaction (rule 7): (a) `/admin/home`: upload, replace, or remove the hero image (the browser shrinks the long edge to at most 2000 pixels as JPEG and refuses a result above 5 MB before uploading; stored as `site/hero-<uuid>.jpg`). (b) `/admin/destinations`: list with image thumbnail and the number of visible trips; add a destination (name, slug prefilled from the name, same rules as spec 0003 AC-1); rename; set, replace, or remove its image (long edge at most 1600 pixels, same limits; stored as `destinations/<id>/<uuid>.jpg`); this takes over spec 0003 AC-24. (c) The agency page gains a "Title" field (optional, up to 80 characters, plain text) with a hint that titles state what the agency is, never "best", "verified", or "licensed". (d) The trip editor's featured checkbox (AC-10). A replaced or removed image's old file is deleted after the new path is saved. Audit entries: `trip.updated` (featured), `destination.created`, `destination.renamed`, `destination.updated` (image), `site_settings.updated`, `agency.updated` (title); the audit page gains a "Site settings" entity filter and field labels.
- **AC-14**: The public lists are built from one anonymous read of `trips` (spec 0003 policies and column grants) plus one new function, `api.trips_next_departures`, which is the only new function anonymous callers can execute. A draft, an unpublished trip, a trip of a disabled agency, and any private agency column never appear. Anonymous callers read the new columns only where the data model lists them; they have no insert, update, delete, or truncate right on any new or changed table; `select *` on `trips` and `agencies` still fails for them; every new table has row level security on. Search text is used only in application code and never reaches the database.
- **AC-15**: Home, listing, and destination pages each have a unique title (home "Leal | Trips and experiences across Egypt", listing "Trips in Egypt | Leal", destination "<name> trips | Leal", brand from `brand.ts`, Arabic from `messages`), a meta description (home: the tagline and supporting line; listing: "Browse trips across Egypt from local agencies, with live seats and prices in EGP."; destination: "Trips in <name> from local agencies, with live seats and prices in EGP."), a canonical URL to the page's own address, `en`, `ar`, and `x-default` alternates, and Open Graph title and description (the hero image on home and the destination image on a destination page when set, else none). A listing or destination URL with a valid non default `q`, price, duration, or sort is `noindex, follow`; so is an empty destination page; page 2 and later of an unfiltered list stay indexable with their own canonical. `/sitemap.xml` lists home, `/trips`, every destination with a visible trip, and every visible trip, each in both languages with alternates and a last modified time (a destination's is its newest visible trip's); `/robots.txt` allows public pages, disallows `/admin`, `/staff`, `/login`, `/portal`, `/account`, `/checkout`, `/bookings`, and `/api` (and their `/ar` forms), and names the sitemap.
- **AC-16**: Analytics events carry no personal data and no search text: `homepage_viewed` (existing name) once per home page open with the locale; `search_submitted` when page 1 of the listing or a destination page opens with a valid `q` (query length after normalizing, result count, locale, destination slug or none); `filters_applied` when it opens with a valid non default price, duration, or sort (destination slug or none, has price filter, number of duration buckets, sort, result count). Each fires from a small browser component that receives the counts as props, once per normalized address. Staff pages send none. `q` is stripped from the page address that PostHog events, session replay, and Sentry receive, as `token` already is.
- **AC-17**: Home, listing, destination pages, and the sitemap render on every request, so an unpublish, a sold out departure, or a featured change shows at once. A page makes a fixed number of database reads that does not grow with the number of trips: the visible trips (one), the destinations (one), the site settings (home only), the next dates for the page's trips (one), and in 06b the rates (one). The visible trips read stops at `platform.listingLoadCap` (500); reaching it logs a Sentry error so the loader can move into SQL before trips go missing.
- **AC-18**: Every new public page works at 360, 390, and 430 pixels and on desktop, in English and Arabic right to left, with logical Tailwind classes only, Western digits on Arabic pages, tap targets of at least 44 pixels, text never below 14 pixels, and no horizontal page scroll.
- **AC-19**: The public header gains search: an inline field from 1024 pixels up (left out on home, listing, and destination pages, which have their own field); below that a search icon link to `/trips` (left out on home and listing). The language switch keeps the current path and query. Checkout, payment return, and booking pages keep a minimal header (logo and language) so nothing competes with paying.

*Slice 06b: display currency (owner addition beyond brief §40, decided 2026-10-12)*

- **AC-20**: A currency picker in the public header (not on checkout, payment return, booking, or staff pages) offers EGP, USD, EUR, and GBP (EGP plus `platform.displayCurrencies`). The choice is a three letter code in a cookie `leal_currency` (`__Host-` prefixed on deployments like the booking cookies; `Path=/`, one year, `SameSite=Lax`, `HttpOnly`, `Secure` on deployments), read on the server; any other value counts as EGP; the default is EGP. `setDisplayCurrency` takes a hidden `returnTo` and goes back to it only when it is a path starting with a single `/` (not `//` or `/\`), after removing `min`, `max`, and `cur` from it; otherwise it goes to the locale home. There are no tourist accounts or settings page (brief §15).
- **AC-21**: When the choice is not EGP and rates are fresh (AC-23), every EGP price on cards (home, listing, destination pages) and on the trip page (price row, price card, sticky bottom bar) has a second line "about USD 29" under the EGP amount, never instead of it; the EGP amount is also shown in the price hint (AC-5). Only the adult price is converted. The amount is the EGP price times the stored rate, rounded half up to a whole unit by integer arithmetic (the rate is stored as an integer, never multiplied as a float), formatted with `Intl` using `currencyDisplay: "code"` for the page language with Western digits; below 1 unit it reads "under USD 1". Nothing is converted in the departure picker, checkout, payment, booking pages, emails, or admin screens, and no converted value is stored or sent to the payment provider.
- **AC-22**: Rates come from `https://open.er-api.com/v6/latest/EGP`. An hourly database job (pg_cron and pg_net, secrets in Vault, like the payment recheck) calls `POST /api/cron/refresh-rates` with `Authorization: Bearer <CRON_SECRET>`; any other caller gets 401. The route fetches the feed only when a configured currency has no stored rate or the stored feed next update time has passed; otherwise it answers `due: false`. The fetch times out after 5 seconds and sends no cookie, header, or tourist data. An answer is accepted only when `result` is `success`, `base_code` is `EGP`, its last update time is newer than the stored one (a future time is clamped to now), and every configured currency has a finite rate that is above 0 and, when a stored rate exists, between 0.2 and 5 times it (with none stored, between 0.002 and 0.2 units per EGP); otherwise nothing changes, Sentry gets a warning, and the next hourly call retries. A 429 or timeout counts as a failure.
- **AC-23**: Converted amounts show only while the stored rate's feed update time is at most `platform.ratesMaxAgeDays` (3) days old. When older, or when no rate exists yet, pages show EGP only, the picker keeps working and says estimates are temporarily unavailable, and the refresh route reports a Sentry error on each failed attempt past that age.
- **AC-24**: With a currency other than EGP chosen, the price fields on the listing are in that currency and the URL carries `cur`. A trip is included exactly when its displayed rounded amount (AC-21) lies inside the typed range, so a card showing "about USD 29" is found by a minimum of 29 and not by 30. The URL's `cur` decides the filter and labels the fields while cards keep the cookie currency; `cur=EGP` is dropped; `min` and `max` without `cur` are EGP; a `cur` with no fresh rate drops the price filter and shows a notice. Changing the currency in the picker drops `min`, `max`, and `cur`.
- **AC-25**: Wherever a converted amount shows, one note per page (the listing under the result count, the trip page under the price row) and the picker panel say: it is about, you pay in EGP, rates updated on <date in Egypt time>, with the credit link "Rates by Exchange Rate API" to exchangerate-api.com (the feed's terms require it).
- **AC-26**: `fx_rates` is readable by anyone and written only by `api.apply_fx_rates` (secret key only, used only by the refresh route); no visitor request uses the secret key or starts a fetch; `private.fx_refresh_tick` does nothing when the Vault secrets are missing.

## Decision

**Chosen option**: Option 1: One anonymous read filtered in TypeScript, one definer function for dates, hourly rates refresh

The public lists are one anonymous read of the visible trips (row level security stays the gate) searched, filtered, sorted, and paged in pure TypeScript, with one small definer function for the next open dates; destination pages are real routes; display currency is a labelled estimate from a free daily feed, refreshed by an hourly job into a rates table, built as a second slice.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`)

## Rationale

Reasoning, options, the cross check, and the calls made without asking: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (two migrations: `discovery` in 06a, `display_currency` in 06b):

| Table | Column | Type | Rules |
|---|---|---|---|
| `trips` (extend) | `is_featured` | boolean | not null, default false; admin writes under the existing update grant; anon may read the column; added to the audited columns of `trip.updated`; no guard (it never changes visibility; position 07's column grants must leave it out for agencies) |
| `destinations` (extend) | `image_path` | text | optional; must start with `destinations/<id>/` and exist in bucket `media` as a JPEG up to 5 MB (guard, like the agency logo); anon may read; added to the audited columns |
| `agencies` (extend) | `tagline` | text | optional, 1 to 80 characters (check constraint; the action saves blank as null); anon may read; the `agencies_audit` trigger is recreated with it; shown as "Title" |
| `site_settings` (new, one row) | `id` | boolean | primary key, always true, check `id`; seeded by the migration before its audit trigger exists; no insert or delete grant |
| | `hero_image_path` | text | optional; must match `site/hero-<uuid>.jpg` and exist in bucket `media` as a JPEG up to 5 MB (guard) |
| | `updated_at`, `updated_by` | timestamptz, uuid | set by the guard; anon reads `hero_image_path` only; admin reads and updates; audited |
| `fx_rates` (new, 06b) | `currency` | text | primary key, check in (`USD`, `EUR`, `GBP`); a unit test ties this set to `platform.displayCurrencies`, and adding a currency is a migration |
| | `per_egp_e10` | bigint | required, above 0: units of that currency for 1 EGP times 10,000,000,000 (0.019047 is stored as 190470000), so no float is involved |
| | `source_updated_at`, `source_next_update_at` | timestamptz | required: the feed's own last and next update times |
| | `fetched_at` | timestamptz | required, default now |

Relationships are unchanged (`agencies` 1:N `trips`, `destinations` 1:N `trips`); the new tables stand alone. No index is added: the pilot catalogue is dozens of trips and the loader reads all visible ones.

**Storage**: the admin insert policy on bucket `media` also accepts `destinations/<destination uuid>/<uuid>.jpg` and `site/hero-<uuid>.jpg`; no replace, no update, as in spec 0003.

**Reads** (all through `createPublicClient()`, explicit columns, no session):
- **Visible trips loader** (`src/lib/discovery/`, wrapped in React `cache()` per request): one read of `trips` with `id, slug, title, summary, price_per_person_piasters, child_price_per_person_piasters, duration_hours, duration_days, duration_nights, extra_costs, is_featured, first_published_at, updated_at`, the agency (`id, name, name_ar, logo_path, tagline`), the destination (`id, slug, name, image_path`), and the first photo (`storage_path, caption` of `trip_media` where `kind` is `photo`, ordered by `position, created_at`, one row), ordered by `first_published_at desc, id desc`, limited to 500 rows. Row level security alone decides which trips come back. Search, filters, sort, paging, tiles, partner agencies, price bounds, and the sitemap are pure functions over this array.
- **Destinations**: one read of `destinations` (`id, slug, name, image_path`), so destinations without trips still resolve by slug.
- **Site settings**: one read of `site_settings.hero_image_path` (home only).
- **Next dates**: `api.trips_next_departures(p_trip_ids uuid[], p_cutoff_hours integer)`, `security definer`, `stable`, execute for `anon` only (every new function revokes from `public`, `anon`, `authenticated`, and `service_role` first). It returns one row per visible trip among the ids (published, agency active; more than 48 ids raises `too_many_ids`): `trip_id`, `has_open_dates`, `departure_id`, `departs_at`, `available_seats`. The cutoff is clamped to 0 to 168 hours as `trip_departures` does; among the 60 earliest scheduled departures later than now plus the cutoff it picks the earliest with `available > 0` (via `private.departure_seat_counts`), and returns it null when none has a seat.

**Rates (06b)**: `api.apply_fx_rates(p_rates jsonb, p_source_updated_at timestamptz, p_source_next_update_at timestamptz)`, `security definer`, service role only, all or nothing: refuses `invalid_rates` (a code outside the allowlist, a missing configured code, a non positive or non integer value) and `rate_out_of_range` (outside 0.2 to 5 times the stored rate, or 0.002 to 0.2 units per EGP with none stored), ignores an answer whose update time is not newer than the stored one, and clamps a future update time to now. `private.fx_refresh_tick()` reads Vault `fx_refresh_url` and `reconcile_secret` and posts with `net.http_post`, as `reconcile_tick` does, and is scheduled hourly at minute 25 (`refresh-fx-rates`); it returns quietly when a secret is missing.

**State transitions**: none new.

**URL surface**:

| URL | Params | Notes |
|---|---|---|
| `/`, `/ar` | none | home |
| `/trips`, `/ar/trips` | `q`, `min`, `max`, `cur` (06b), `dur` (repeated or comma list of `under4`, `half`, `full`, `multi`), `sort` (`newest`, `price_asc`, `price_desc`), `page` | listing; there is no `destination` param, destinations are routes |
| `/destinations/<slug>`, `/ar/destinations/<slug>` | same as listing | destination page |
| `/sitemap.xml`, `/robots.txt` | none | |
| `/admin/home`, `/admin/destinations` | none | new admin pages (added to the admin menu) |
| `POST /api/cron/refresh-rates` | none | 06b, bearer secret only, `no-store` |

**API surface** (server actions; Zod parsed; expected failures are `{ ok: false, code }`; every staff action starts with `requireAdmin()` and is listed in `src/lib/actions/guards.test.ts`; admin writes use the admin's own session):

| Action | Kind | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `updateTrip` (extended) | action | existing fields plus `isFeatured` | updated row | admin | existing codes |
| `createDestination` | action | name, slug | id | admin | `slug_taken`, `name_taken`, `invalid_slug` |
| `renameDestination` | action | id, name | updated row | admin | `name_taken`, `not_found` |
| `setDestinationImage` | action | id, path or null | updated row; old file removed | admin | `upload_missing`, `not_found` |
| `setHeroImage` | action | path or null | updated row; old file removed | admin | `upload_missing` |
| `setAgencyTagline` | action | id, tagline | updated row | admin | `tagline_too_long`, `not_found` |
| `prepareMediaUpload` (extended) | action | target `destination` or `hero`, id, contentType, byteSize | storage path | admin | `invalid_type`, `too_large` |
| `setDisplayCurrency` (06b) | action | code, returnTo | sets the cookie, redirects | public | `invalid_currency` (counts as EGP) |

Only `src/lib/fx/` and the refresh route use the secret key, and only for `api.apply_fx_rates` and a read of `fx_rates`.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| home hero | image | `site_settings.hero_image_path` through `mediaUrl`; none means a brand colour |
| home hero | tagline, supporting line, step and trust wording | `messages/*.json` (tagline is the brief §4 positioning; the supporting line drops "Compare" until 09) |
| home, listing | search words | `q`: trim, collapse whitespace, cut to `platform.searchMaxLength` (80), at most `platform.searchMaxWords` (6) |
| listing | limit, offset, last page | `platform.listingPageSize` (12), `(page − 1) × 12`, `max(1, ceil(matches / 12))` over the filtered array |
| listing | matches, order | the loader's array, filtered then sorted by the chosen sort with `first_published_at desc, id desc` as tie break |
| card | cover, alt | the loader's first photo and its caption, else the trip title |
| card | agency name | `agency.name_ar` on Arabic pages when set, else `agency.name` |
| card | duration text | `durationMessage` over hours, days, nights |
| card | price, "per adult" | `price_per_person_piasters` through `formatEgp`; `child_price_per_person_piasters` not null selects "per adult" |
| card | fees line | any `extra_costs` item with `mandatory` true |
| card | date, seats line | `api.trips_next_departures` for the page's trip ids with `platform.bookingCutoffHours`; "only N left" threshold `platform.lowSeatsThreshold`; day format `formatDepartureDay` (Egypt time) |
| card | Featured mark | `is_featured` |
| filters | destination chips | distinct destinations of the loader's array, alphabetical |
| filters | price hint | lowest and highest `price_per_person_piasters` of the array limited to the destination, through `formatEgp` (06b: also converted) |
| filters | duration thresholds | 4 and 8 hours, constants beside the bucket function |
| destination page | name, image, count | the `destinations` row by slug; count of the array's trips with that destination (0 when none) |
| home | featured trips | flagged trips of the array newest first, then unflagged newest first, first `platform.homeFeaturedCount` (6) |
| home | destination tiles | destinations with at least one trip in the array, alphabetical, first `platform.homeDestinationsMax` (12); image `image_path`, else the newest trip's cover |
| home | partner agencies | distinct agencies of the array, alphabetical by the displayed name, first `platform.partnerAgenciesMax` (8) |
| home | step and trust numbers | `platform.holdTtlMinutes`, `platform.freeCancellationHoursBeforeDeparture` |
| home | email wording | `emailStatus().on` from `src/lib/email` |
| home | support link | `whatsAppSupportUrl(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP, message)` with no booking reference; else the "coming soon" line |
| metadata, sitemap | absolute URLs, alternates | `metadataBase` (`src/lib/site.ts`) and `routing` |
| sitemap | last modified | trip `updated_at`; a destination's newest trip `updated_at`; home and `/trips` the newest of all |
| analytics | counts | filtered match count, normalized query length, route locale, destination slug |
| admin | destination slug on create | the name, through the existing slug normalizing |
| admin | visible trip count per destination | the same loader's array (so drafts are never counted) |
| 06b picker | chosen currency | cookie `leal_currency`, valid only when in `platform.displayCurrencies`, else EGP |
| 06b | rate | `fx_rates.per_egp_e10` of that currency |
| 06b | rounded amount | `floor((price_piasters × rate_e10 + 5 × 10^11) / 10^12)` in `BigInt` (round half up of `price_piasters / 100 × rate`) |
| 06b | filter bounds in piasters | a trip is in range when `min ≤ amount ≤ max`: lowest piasters `ceil((min × 10^12 − 5 × 10^11) / rate_e10)`, highest `ceil(((max + 1) × 10^12 − 5 × 10^11) / rate_e10) − 1`; the same function that rounds the card |
| 06b | "updated on" date | `fx_rates.source_updated_at` as an Egypt date |
| 06b | stale or missing | `platform.ratesMaxAgeDays` against `source_updated_at` |
| 06b | refresh due | `fx_rates.source_next_update_at` and missing configured codes |
| 06b | feed address | a constant in `src/lib/fx/feed.ts` |
| 06b | return target after choosing | hidden `returnTo`, validated as in AC-20 |

**Key invariants**:
- A list shows a trip only when it is visible to an anonymous caller (published, agency active), by row level security, never by app code; the featured flag changes order and marks, never visibility.
- Seat and date facts on cards come from the same database counting as the trip page picker (`private.departure_seat_counts`); the browser computes none (rules 1 and 2).
- A card never hides a mandatory fee that the trip page shows, and says "per adult" exactly when the trip page does (rule 2).
- Display currency is display only: no stored amount, booking snapshot, payment amount, email, or admin screen carries a converted value, and EGP is always shown with it.
- Search text is never stored, never sent to the database, and never sent to analytics, error reports, or session replay.
- Stored rates change only through `api.apply_fx_rates`, inside the band, newer answers only; a failed refresh never overwrites a good rate; no visitor request can start a fetch.

**Security model**:
- **Public reads** run as `anon` with the publishable key; visibility is row level security plus column grants (spec 0003). The loader is one table read, so it cannot read more than a visitor already can. `trips_next_departures` is definer (anon cannot read departures) and repeats the visibility test by hand like `trip_departures`; pgTAP runs it as `anon` against drafts, unpublished trips, and disabled agencies.
- **Admin** writes go through the admin's own session under existing policies and guards; the new guards check image paths against the bucket as the agency logo guard does. Storage insert is allowed only into the four folders.
- **Secret key** is used only by the refresh route, a system job behind a bearer secret, for `api.apply_fx_rates` and a read of `fx_rates`. No visitor path uses it. The feed call is a plain GET with no cookie or tourist data, so the rates provider learns nothing about visitors.
- **Content**: agency titles, destination names, and search text are rendered escaped (rule 11); the sitemap escapes `<`.
- **Open redirect**: `setDisplayCurrency` accepts only a same site path (AC-20).
- **Abuse**: the lists are public and read the database per request. Input is capped (80 characters, 6 words, page clamps, a 500 row load cap); the G1 agenda item "cache or rate limit the public pages" now also covers these routes, and cached HTML must vary on the currency cookie (see Follow-up).
- **Privacy**: the currency cookie holds a three letter code; no account, no identifier. No new personal data is collected.

**Configuration required**:
- `src/config/platform.ts` gains `listingPageSize` (12), `listingLoadCap` (500), `homeFeaturedCount` (6), `homeDestinationsMax` (12), `partnerAgenciesMax` (8), `searchMaxLength` (80), `searchMaxWords` (6), and in 06b `displayCurrencies` (`USD`, `EUR`, `GBP`) and `ratesMaxAgeDays` (3).
- No new environment variable and no new secret value. Owner step in 06b: add the Supabase Vault secret `fx_refresh_url` (`https://leal.world/api/cron/refresh-rates`) next to `reconcile_url` and `reconcile_secret` (the same `CRON_SECRET` is the bearer). `NEXT_PUBLIC_SUPPORT_WHATSAPP` already exists (owner step S7). The feed needs no key.
- Locally and in CI the route is not called by any job; `npm run db:seed` writes sample rates so estimates show, and tests set rates by SQL.
- Owner content steps after the build: upload the hero image, destination images, flag featured trips, enter agency titles.

**Critical test scenarios** (each maps to an acceptance criterion; database tests run as `role anon` and as admin, never as `postgres`):
- Happy path: with seeded published trips in two destinations, the home page shows tiles, a featured row (flagged first), steps, trust, and support in both languages; a search for "safari" and a destination page narrow correctly; a card shows its next date and seats, verifies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-8**, **AC-9**, **AC-10**, **AC-11**, **AC-12**
- Failure case: a draft, an unpublished trip, and a trip of a disabled agency appear in no list, tile, count, sitemap, or price hint; a 5,000 character `q` is cut; a sold out trip and a no dates trip show their plain labels; page 1 of an empty list does not redirect and a huge `page` redirects to the last page, verifies **AC-1**, **AC-3**, **AC-4**, **AC-7**, **AC-14**, **AC-17**
- Filters: price inclusive ends, swapped bounds, Arabic digits, an empty field from a form, each duration bucket on the boundaries 3.5, 4, 8, 8.5 hours and a days and nights trip, destination plus price plus duration together, sort ties never repeat a trip across pages, verifies **AC-5**, **AC-6**, **AC-7**
- Featured: two flagged trips lead the row and fill with newest to 6; unflagging removes the mark; a flagged draft does not appear, verifies **AC-10**
- Auth/permission: anon cannot insert or update any new table or column, cannot write `fx_rates`, cannot run `apply_fx_rates`; a non admin cannot upload into `site/` or `destinations/`; `select *` on trips still refused; `trips_next_departures` as anon returns nothing for a draft, clamps a negative cutoff, refuses more than 48 ids, verifies **AC-14**, **AC-26**
- Admin content: hero, destination image, rename, add, agency title, featured flag each write one audit entry with the named verb and remove replaced files; a path outside its folder or missing from the bucket is refused, verifies **AC-13**
- SEO: filtered, sorted, searched, and empty destination pages are `noindex`, page 2 of an unfiltered list is indexable, the sitemap lists only visible URLs in both languages, robots disallows staff paths, verifies **AC-15**
- Analytics and scrubbing: the three events fire once per normalized address with counts only; none on staff pages; a `/trips?q=anna` address reaches PostHog capture, replay meta, and Sentry without `q`, verifies **AC-16**
- Layout: at 360, 390, and 430 pixels in English and Arabic there is no horizontal scroll, tap targets are 44 pixels, digits are Western, the header search and language switch behave per AC-19, verifies **AC-18**, **AC-19**
- Currency (06b): picker sets the cookie and returns to a same site path only (`//evil.example` goes home); a trip priced EGP 1,500 at 0.019 shows "about USD 29" (28.5 rounds up), a minimum of 29 includes it and 30 excludes it; checkout and booking show no conversion; rates older than 3 days or missing show EGP only; the note and credit link show once per page, verifies **AC-20**, **AC-21**, **AC-23**, **AC-24**, **AC-25**
- Refresh (06b): a call without the bearer gets 401; not due answers `due: false` without a fetch; a 429, a timeout, `result: error`, a missing currency, a zero rate, a 50 times jump, and an older update time each keep the old rates and report; a good answer stores rates and times; the feed request carries no cookie, verifies **AC-22**, **AC-26**

## Build plan

Tracer bullet, in two lettered slices (build plan rule "split into lettered positions"): 06a threads the listing from the migration to the page and thickens it, then builds the home page and admin content; 06b adds the currency on top and can slip without touching 06a. Risky paths are tests first (`context/code-standards.md`). UI tasks build from `docs/design/README.md` (owner's Klook screenshots for home, destination, and listing), `context/ui-tokens.md` and `ui-rules.md`; check `context/ui-registry.md` first and add rows after.

*Slice 06a: discovery core*

1. pgTAP tests first, then migration `discovery`: the three columns, `site_settings` with its seeded row (before its audit trigger), grants (`revoke` from `public`, `anon`, `authenticated`, `service_role` then exact grants, anon column reads for the new columns), guards (destination image, hero image, tagline), the storage folder allowlist, audit triggers (recreate `agencies_audit` with `tagline`; add `image_path` and `is_featured` to the destination and trip audit columns), and `api.trips_next_departures`. Tests run as `anon` and as admin and cover the matrix, visibility cases, guard refusals, storage policies, audit entries and verbs, the dates function (sold out versus no dates, cutoff and cancelled departures, clamp, the 48 id limit, the 60 date window), and the `005` allowlist. Satisfies **AC-3**, **AC-10**, **AC-13**, **AC-14**
2. Regenerate `database.types.ts`; add the `platform` settings; new error codes in `src/lib/db/errors.ts`; message namespaces for home, listing, destination, filters, header search, and admin pages in both `messages/*.json` (Arabic copy flagged for the native review). Supports **AC-18**
3. Pure logic with unit tests in `src/lib/discovery/`: URL parameter parse and normalize (every AC-7 and AC-5 rule, digits, empty values) and rebuild with changes, search words and matching, duration buckets, sort, paging and last page, the card view model and date line, featured row, destination tiles, partner agencies, price hint, metadata and `noindex` decisions, sitemap entries, initials tile. Satisfies **AC-1**, **AC-3**, **AC-4**, **AC-5**, **AC-6**, **AC-7**, **AC-10**, **AC-11**, **AC-12**, **AC-15**
4. Loaders and actions: the visible trips loader (one read, cap with Sentry error, React `cache()`), destinations and settings reads, the dates wrapper; `createDestination`, `renameDestination`, `setDestinationImage`, `setHeroImage`, `setAgencyTagline`, `updateTrip` with `isFeatured`, `prepareMediaUpload` targets; each action added to the guards test; `q` added to the stripped parameters. Satisfies **AC-10**, **AC-13**, **AC-14**, **AC-16**, **AC-17**
5. UI, thin thread: `/trips` with the search field, cards (cover, title, price), numbered pages, and the header search; `await connection()`. Satisfies **AC-1**, **AC-2**, **AC-4**, **AC-17**, **AC-19**
6. UI, thicken the listing: date and seats line, fees line, Featured mark, filter panel (`details` and a GET form), sort, active chips, empty states, price hint, destination chips, grid and eager images. Satisfies **AC-2**, **AC-3**, **AC-5**, **AC-6**, **AC-7**, **AC-18**
7. Destination pages with banner and count, 404 and empty states, and the trip page breadcrumb link. Satisfies **AC-8**
8. Home page: hero, tiles, featured row, steps, trust with partner agencies, support. Satisfies **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-18**
9. Admin UI: `/admin/home`, `/admin/destinations`, featured checkbox in the trip editor, agency title field with hint, admin menu entries, audit page entity filter and labels. Satisfies **AC-10**, **AC-13**
10. SEO and analytics: metadata for the three pages, `noindex` rules, `sitemap.ts`, `robots.ts`, the three events through `src/lib/observability/analytics.ts`, the scrub tests across PostHog, replay, and Sentry. Satisfies **AC-15**, **AC-16**
11. End to end at 390px, English and Arabic, on `next start`: home sections, search, filters, destination page, a card's date line, featured flag and mark, unpublish gone from every list at once, hero upload and fallback, sitemap, header search, an anonymous probe. Satisfies **AC-1** to **AC-19**
12. Docs: `context/architecture.md` (discovery reads, the dates function, the load cap), `context/code-standards.md` (public list rules), `context/ui-registry.md`, `docs/design/README.md` (Featured mark deviation, header search), `progress-tracker.md`; flag for `/sync`. Supports **AC-14**, **AC-18**

*Slice 06b: display currency*

13. pgTAP tests first, then migration `display_currency`: `fx_rates`, grants and policy, `api.apply_fx_rates` (allowlist, band, older answer, future time, all or nothing), `private.fx_refresh_tick` and its hourly job. Satisfies **AC-22**, **AC-23**, **AC-26**
14. `src/lib/fx/` and the route: feed client (GET, 5 second timeout, strict parse), the `BigInt` conversion and bounds helpers, staleness, the refresh route with the bearer check, Sentry reporting; unit tests for every failure in the Refresh scenario and the exact 28.5 case. Satisfies **AC-21**, **AC-22**, **AC-23**, **AC-26**
15. Cookie and picker: `setDisplayCurrency` with the return target rules, picker in the public header with the note, date, and credit link, `PriceBlock` (EGP with the "about" line) used by cards, home, destination pages, and the trip page price row, card, and bar. Satisfies **AC-20**, **AC-21**, **AC-25**
16. Price filter in the chosen currency (`cur`, reset on change, the bounds rule, shared link behaviour). Satisfies **AC-24**
17. `db:seed` sample rates and end to end for currency with rates set by SQL. Satisfies **AC-20** to **AC-25**
18. Docs: architecture, code-standards, ui-registry, progress-tracker, owner step for the Vault secret; flag for `/sync` (project overview currency sentence, AGENTS.md services row, decline records). Supports **AC-26**

## Consequences

**Positive**:
- The brief's P0 pages (home, listing, search, filters) exist, and the destination routes give each place its own address and a clean place to land from search engines.
- Lists use row level security as the gate and almost no new SQL: a mistake in a filter cannot publish a draft, and the list logic is plain TypeScript with fast unit tests.
- Cards tell the truth about dates and seats using the same counting as checkout, so a tourist is not sent to a page that cannot be booked.
- Rates refresh on a schedule, not on visitor traffic, with no secret key on the visitor path.
- The currency slice is separable; if time runs out only it moves.

**Negative / tradeoffs**:
- The position is far larger than one working day (three admin screens, two migrations, a rates feed) with launch on October 21. The slicing makes the cut visible but does not make the work smaller.
- Display currency overrides brief §40 (multi currency out of scope) and project overview §1 (EGP only), by owner decision. A tourist may later compare "about USD 29" with a card statement in another amount; the "about", the EGP line, and the date are the only mitigation.
- The free feed has no uptime promise and its terms say plans can end without notice; rates are "informational". The design tolerates outages (stored rate, 3 day limit) but not the feed disappearing for good, which needs a swap of one file (the CC0 feed is the known fallback).
- Every list request reads all visible trips (up to 500) and filters in the application. That is cheap for dozens of trips and wrong at thousands; the cap and its Sentry error mark the moment to move the loader into SQL.
- Rates refresh needs the owner's Vault secret (with the payment recheck secrets); until it is set, estimates never appear (the site stays correct, EGP only).
- Search is substring matching with no typo tolerance, no stemming, and English only content, so an Arabic query finds nothing.
- Pages render on every request and hit the database each time; public traffic spikes cost database time until the G1 caching and rate limit item lands.
- Featured is a manual choice, nobody reviews it for fairness between agencies; the "Featured" mark is an owner approved exception to the design reference's "no badges" deviation.
- The sitemap and indexable listing expose test data until gate G3 wipes it, as trip pages already do.
- Admin must upload images; until they do, tiles use a trip cover or a plain colour, which looks bare.
- There is still no public footer and no legal pages (Q22).

**Neutral**:
- Spec 0003's 02b loses AC-24 (destinations admin) and the sitemap and robots half of AC-23 to this spec; JSON-LD stays in 02b.
- `api` gains two definer functions (`trips_next_departures`, `apply_fx_rates`); pgTAP `005` grows.
- Rule 4 gains no new door; the rates feed is a module with no secret and no money movement.

## Follow-up

- [ ] Owner, after the build: upload the hero image and destination images, flag featured trips, enter agency titles; in 06b add the Vault secret `fx_refresh_url`.
- [ ] `/sync`: decision log row (guest display currency overrides brief §40 and project overview §1; EGP charged; ExchangeRate-API Open Access; destination routes; featured flag with newest fallback; listing filtered in TypeScript with a 500 trip cap), AGENTS.md services row (ExchangeRate-API, no key), project overview §1 currency sentence, build plan rows for 02b (AC-23 sitemap and robots and AC-24 moved here) and 06 (two slices).
- [ ] `/sync`: record in AGENTS.md the declined MCP `@exchangerateapi/mcp-server` (unconfirmed publisher) and note the skill `pp-exchangerate-api` was offered, the owner asked to install it, and the assistant did not run a third party installer; if the owner installs it, review its `SKILL.md` line by line and record the commit as for the other project skills.
- [ ] Spec 0003: AC-11's "plain text until 06" breadcrumb and the header note "search arrives at 06" are replaced by AC-8 and AC-19 here; update in place when 06a lands.
- [ ] G1 agenda: caching or rate limiting the public pages now covers `/`, `/trips`, `/destinations`; any cache must vary on the `leal_currency` cookie.
- [ ] G3: read ExchangeRate-API's terms again before live (shared Vercel addresses can hit its 429 limit; the public `fx_rates` table should not count as redistribution, confirm); consider moving the listing into SQL with `pg_trgm` if the catalogue passes a few hundred trips.
- [ ] Position 07: agency column grants on `trips` must leave `is_featured` out.
- [x] Position 09 adds the Compare toggle to the cards and restores "Compare trips" to the hero line (2026-11-19, spec 0008).
- [ ] Position 08 links the partner agencies row and the trip page agency block to the agency page.
- [ ] Position 12 turns the support band into the real WhatsApp button with the final number (S7).
- [ ] Owner: Arabic copy review for the new strings (build plan track "Arabic UI copy review").
- [ ] Open: legal pages and a footer (Q22).
- [ ] If the feed's terms change, swap `src/lib/fx/feed.ts` for the CC0 fawazahmed0 feed (two mirrors); the schema and the rest do not change.
