# 0018. Search visibility: structured data, Arabic text, IndexNow, and the SEO plan

**Date**: 2026-12-06
**Status**: Accepted (merged 2026-12-06, PR #36; position 15; owner request 2026-12-06, after launch; owner OK 2026-12-06, "ok"). Live checks still open: AC-9 Rich Results Test and AC-18 PageSpeed on a trip page, once production lists one
**Builds on**: `docs/research/2026-12-06-seo-research.md`; specs 0003 (trip page metadata), 0005 (discovery
metadata, sitemap, robots), 0006 (agency pages), 0013 (public pages)

## Summary

Leal should reach the top 5 to 6 results for brand searches ("Leal Egypt", an agency's name plus Leal)
and for long tail searches that name an activity and a place, in English and Arabic ("Luxor day trip
from Hurghada", «رحلة سفاري الغردقة»). Head terms such as "Egypt tours" are not the target. The
basics from brief §34 are already built (titles, descriptions, canonical URLs, language alternates,
sitemap, robots). This spec adds what is still missing:

1. **Structured data** (JSON-LD: a block of facts in the page that search engines read) on the home,
   trip, destination, and agency pages, built from the same database read as the page.
2. **Arabic text on Arabic pages**: optional Arabic title, summary, and description on trips and an
   Arabic name on destinations. This is **one migration** (owner chose it 2026-12-06).
3. **IndexNow**: Bing and Yandex hear about a trip the moment it is published, changed, or hidden.
4. **The duplicate host**: `jawla-coral.vercel.app` (Vercel's automatic address for this project)
   redirects to `leal.world`, the only host.
5. **A checklist and plan for the owner** (15b): Search Console, Bing, Ahrefs Free, a starter keyword
   list in English and Arabic, the destination guide plan, and how positions get measured.

Brief §34 asked for basic SEO only, and §41 puts "more advanced SEO" in P2. The owner brought it
forward as position 15.

## Owner decisions (2026-12-06)

| Question | Answer |
|---|---|
| Skills | Vendor only the `SKILL.md` files of `seo-audit`, `schema`, `ai-seo`, `content-strategy` from `coreyhaines31/marketingskills`, after a line by line review, pinned to a commit, recorded in AGENTS.md. No `claude-seo` plugin, no `npx skills add` |
| Keyword data | DataForSEO, pay per call, when the content work starts. The owner creates the account; its key never enters the repo; any MCP server goes in user scope |
| Content | AI drafts of destination guides and trip texts in English **and** Arabic, reviewed and approved by the owner before publishing. Nothing copied from agency sites or other marketplaces |
| AI crawlers | Search and training crawlers both stay allowed. No change to robots |
| Arabic pages | **Arabic fields with a migration**: optional Arabic title, summary, and description on trips, and an Arabic name on destinations, filled in by admins. English is the fallback where a field is empty |
| Price markup and mandatory extra costs | **No price markup** on a trip that has a mandatory extra cost. Search results never show a price that leaves out a required cost (rule 2) |
| "Book us on Leal" agency badge | Wanted, but as **its own slice after 15a**. Not in this spec |
| Social profiles (`sameAs`) | **None yet.** The list lives in `src/config/brand.ts` and starts empty |
| Migration | No migration was expected. This one comes from the Arabic decision, and the owner hears about it before the merge (see Migration plan) |

**Correction to the research doc:** it named `jawla.vercel.app` as the duplicate host. That address
belongs to someone else's project ("Jawla Player", checked 2026-12-06; tracker S2 already said so).
Leal's own duplicate is `jawla-coral.vercel.app`, its production alias, which serves the whole site
with status 200. The research doc is corrected on this branch.

## Decisions made in this spec (owner may change them)

- **`leal.world` is the only host** in every URL this position produces: canonical tags (unchanged),
  JSON-LD `url` and `@id`, IndexNow pings, and the key file location. They all come from `siteUrl()`
  (`VERCEL_PROJECT_PRODUCTION_URL`, which is `leal.world` on production; the live canonical confirms
  it).
- **Duplicate host: a Vercel redirect, set by the owner.** In Vercel, Settings, Domains, edit
  `jawla-coral.vercel.app` to redirect (308) to `leal.world`. This takes no code, and it covers every
  path, `/api` included. Nothing of ours calls that address: the XPay webhook, Vault `reconcile_url`,
  and `fx_refresh_url` all use `leal.world` (`xpay:check` prints the webhook address to confirm).
  **Code fallback, only if Vercel will not redirect its own alias:** the proxy redirects (308) a
  request on production whose host ends in `.vercel.app` to the same path on the production host.
  The proxy's matcher already skips `/api` and files, so webhooks and cron calls are untouched.
- **One trip node, two types.** The trip is one JSON-LD node typed `["Product", "TouristTrip"]` when it
  carries an offer, and `TouristTrip` alone when it does not. Two separate nodes describing the same
  trip invite contradictions. Runner up: two nodes linked by `@id`.
- **Who sells, who provides.** The offer's `seller` is Leal (we sell the seat and take the payment).
  The trip's `provider` is the agency (it runs the trip). This matches the brief: "We sell seats on
  trips; agencies deliver the trips."
- **Availability is real.** `InStock` when at least one bookable departure (the page's own
  `publicTripDepartures` read, booking cutoff applied) has a free seat, else `OutOfStock`. Nothing is
  pinged when seats change. The page is read fresh on every request, so the next crawl sees the truth.
- **No offer** (so `TouristTrip` only) when the trip has no price or has a mandatory extra cost.
- **Breadcrumb markup matches a visible breadcrumb.** The trip and destination pages already show
  one. The agency page gets a small visible one (Home › Agencies › name), in the destination page's
  style, so its markup describes something on the page (Google's structured data rules).
- **Agencies are `Organization`, never `LocalBusiness`.** An agency's public data has an office area,
  not a street address, so no agency qualifies today.
- **No `SearchAction`.** Google retired the sitelinks search box in 2024.
- **No image license metadata.** Leal has no license page for agency photos. Images are listed on the
  trip node only.
- **Arabic covers the public pages only.** Trip title, summary, and description and the destination
  name show in Arabic on `/ar` pages: trip page, cards, related trips, home, destinations, agency trip
  lists, compare, footer links, metadata, and JSON-LD. Checkout, the booking page, emails, the agency
  portal, and admin lists keep the English text (follow up). Itinerary, inclusions, pickup, and extra
  cost labels stay English for now.
- **Each Arabic field falls back on its own.** A trip with an Arabic title but no Arabic description
  shows the Arabic title and the English description, each marked with its own `lang` (`ar` or
  `en`), as English content is marked today.
- **The Arabic trip title is audited like the English one** (it sits in the trip audit trigger's
  column list). The summaries and descriptions are not audited, the same as their English fields today.
- **IndexNow pings go out after the response** (Next's `after()`), only on production, only when the
  key is set, with a 5 second timeout. A failed ping is logged and never fails the admin's action.
- **The IndexNow key file is served at `/indexnow-key.txt`**, with the protocol's `keyLocation` field
  pointing at it. A file named after the key cannot sit beside `[locale]` in the app router, and
  `keyLocation` lets the file live at any path on the host. The key itself is public by design (the
  protocol has anyone fetch it), but it is read from env in one module, per the owner.
- **Raw HTML is lint enforced.** `dangerouslySetInnerHTML` is refused everywhere except the one
  JSON-LD component (rule 11).
- **`schema-dts` as a pinned dev dependency, types only** (`import type`). It catches property name
  typos at compile time and adds nothing to the bundle.

## Acceptance criteria

### Structured data (JSON-LD)

- **AC-1**: The home page (`/` and `/ar`) carries one JSON-LD block with an `@graph` of:
  - an `Organization` (`@id` `https://leal.world/#organization`) with name (`brand.name`), `url`,
    `logo` (`https://leal.world/apple-icon.png`, 180 × 180), and `sameAs` only when
    `brand.sameAs` is not empty (empty today);
  - a `WebSite` (`@id` `https://leal.world/#website`) with name, `url`, `inLanguage` (`en` or `ar`),
    and `publisher` pointing at the organization.
- **AC-2**: A published trip page carries one JSON-LD block with an `@graph` of the trip node, a
  `BreadcrumbList`, and any `VideoObject`s:
  - **Trip node:** `name`, `description` (the summary), `url` (the canonical URL in the page's
    language), `image` (the gallery photos' public URLs, cover first), `provider` (the agency: an
    `Organization` with its name and agency page URL), and `offers` when AC-3 allows.
  - **Language:** on `/ar`, `name` and `description` use the Arabic fields where set (AC-12).
- **AC-3**: The trip node has an `Offer` and the `Product` type only when the trip has a price and no
  mandatory extra cost. The offer has:
  - `price`: the per person price from `price_per_person_piasters`, in pounds with two decimals,
    exactly the price the page shows;
  - `priceCurrency` `EGP`, and `url` (the canonical trip URL);
  - `availability` per the rule in Decisions (`InStock` or `OutOfStock`);
  - `seller`: the Leal organization (`@id` reference).
  Otherwise the node is `TouristTrip` alone, with no price anywhere in the markup.
- **AC-4**: A trip video gets a `VideoObject` only when it has a poster. The fields:
  - `name`: the caption, else the trip's name; `description`: the trip's summary, else its name;
  - `thumbnailUrl`: the poster; `contentUrl`: the video file; `uploadDate`: the media row's
    `created_at`, with its time zone.
- **AC-5**: `BreadcrumbList` items match the visible breadcrumb, with names in the page's language and
  full `leal.world` URLs:
  - trip page: Home › destination › trip;
  - destination page: Home › destination;
  - agency page: Home › Agencies › agency (AC-6 adds that visible breadcrumb).
- **AC-6**: The agency page shows a visible breadcrumb (Home › Agencies › name) and carries one
  JSON-LD block with that `BreadcrumbList` and an `Organization`. The organization has:
  - `@id` (agency page URL `#organization`), `name` (the page's display name), `alternateName` (the
    other language form, when set), and `url`;
  - `logo` when set, `description` (the same text as the meta description), and `foundingDate` (the
    founding year) when set.
  It has no address, phone, email, website, staff, verification records, or contact fields.
- **AC-7**: Nothing is invented (rule 2):
  - no `aggregateRating` or `review` anywhere, until real reviews exist;
  - no "best", rank, or urgency wording;
  - every value comes from the same server read that renders the page (Value sourcing).
  A hidden, unpublished, or disabled agency's trip is the 404 page, which has no JSON-LD.
- **AC-8**: Every JSON-LD block is serialized with `JSON.stringify(data).replace(/</g, "\\u003c")`. A
  trip title of `</script><script>alert(1)</script>` stays inside the one data block and never runs
  (rule 11).
- **AC-9**: The markup on a trip page, a destination page, an agency page, and the home page passes
  Google's Rich Results Test with no errors and the Schema Markup Validator with no errors (warnings
  for optional merchant fields such as returns and shipping are accepted).

### Arabic text

- **AC-10**: Migration `arabic_content` adds these optional columns, each null or non blank:
  - on `trips`: `title_ar` (up to 120 characters), `summary_ar` (up to 160), `description_ar` (up to
    5,000);
  - on `destinations`: `name_ar` (up to 80, unique when set).
  `anon` can read the four columns. Only admins can write them (the existing guards and policies).
  `title_ar` joins the trip audit trigger's column list, and `name_ar` the destination's (a
  `destination.renamed` entry, as for `name`).
- **AC-11**: The admin trip editor has an "Arabic (optional)" group with the three fields, typed right
  to left. They save with the trip and never block publishing. The admin destinations page sets and
  changes the Arabic name.
- **AC-12**: On `/ar` pages, every public surface listed in Decisions shows the Arabic trip title,
  summary, description, and destination name where set, else the English text. Each block carries the
  `lang` and `dir` of the text it shows. English pages never show Arabic fields.
- **AC-13**: `/ar` metadata uses the same text:
  - trip page: `<title>` from the Arabic title (else the English one) plus the brand; description from
    the Arabic summary (else the English one);
  - destination pages: the existing Arabic templates, filled with the Arabic name where set.

### IndexNow

- **AC-14**: With `INDEXNOW_KEY` set (8 to 128 letters, digits, or hyphens), `GET /indexnow-key.txt`
  returns the key as `text/plain`. Without it, or with a malformed key, the route is a 404 and no ping
  is ever sent.
- **AC-15**: On production only, after a successful action, one IndexNow request goes to
  `https://api.indexnow.org/indexnow` with `host` `leal.world`, the key, `keyLocation`, and full
  `leal.world` URLs in both languages:
  - publish or unpublish of a trip (`setTripStatus`), and a saved edit of a published trip
    (`updateTrip`): the trip page, its destination page, and its agency page;
  - an agency disabled or enabled (`setAgencyDisabled`): the agency page and each of its published
    trips' pages.
  Drafts, media edits, and seat changes send nothing.
- **AC-16**: A ping never delays or fails the action. It runs after the response, times out after 5
  seconds, and a non 2xx answer or network error is logged without the key. It sends only public
  URLs (no tourist or agency private data).

### Host, speed, and the plan

- **AC-17**: After the owner's redirect, `https://jawla-coral.vercel.app/<path>` answers 308 to
  `https://leal.world/<path>`, and `leal.world` still answers 200 (curl check, recorded in the
  tracker). If Vercel refuses, the code fallback in Decisions is built and checked the same way.
- **AC-18**: Core Web Vitals check of the trip page's largest image:
  - the cover stays the page's only preloaded image, with `fetchPriority="high"` and a `sizes` that
    matches its layout;
  - a PageSpeed Insights mobile run on one live trip page records LCP (largest contentful paint) in
    the slice review.
  If LCP is over 2.5 seconds, the cause and a fix go to the owner before merge.
- **AC-19**: `docs/seo-plan.md` exists with:
  - the owner checklist: Search Console Domain property via DNS, sitemap submitted only after real
    listings, Bing Webmaster Tools imported from Search Console, Ahrefs Free, the Vercel redirect,
    `INDEXNOW_KEY`;
  - a starter keyword list in English and Arabic: brand, agency plus Leal, and activity plus place for
    the six destinations, marked unverified until DataForSEO volumes exist;
  - the destination guide plan: structure, length, rule 2 limits, live prices never pasted into text,
    the owner approval step, and where guides will be stored (a later slice);
  - the measurement plan: Search Console positions for the list at 4, 8, and 12 weeks after the
    sitemap is submitted, with a table to fill in.
- **AC-20**: The four skills are vendored as `.claude/skills/<name>/SKILL.md` from one pinned commit,
  each reviewed line by line, with any conflicting advice overridden in the AGENTS.md skills table.

## Feature design

| Piece | Where |
|---|---|
| JSON-LD builders (pure functions) and `serializeJsonLd` | `src/lib/seo/json-ld.ts` (new folder `src/lib/seo/`) |
| `<JsonLd data>` server component, the one raw HTML site | `src/components/seo/json-ld.tsx` (add to `ui-registry.md`) |
| Arabic text helpers `tripText(trip, locale)`, `destinationName(d, locale)` | `src/lib/discovery/localized.ts`, beside `agencyDisplayName` |
| IndexNow: key validation, request builder, `pingIndexNow(paths)` | `src/lib/seo/indexnow.ts` (the only reader of `INDEXNOW_KEY`) |
| Key file route | `src/app/indexnow-key.txt/route.ts` |
| Ping calls | `src/lib/trips/actions.ts` (`setTripStatus`, `updateTrip`), `src/lib/admin/actions.ts` (`setAgencyDisabled`) |
| Social profiles | `brand.sameAs: []` in `src/config/brand.ts` |
| Migration | `supabase/migrations/<ts>_arabic_content.sql`, pgTAP in `supabase/tests/database/` |
| Reads | `TRIP_PAGE_COLUMNS`, `VISIBLE_TRIP_COLUMNS`, compare and destination reads gain the Arabic columns |
| Admin forms | trip editor, destinations page; schemas in `src/lib/trips/schemas.ts`, `src/lib/content/` |
| Strings | `messages/*.json`: agency breadcrumb, admin Arabic field labels and errors |
| Lint | `eslint.config.mjs`: `JSXAttribute[name.name='dangerouslySetInnerHTML']` refused outside `src/components/seo/json-ld.tsx` |
| Plan doc | `docs/seo-plan.md` |

**Data model** (one additive migration; no backfill; existing rows get nulls):

| Table | New column | Rule |
|---|---|---|
| `trips` | `title_ar text` | null or `btrim <> ''` and ≤ 120 |
| `trips` | `summary_ar text` | null or `btrim <> ''` and ≤ 160 |
| `trips` | `description_ar text` | null or `btrim <> ''` and ≤ 5000 |
| `destinations` | `name_ar text` | null or `btrim <> ''` and ≤ 80; unique |

Grants: `grant select (title_ar, summary_ar, description_ar) on public.trips to anon` and `grant select
(name_ar) on public.destinations to anon`. `authenticated` keeps its table grants, and the guards keep
writes admin only. The trip audit trigger is recreated under the same name with `title_ar` added.

**Value sourcing**:

| Output | Value | Source |
|---|---|---|
| Home JSON-LD | name, logo, url | `brand.name[locale]`, `src/app/apple-icon.png`, `siteUrl()` |
| Home JSON-LD | `sameAs` | `brand.sameAs` (empty) |
| Trip node | name, description | `tripText(trip, locale)`: `title_ar`/`summary_ar` on `/ar` when set, else `title`/`summary` |
| Trip node | `url` | `siteUrl()` + `tripPath(slug, locale)` |
| Trip node | image | `galleryOrder(trip.media)` photos → `mediaUrl(storage_path)` |
| Trip node | provider | `trip.agency` name (`agencyDisplayName`) and `/agencies/<slug>` |
| Offer | price | `price_per_person_piasters / 100`, two decimals; omitted when null |
| Offer | present or not | `price_per_person_piasters !== null && !hasMandatoryCosts(extra_costs)` |
| Offer | availability | `publicTripDepartures(trip.id)`: any `available > 0` → `InStock`, else `OutOfStock` |
| VideoObject | name, thumbnail, file, date | `caption` ?? trip name, `poster_path`, `storage_path`, `created_at` |
| Breadcrumb | names | `messages` (Home, Agencies), `destinationName`, `tripText`, `agencyDisplayName` |
| Agency Organization | every field | `loadAgencyBySlug` (public columns only); description from `descriptionFromAbout` |
| IndexNow | host, URLs | `siteUrl()` host; slugs read in the action that changed them |
| IndexNow | key | `INDEXNOW_KEY`, read only in `src/lib/seo/indexnow.ts` |

**Key invariants**:
- The markup price equals the page price, because both come from the same `trip` object in one
  render. The page component builds the JSON-LD; `generateMetadata` does not.
- A trip that RLS hides (draft, unpublished, disabled agency) never reaches a builder: the page calls
  `notFound()` first, and the builders take a loaded trip, never a slug.
- Builders take only public fields. Their input types are narrow picks, so a contact field cannot be
  passed by mistake.

**Security model**: no new roles. The four new columns are public by design (`anon` select) and admin
written. JSON-LD carries only data the page already shows. The IndexNow key is public by protocol and
lives only in Production env. Pings carry public URLs only. Raw HTML stays confined to one lint
guarded file.

**Configuration required**:
- `INDEXNOW_KEY`: Production only (owner generates 32 hex characters, for example `openssl rand -hex 16`).
  Added to `.env.example` empty. Previews and local runs never ping.

## Build plan

Tracer bullet order, each layer tested before the next.

1. Vendor the four skills: fetch their `SKILL.md` at one pinned commit, review line by line, write the
   AGENTS.md table rows with overrides. Satisfies **AC-20**.
2. Migration `arabic_content` and its pgTAP tests (anon reads the new columns and cannot write them;
   agency and tourist logins cannot write them; the length, blank, and unique rules; a `title_ar` change
   is audited). `db:reset`, `test:db`, `db:types` (local Docker). Satisfies **AC-10**.
3. Reads and helpers: add the Arabic columns to the trip page, listing, compare, and destination
   reads; `tripText` and `destinationName` with unit tests (per field fallback, `lang` per block).
   Satisfies **AC-12**.
4. JSON-LD builders, **tests first**:
   - escaping;
   - offer price equals the trip's price, and no offer with a mandatory cost or no price;
   - availability from departures;
   - video only with a poster;
   - Arabic and English names;
   - breadcrumb URLs on `leal.world`;
   - the agency organization's exact key set (no contact fields);
   - no rating or review keys anywhere.
   Then `<JsonLd>` and the lint rule. Satisfies **AC-1** to **AC-8**.
5. IndexNow, **tests first**:
   - key validation;
   - payload shape and URLs in both languages;
   - no ping off production or without a key;
   - a failing or slow fetch never throws;
   - the key never in a log line.
   Then the key route and the three action hooks. Satisfies **AC-14** to **AC-16**.
6. Pages: JSON-LD on home, trip, destination, and agency pages; the agency page's visible breadcrumb;
   Arabic text on every listed public surface; `/ar` metadata. Satisfies **AC-1** to **AC-6**,
   **AC-12**, **AC-13**.
7. Admin: Arabic fields in the trip editor and the destinations page, with schema and action tests.
   Satisfies **AC-11**.
8. End to end (GitHub Actions):
   - a trip page has one JSON-LD block whose offer price matches the shown price;
   - `/ar` shows a set Arabic title in the `<h1>`, `<title>`, and JSON-LD;
   - an unpublished trip's 404 has no JSON-LD;
   - the agency breadcrumb shows.
   Satisfies **AC-2**, **AC-3**, **AC-6**, **AC-7**, **AC-12**, **AC-13**.
9. `docs/seo-plan.md`. Satisfies **AC-19**.
10. Validation:
    - Rich Results Test and Schema Markup Validator on the local build (code paste), then on the
      preview once the migration is on the cloud (Migration plan);
    - the cover image check;
    - after the owner's redirect, the curl check.
    Satisfies **AC-9**, **AC-17**, **AC-18**.
11. Fresh slice and security reviews, fixes, reviews saved in `docs/reviews/`; `architecture.md` (a
    Search visibility section), `ui-registry.md`, AGENTS.md (stack pin, skills, env), tracker, and
    build plan updated.

## Migration plan

**Strategy**: additive, backward compatible. Four nullable columns, grants, and a trigger recreated
with one more column. The live code ignores the new columns, so the migration can go first.

**Phases**:
1. Owner approves applying `arabic_content` to the cloud project **before** the PR preview check
   (`npx supabase db push`, dry run first, after `supabase projects list` shows Jawla). PR previews
   share the production database. Until the columns exist there, the new code's reads fail and
   preview trip pages are errors. The Supabase GitHub integration then skips the migration at merge,
   because it is already recorded.
2. Validate on the preview, merge, and check that production trip pages answer 200.

**Alternative, if the owner would rather keep "the migration goes live with the merge"**: validate the
markup from the local build only (Rich Results Test accepts pasted code), and accept errors on the
preview until merge.

**Rollback**: revert the PR. The columns can stay: they are nullable and unused by the old code.

**Risks**: a failed cloud apply leaves preview and production code reading missing columns. Check
`npx supabase migration list --linked` right after applying, before merging.

## Tests

- **pgTAP**: AC-10 grants, rules, writers, and the audit row.
- **Unit**: builders (task 4), Arabic helpers (task 3), IndexNow (task 5), admin schemas (task 7), the
  key route.
- **E2e (GitHub Actions)**: task 8.
- **Manual**: Rich Results Test, Schema Markup Validator, PageSpeed Insights, the host curl check.

## Consequences

**Positive**:
- Trip pages can earn a price snippet in Google, and every page states its facts in a form search
  engines and AI answers read.
- Arabic pages can carry Arabic titles and descriptions, which Arabic searches need.
- Bing (and through it ChatGPT search) hears about trip changes within minutes.

**Negative / tradeoffs**:
- A migration, which goes live before the merge (Migration plan) on a database previews share.
- Arabic text is admin work per trip and per destination, and only the three biggest text fields are
  covered. Itinerary, inclusions, and pickup stay English on Arabic pages for now.
- Trips with a mandatory extra cost get no price snippet (owner's rule 2 choice).
- Google does not promise tours a Product rich result. The markup may show nothing in Google for
  some time.
- One more env value and one more outbound call (IndexNow) to watch in the logs.

**Neutral**:
- The `TouristTrip` type shows no Google rich result. Other engines and AI tools read it.
- Q20 (content English only, 2026-10-07) is partly overridden: trip title, summary, description, and
  destination names may now have Arabic forms. The decision log records it.

## Out of scope

- The "Book us on Leal" badge (owner: its own slice after 15a).
- Reviews and rating markup (no real reviews yet).
- Arabic itinerary, inclusions, pickup, extra cost labels, agency About, booking pages, and emails.
- Search matching Arabic text on `/trips`.
- Destination guide text and its storage (15b plans it; a later slice builds it).
- `llms.txt`, robots changes, Google Things to Do, Google Business Profile for Leal.
- A Search Console MCP server (after 2 to 4 weeks of data, owner's call).

## Follow-up

- [ ] Owner: Vercel redirect of `jawla-coral.vercel.app` to `leal.world` (AC-17).
- [ ] Owner: `INDEXNOW_KEY` in Vercel Production (AC-14).
- [ ] Owner: approve the cloud apply of `arabic_content` before the preview check (Migration plan).
- [ ] Owner, after G3 and real listings: Search Console, Bing, Ahrefs Free, sitemap (tracker S12).
- [ ] Owner: social profile URLs when they exist, into `brand.sameAs`.
- [ ] Spec the agency badge slice.
- [ ] Arabic for the remaining trip fields, booking pages, and emails, if the owner wants it.
- [ ] DataForSEO volumes for the keyword list when the content work starts (owner's account).
- [ ] The compare bar shows the English title it stored in the browser on both languages (picks are
  `{ slug, title }` in `localStorage`, shared by `/` and `/ar`); the compare page itself is
  localized. Store both titles if the owner wants the bar in Arabic too.
- [ ] AC-18's PageSpeed Insights run on a live trip page (the production sitemap lists no trip on
  2026-12-06), and the Rich Results Test on a live URL (AC-9).

## Build notes (2026-12-06)

- **Validation so far (AC-9):** markup from the real builders (made up trip, agency, and home data)
  passed the Schema Markup Validator with 0 errors and 0 warnings on all three. Google's Rich Results
  Test needs a live URL: the preview once `arabic_content` is on the cloud, or production.
- **AC-18:** the cover's `sizes` changed from `100vw` to `(min-width: 117.5rem) 117.5rem, 100vw` to
  match its box. It was not the only preload: the gallery's first tile and the first related trip card
  were preloaded with high priority too (slice review M1). Both now load lazily, so the cover is the
  trip page's one preloaded image.
- **Review fixes (2026-12-06):** see the Fixes sections of `docs/reviews/2026-12-06-0018-slice-review.md`
  and `docs/reviews/2026-12-06-0018-security-review.md`. In short: the rule 11 lint covers every lint
  block and the object key, `innerHTML`, and `insertAdjacentHTML` forms; tests for the IndexNow hooks,
  the Arabic destination name actions, and `<JsonLd>` itself; pgTAP 140 adds a tourist login and pins
  the exact audit rows (old value, actor); trip pages with an offer carry Leal's `Organization` so
  `seller` resolves; a trip moved to another destination also announces the old destination page;
  Arabic fields need a letter and refuse direction override characters.
- **Accepted (2026-12-06):** the visible trip breadcrumb stays hidden below `lg` (spec 0013 design;
  phones show the destination pill), while `BreadcrumbList` is on every width: a responsive hide, not
  hidden content; the owner kept the design (2026-12-06). `setTripStatus` with the status a
  trip already has pings again (every URL was already public).
- **IndexNow slugs** come back from each action's own write (`.select(...)` after the update), so a
  ping never names a page the write did not change.
- **E2e:** the new Arabic labels contain "Summary", "What to expect", and "Name", so those lookups in
  `e2e/support/trips.ts` and `e2e/discovery.spec.ts` are now exact.

## Follow up: share image and meta copy (2026-12-07)

The owner's Ahrefs Site Audit of `leal.world` (2026-12-07; health 100, 0 errors) flagged incomplete
Open Graph tags on every page, short meta descriptions, and short titles; Claude's own crawl of the
same pages agreed. Owner: "yess" to one fix PR, with the new wording approved before the merge
("continue", 2026-12-07). Merged 2026-12-07 (PR #38).

- **Share image:** `/share-image.png` (`src/app/share-image.png/route.tsx`), 1200 by 630, drawn at
  build time with `next/og` and its bundled font (no fetch at build): the Leal wordmark on ink, the
  existing English tagline (`home.tagline`; the renderer cannot shape Arabic), and `brand.domain`,
  centred so a square crop keeps them. `pageMetadata` and `tripMetadata` fall back to it when a page
  has no photo of its own (`previewImage` in `src/lib/seo/share-image.ts`, alt text the brand name);
  a page's own photo (home hero, destination image, agency photo, trip cover) still wins. Every page
  also gets `twitter:card` `summary_large_image` with the same image. A file convention
  (`opengraph-image`) was not used: file based metadata overrides a page's own images.
- **Copy:** longer titles (about, contact, the trip and agency lists) and descriptions (trips,
  agencies, destinations, about, contact, terms, privacy), English and Arabic, 30 to 60 and 110 to
  160 characters. Claims only the site already makes: local agencies, live seats, prices in EGP,
  comparison, the "Verified Provider" mark (approved wording), WhatsApp support, bookings confirmed
  once payment is verified. Not flagged and unchanged: home, destination, agency, and trip pages.
- **Left as is:** `noindex` on sign in and compare (intended), and the language switcher's `/en/...`
  links (a redirect to the unprefixed page, whose canonical is set).

## References

**Project sources**: `docs/research/2026-12-06-seo-research.md` (sources and links in its last
section); `node_modules/next/dist/docs/01-app/02-guides/json-ld.md` (escaping, placement);
`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`; specs 0003, 0005, 0006, 0013;
`project-overview.md` §4 rules 2, 3, 10, 11; `src/lib/discovery/seo.ts`, `src/lib/trips/metadata.ts`.

**Practices & standards**: schema.org `Product`, `Offer`, `TouristTrip`, `VideoObject`,
`BreadcrumbList`, `Organization`, `WebSite`; Google's structured data guidelines (mark up only visible,
true content); the IndexNow protocol (`keyLocation`); additive migrations before code.
