# 0005. Discovery pages, search, and display currency: rationale

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: position 06 was one line in the build plan ("home page, trip listing, search, filters") and grew in design. The owner added destination pages, a featured flag, admin uploaded hero and destination images, an agency title field, a partner agencies row, a sitemap, and a display currency chosen by the visitor. The last one overrides brief §40 ("Multi-currency" is out of scope) and sits next to a payment design that charges EGP only. With launch on October 21 and 13 positions to go, one slice would put the brief's own P0 pages at the mercy of the currency work. The spec therefore splits into 06a (everything the brief asks for plus the owner's admin content) and 06b (display currency), with one migration each, so 06b can slip or be cut without touching 06a. The owner first asked for "a currency picked when the account is created"; tourists have no accounts (brief §15), so this was settled as a guest choice remembered in a cookie.

Position 06 is the front door. Brief §4 asks for a home page (hero, value proposition, search bar, featured destinations, featured trips, how booking works, trust, support) and §5 for a listing with a card (image, title, destination, agency, price, duration, next date, availability, compare, view) and three filters (destination, price, duration) plus search by destination or trip name, "no sophisticated filtering". Spec 0003 gave us the public trip page and the anonymous read model; spec 0004 gave us live seats. Nothing yet lists trips or links a visitor to one.

Forces:
- **Read model**: anonymous visitors read through row level security and column grants (spec 0003); `select *` fails for them on purpose. A list must keep that gate, because a draft showing up in a list is a rule 2 and rule 3 problem.
- **Seats**: anon cannot read departures; seat counts come from definer functions in the `api` schema (spec 0004). A card's date and "Only 2 seats left" must come from the same counting as checkout (rules 1 and 2).
- **Search the owner wants**: title, destination, agency, and summary, all words matching. That spans three tables.
- **Scale**: a pilot catalogue of dozens of trips (brief: pilot, recruiting agencies by hand), not thousands.
- **Phones first**: 360 to 430 pixel widths, one hand, Arabic right to left, Western digits (ui rules).
- **Money**: EGP is what is charged (brief §1, §16; decision log). Any other currency is an estimate for reading only.
- **Schedule and plans**: launch October 21, free plans until G3, pages render on every request (freshness over caching, spec 0003).
- **Existing patterns**: the payment recheck already runs on pg_cron and pg_net with Vault secrets and a bearer protected route; the PII scrubber already strips `token` from addresses.

## Options considered

### Option 1: Load the visible trips once, filter in TypeScript, one definer function for dates, hourly cron refresh

One anonymous read returns every trip a visitor may see (explicit columns, first photo embedded, 500 row cap). Search, filters, sort, paging, tiles, partner agencies, price bounds, and the sitemap are pure functions over that array. One small definer function returns the next open date and seats for a page of trips. Display currency is a rates table filled by an hourly job that calls an app route.

**Pros**:
- Visibility stays with row level security and a single table read; a bug in a filter cannot reveal a draft.
- Almost no new SQL: the search across three tables, the duration buckets, and the exact currency filter are plain TypeScript with fast unit tests, in the layer the build plan already names "business logic (pure, unit testable)".
- Price filter and card amount use the same function, so they agree by construction.
- No new vendor secret; the rates job reuses the recheck pattern and keeps validation and alerts in TypeScript.

**Cons**:
- Every list request transfers all visible trips; it stops being cheap in the hundreds. The 500 cap and its Sentry error mark the point to move into SQL.
- Filtering in the application duplicates nothing today but means a future SQL move is a rewrite of one module.
- The rates job needs the owner's Vault secret; until it is set there are no estimates.

### Option 2: SQL functions for the lists (security invoker) plus the dates function

The same lists computed in Postgres: an invoker function for the listing with words, filters, sort, and paging, and small functions for destinations, partner agencies, and price bounds.

**Pros**:
- Scales to thousands of trips; one round trip per list; row level security still gates as the caller.
- Search across tables is plain SQL with parameters.

**Cons**:
- Four extra functions with grants, `005` allowlist rows, and pgTAP; the duration buckets, sort, and currency bounds live in SQL, harder to unit test.
- The exact "shown amount" filter has to be reimplemented in SQL or passed rounded bounds from application code (two places to agree).
- Solves a scale problem a pilot does not have, with launch nine days away.

### Option 3: Table reads from the app with PostgREST filters

The app builds `.from("trips")` queries with `.ilike()`, `.gte()`, `.in()`, and `.or()`.

**Pros**:
- No new list functions; filters are visible in TypeScript.

**Cons**:
- PostgREST cannot OR across embedded tables, so "word in title or destination or agency" needs a denormalized search column kept by a trigger.
- Search text is interpolated into a filter string, a quoting surface a function parameter or an in memory filter avoids.

### Option 4: A hosted search index (Meilisearch, Typesense, Algolia)

**Pros**:
- Best search quality and typo tolerance.

**Cons**:
- New vendor, secret, sync job, and a second place where visibility must be right (a draft must leave the index at once); ranking is a feature rule 2 forbids as "best"; far more than dozens of trips need.

Variant rejected: one definer function for the whole listing including dates. One round trip, but visibility has to be rebuilt by hand inside code that bypasses row level security, so a missed condition leaks on every list, not only for dates.

### Rates source and refresh (weighed inside Option 1)

| Source | Key | Updates | Terms found 2026-10-12 | Verdict |
|---|---|---|---|---|
| ExchangeRate-API Open Access | none | daily, response gives next update time | commercial use and caching allowed, credit link required, no uptime promise, plan may end without notice | **chosen** |
| fawazahmed0 currency-api | none | daily | CC0 repository, no limits stated, community run, no SLA | known fallback |
| FloatRates | none | twice daily | none stated | rejected: commercial use unconfirmed |
| Frankfurter | none | EGP listed with many providers, "monthly" label on the EGP page | MIT code, central bank terms differ | not verified (no answer from this network), not used |
| Rates typed by admin | none | by hand | ours | rejected by owner for automation |
| Fixed in config | none | by deploy | ours | rejected by owner |

Refresh trigger, weighed:

| Trigger | Verdict |
|---|---|
| Hourly pg_cron job posting to an app route (Vault secret, bearer `CRON_SECRET`) | **chosen**: deterministic, no visitor traffic, no secret key on the visitor path, validation and Sentry in TypeScript, reuses the recheck pattern |
| pg_cron and pg_net straight to the feed, parsed in SQL | runner up: no app route and no secret, but JSON validation and alerts in plpgsql, harder to test and to report |
| Lazy refresh on a page render with a database claim and `after()` | rejected after the cross check: depends on traffic, can burn a claim silently if `after()` is cut off, puts the secret key on the visitor path |
| Vercel cron | rejected: Hobby runs once a day, two jobs |

## Rationale

Option 1 fits the forces that matter. Row level security is already the proven gate (spec 0003) and one table read cannot widen it; the only elevated function is the one that must be elevated (seat counts), shaped like `trip_departures`, which pgTAP already exercises. At pilot scale, filtering dozens of trips in TypeScript is simpler, faster to test, and exact for the currency filter, and the build plan's own layering puts such logic in pure TypeScript. Option 2 buys scale the pilot does not have at the price of more SQL and a second implementation of rounding; Option 3 cannot express the owner's search without a trigger maintained column; Option 4 adds a second visibility surface.

Display currency is cheapest as a labelled estimate: the payment amount, snapshots, and emails never change, so rules 2, 5, and 8 are untouched and the new surface is read only. The feed's own terms say its rates are informational and "using them for actual transactions is explicitly not recommended", which is exactly the use we avoid. ExchangeRate-API wins on the one thing the owner cannot judge from a brief, written commercial terms, and on a next update time in each response that lets the job fetch once a day without a clock of its own. Its weaknesses (no uptime promise, a plan that can end) are absorbed by storing the last good rate, hiding estimates after three days, and keeping the CC0 feed as a one file swap. An hourly job beats a lazy refresh because estimates should not depend on whether anyone visited, and because the secret key stays off the path any visitor can reach.

The owner's choices were weighed against the brief and rules: destination routes against a destination filter (more routes and tests, better addresses); a flagged featured row with a newest fallback (a manual choice, so a human answers for fairness); the "Featured" mark (the design reference had left badges out on purpose; the owner overruled it and the mark is neutral wording about an editorial choice, not a "best" claim); search over four text fields (more noise, still bounded at pilot size); display currency over the brief's own out of scope list (owner's call, kept display only and sliced last).

### Calls made without asking (pick, why, runner up)

- **Pagination**: numbered pages in `?page`, 12 per page, server rendered. Why: works without JavaScript, back button and shared links reproduce a page, indexable. Runner up: a "Load more" button (client state, harder to link).
- **Filter panel**: a `details` element around a plain GET form, open when a filter is active. Why: no hydration needed, identical on phone and desktop, fewer states. Runner up: a client side bottom sheet (nicer one handed, needs JavaScript before it opens).
- **Destination addressing**: chips link to `/destinations/<slug>`; `/trips` has no `destination` param. Why: one address per place and no duplicate content to canonicalize. Runner up: accept `?destination=` and redirect.
- **Tile image fallback**: destination image, else newest visible trip cover, else brand colour. Why: the home page looks real before an admin uploads anything. Runner up: brand colour only.
- **Partner agencies**: alphabetical, 8 at most, no links until position 08, logo or initials. Why: any other order is a ranking (rule 2). Runner up: random order per visit (no ranking, but pages differ per request and cannot be tested).
- **Order among flagged trips and "newest"**: newest first by `first_published_at`, no manual ordering, editor hint says "up to 6 shown". Why: republishing a trip must not lift it (`published_at` resets on every publish), and there is no position column to maintain. Runner up: a featured position field.
- **Hero copy**: keeps the brief's first line, drops "Compare trips" until 09 (owner choice, presented as a recommendation). Why: rule 2, the feature may be cut.
- **Rounding**: whole units, half up, with "about", computed as integers from a rate stored times 10^10. Why: two decimals look precise about something that is not, and floats flip the exact .5 case (EGP 1,500 at 0.019 is 28.5). Runner up: nearest 5.
- **Currency code display**: `USD 29` through `currencyDisplay: "code"`. Why: `Intl` prints a bare `$29` for USD in English and `US$` forms differ per locale; the code is unambiguous in both languages. Runner up: symbols.
- **Sanity band** 0.2 to 5 times the stored rate: refuses 0, negative, and thousand fold glitches while a real devaluation (the pound moved about 38% in a day in March 2024) still passes; a first value must sit between 0.002 and 0.2 units per EGP. Runner up: plus or minus 25% (would block a real move and show old rates).
- **Currency memory**: cookie `leal_currency`, one year, three letter code, `HttpOnly`. Why: no account to hang it on; no personal data; the same name rules as booking cookies. Runner up: `?cur=` in every link (messy, leaks into shared links).
- **Rates are not audited**: system written, no money moves, a daily row would bury real events. Runner up: audit every change (noise).
- **Events**: counts only, fired from a browser component once per normalized address. Why: search text can contain a name or a phone number (rule 3). Runner up: send the text through the PII scrubber (still stores free text).
- **Search text in addresses**: `q` joins the parameters the scrubber strips (PostHog, replay, Sentry). Why: the address reaches third parties automatically. Runner up: move search to POST (breaks shareable URLs).
- **Header**: inline search from 1024 pixels, an icon below, hidden where the page has its own field; checkout pages keep the minimal header. Why: nothing should compete with paying. Runner up: the same header everywhere.
- **Cards show fees and "per adult"**: both are added to the brief's card list because rule 2 says mandatory costs are never hidden and the trip page already labels the price "per adult" when a child price exists; a card is where prices get compared.
- **Images**: hero long edge 2000 pixels, destination 1600, JPEG, refused above 5 MB before upload, replaced files deleted. Same pipeline as spec 0003.
- **Hero text contrast**: a flat dark overlay, not a gradient (ui rules forbid large gradients). Runner up: a bottom gradient as Klook does.
- **Featured mark colour**: the `accent` background with `text` coloured label, the one amber element on a card (ui rules: accent is rare and never carries white text). Runner up: a `primary` pill.
- **No new index**: dozens of trips; a trigram index and a SQL listing are G3 items.
- **Canonical and noindex**: every page canonicalizes to itself; faceted and empty pages are `noindex, follow`. Why: noindex plus a canonical to another page sends mixed signals. Runner up: canonical to the unfiltered page.

## Cross check (2026-10-12, Opus, read only)

The independent pass found 25 gaps and 13 soundness issues; the owner chose "apply the recommended fixes". The two that changed the spec's shape: (1) filter the listing in TypeScript instead of four SQL functions (the gap list's "simpler listing exists"), and (2) refresh rates by an hourly job instead of lazily in `after()` (silent claim loss, traffic dependence, secret key on the visitor path). The rest became concrete rules in the ACs (paging edge cases, empty form fields, repeated `dur`, Arabic digits, "per adult", grid and eager images, decorative images, metadata wording, sitemap source, analytics firing, audit verbs, currency format and notes, open redirect, rate bounds and exact integer maths, email truthfulness, query count, anon only execute, `q` scrubbing, `first_published_at`). Checked against the repo and left as is: a ticked featured box lost on Publish (the editor already blocks publishing with unsaved changes), a boolean audit id (`audit_log.entity_id` is text), a guard on `is_featured` (position 07's column grants decide; follow up added).

## Evidence: rates feed check (2026-10-12)

Probes from this machine, all returned EGP with USD, EUR, and GBP:

- `https://open.er-api.com/v6/latest/EGP`: `result` success, `base_code` EGP, last update 2026-10-12 00:02 UTC, next update 2026-10-13 00:17 UTC, 1 EGP = 0.019047 USD, 0.016997 EUR, 0.014408 GBP, fields `provider`, `documentation`, `terms_of_use`. Documentation: no key, once a day, request at most once an hour to avoid HTTP 429 (a 20 minute block), credit link "Rates By Exchange Rate API" required, caching and commercial use allowed, redistribution not allowed. Terms: no uptime guarantee, free plans can be discontinued without notice, caching "for customer end use only", rates informational.
- `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/egp.json`: dated 2026-10-11, lower case codes, 200+ codes including crypto; mirror `https://{date}.currency-api.pages.dev/`; the author asks callers to implement a fallback.
- `https://www.floatrates.com/daily/egp.json`: dated 2026-10-12 07:55 GMT, per currency `rate` and `inverseRate`, no terms text on the feed page.
- Frankfurter did not answer from this network, so nothing is claimed about it.

Discovery (owner consented): one third party Agent Skill (`pp-exchangerate-api`, a CLI wrapper, skills.sh audit MEDIUM because its installer downloads and runs binaries and offers a webhook delivery option) and one MCP listing named `@exchangerateapi/mcp-server` (asks for a key from `exchange-rateapi.com`, which is not the provider's `exchangerate-api.com`, so its publisher could not be confirmed). No connected connector matched. The MCP was declined; the owner asked to install the skill, which the assistant did not run because it executes a third party installer; both are cited by name only, their pages were not fetched.

## References

**Project sources**:
- `AGENTS.md`: rules 1 to 7, rule 4 doors, stack pins, Services row, Git.
- `context/project-overview.md` §4 rules 1 to 3, 8 to 11.
- Spec 0003 (anonymous read model, column grants, media pipeline, trip page layout) and spec 0004 (the `api` schema, `trip_departures`, seat counting, sales cutoff, the payment recheck cron pattern).
- `context/architecture.md`: Trips and media, Departures and live seats, the `api` schema decision.
- `docs/brief/pilot-features.md` §4, §5, §15, §16, §34, §38, §40.
- `docs/design/README.md` and the Klook home, destination, and listing screenshots.
- `context/progress-tracker.md`: decision log, G1 agenda (cache or rate limit public pages).
- `src/lib/observability/pii.ts` (`SENSITIVE_PARAMS`), `src/app/api/cron/reconcile-payments/route.ts`, `private.reconcile_tick`.

**Practices & standards**:
- Row level security as the gate for public reads; a definer function only where the data is otherwise unreadable.
- Business logic as pure functions over loaded data, tested without a database.
- Scheduled refresh of a third party value with a stored last good value, a validated write, and a bounded age.
- Integer arithmetic for money and rate maths; display only currency conversion labelled as approximate, with the charged currency always shown.
- Progressive enhancement: GET forms that work without JavaScript; `noindex` for faceted and empty pages; same site only redirect targets.

**Links** (web verified 2026-10-12):
- ExchangeRate-API Open Access documentation: https://www.exchangerate-api.com/docs/free
- ExchangeRate-API terms of service: https://www.exchangerate-api.com/terms
- Live endpoint used for the check: https://open.er-api.com/v6/latest/EGP
- fawazahmed0 currency API (fallback feed): https://github.com/fawazahmed0/exchange-api
- FloatRates JSON feeds: https://www.floatrates.com/json-feeds.html

### Update 2026-10-14: two card and home details settled at the 06a verify

The first `/check verify` of slice 06a found two places where the built page and the spec text disagreed, and the owner picked the built behaviour (Klook layout): AC-2 now puts the destination and agency line before the title, and AC-10 puts "See all trips" at the end of the featured row's heading instead of after the row. The runner ups were keeping the spec's order and moving the code, and putting the link in both places. Neither changes a rule: the card still shows only facts (rule 2), and the link goes to the same page. `verify.md` step 3 now names the exact strings for email off and on.
