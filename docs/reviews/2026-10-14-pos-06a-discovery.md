# Review, pos/06a-discovery, 2026-10-14

**Reviewed by**: Claude Sonnet 5.5 (author model not recorded in the session)
**Scope**: 71 files (41 modified, 30 new; `docs/specs/0006-agency-pages/` skimmed only), branch `pos/06a-discovery` vs `main` (nothing committed yet)
**Verdict**: Changes requested

## Summary

Slice 06a builds the discovery front door: home, `/trips` with search, filters, sort and paging, `/destinations/<slug>`, the featured flag, destination and hero images, agency titles, sitemap and robots, and the `discovery` migration with `api.trips_next_departures`. The database layer is careful and well tested (column grants, guards, storage folders, audit verbs, the definer function), the public pages read through RLS only, and the pure list logic is clean and unit tested. The headline problems are on rule 3 and AC-16: search text (`q`) still reaches Sentry through the `Referer` header and span attribute, and PostHog heatmap events carry the full page address as an object key that the new scrubber never visits. Neither is caught by the tests because they scrub values, not headers or keys.

## Blockers

None.

## Major

### 🟠 Search text still reaches Sentry in the `Referer` header and span attribute, `sentry.shared.ts:21` and `sentry.shared.ts:46`

**Problem**: The Sentry browser `HttpContext` integration puts `Referer: document.referrer` on every event (`event.request.headers`) and `http.request.header.referer` on every segment (pageload) span; the server side does the same with the incoming `referer` header (`@sentry/core` `server-subscription.js`, `httpHeadersToSpanAttributes`). The listing's search, filter, and sort forms are plain GET forms, which are hard navigations, so on the page that follows `document.referrer` is the previous listing address including `?q=anna`, and stays so for every client side navigation after it. The shared `httpHeaders` deny list (`forwarded`, `-ip`, `remote-`, `via`, `-user`) and the SDK's own sensitive snippets do not match `referer`, and `scrubEvent` only rewrites `request.url`, `request.query_string`, and breadcrumbs. Spans are streamed (as the file's own comment notes), so `beforeSendTransaction` never sees them either. `sentry.shared.test.ts` only asserts the query param deny list, not headers.
**Why it matters**: AC-16 and rule 3 say the search text never reaches PostHog, replay, or Sentry, and the extra instruction for this review says the same. A visitor who types a name or a phone number into the search box and then applies a filter has it sent to Sentry with every error and every pageload span of that document, on both the client and the server project. PostHog's `$referrer` is scrubbed, so the two tools are inconsistent.
**Suggested fix**: Add `referer` to the `httpHeaders` deny list in `sentryDataCollection` (the SDK then filters it at collection time for events and spans, client and server), and extend `scrubEvent` to strip sensitive params from a `request.headers` referer value as a second line. Add unit tests: the deny list contains `referer`, and `scrubEvent` on an event whose `request.headers.Referer` is `https://leal.world/trips?q=anna&sort=newest` returns it without `q`. Re-run the PostHog and Sentry steps of `verify.md` with a hard navigation (apply a filter from a `?q=` page) and check the segment span attributes.

### 🟠 PostHog heatmap events send the page address, search text included, as an object key, `src/lib/observability/pii.ts:108` and `src/instrumentation-client.ts:93`

**Problem**: posthog-js heatmaps (`$$heatmap` events) send `$heatmap_data` as an object keyed by the full `location.href`; only ad click ids are masked, and only when `mask_personal_data_properties` is on (checked in the installed 1.434.15 bundle). Heatmaps start when the PostHog project's heatmap setting is on, because `capture_heatmaps` is not set in `posthog.init` and the SDK then follows the server flag. `stripSensitiveParamsDeep` rewrites string values only and copies objects with their original keys, so `{"https://leal.world/trips?q=anna": [...]}` passes `before_send` untouched. The same hole exists for booking `?token=` addresses. The unit tests build events with the address in values (`$current_url`, `$elements_chain`, `$snapshot_data`) and never a keyed object.
**Why it matters**: A direct leak of `q` (and of a booking view token) into PostHog, from a feature nobody uses in this product, switched on by a default project setting the code does not control.
**Suggested fix**: Set `capture_heatmaps: false` in `posthog.init` (nothing in the spec or the brief uses heatmaps), and make the deep scrub also rewrite object keys (merging keys that collapse to the same address) so any other key by address event is covered. Add a `scrubAnalyticsEvent` unit test with a `$heatmap_data` object keyed by a `?q=` address.

## Minor

### 🟡 Every authenticated user can read `site_settings.updated_by`, `supabase/migrations/20261012172704_discovery.sql:64` and `:180`

**Problem**: `grant select on public.site_settings to authenticated` covers all columns and the select policy is `using (true)` for `anon, authenticated`, so an agency login can read the id of the admin who last changed the hero image. The spec table says anon reads `hero_image_path` only and "admin reads and updates"; the pgTAP file asserts only that anon cannot read `updated_by`.
**Why it matters**: Small (an opaque auth user id), but it is a column grant wider than the spec lists, and rule 3 plus "never inherit grants a slice didn't earn" are the project's stated bar.
**Suggested fix**: A new migration (the file is already on the cloud) revokes the table level select from `authenticated` and grants `select (id, hero_image_path, updated_at)` (or `hero_image_path` only plus an admin read of the rest through a policy), then a pgTAP check that `authenticated` has no select on `updated_by`. The admin page and `setHeroImage` read only `id` and `hero_image_path`.

### 🟡 A failure of the next dates call takes the whole page down, `src/lib/discovery/queries.ts:152`

**Problem**: `loadNextDepartures` throws on any error, and home, `/trips`, and destination pages await it before rendering, so a transient error in the definer function is a 500 on the front door. AC-3 only defines the case where the query returns nothing for a trip.
**Why it matters**: The brief's priority is working transactions; browsing should survive a hiccup in a decoration of the card. Showing "No dates available yet" on error would be a false statement (rule 2), so the right degraded form is a card without the date line.
**Suggested fix**: Catch the error in the page level call, raise an alert (as the load cap does), and render the cards with no date line; keep throwing for the trips read itself. Decide the wording with the owner if a line is wanted.

### 🟡 Untested logic in the content actions and the language switch allowlist, `src/lib/content/schemas.ts:16`, `src/lib/content/actions.ts:135`, `src/lib/admin/schemas.ts:48`, `src/components/locale-switch.tsx:15`

**Problem**: `isDestinationImagePath`, `isHeroImagePath`, `prepareContentImageSchema`, `agencyTaglineSchema` (whitespace collapse, blank to null, 80 characters), the cleanup branches of `setDestinationImage` and `setHeroImage` (a refused save removes only the new upload, a replaced file is removed after the save, the same path is never removed), and `keptQuery` (the allowlist that keeps tokens out of the language switch) have no unit test. `guards.test.ts` proves only that each action checks the staff row first, and the matching `verify.md` steps for the switch and the admin screens are still unchecked.
**Why it matters**: The database rejects bad paths and the e2e journey covers one happy upload, but the cleanup logic can delete storage objects and the allowlist is the only thing keeping access tokens out of the other language's address (rule 9).
**Suggested fix**: Add a `schemas.test.ts` for the two path rules, the prepare schema, and the tagline schema; a small mocked client test for the three cleanup cases of the two image actions; export `keptQuery` (or move it to `src/lib/`) and test that `token`, `ct`, and `email` are dropped while `q`, `dur` (repeated), `min`, `max`, `sort`, and `page` survive.

## Nits

- ⚪ `src/lib/discovery/params.ts:102`, `Number()` accepts `"1e3"`, `"0x10"`, `" 5 "`, and `"+5"` as pages 1000, 16, 5, and 5, while AC-1 says anything that is not a whole number above 0 counts as page 1. A strict `/^\d+$/` test matches the spec and the price bound parser next to it.
- ⚪ `messages/ar.json:105`, `holdBody` hard codes the plural form "دقائق" for `{minutes}`; it reads wrongly if the hold time is ever 11 or more. Use an ICU plural like the other counted strings.
- ⚪ `supabase/migrations/20261012172704_discovery.sql:220`, the 48 id cap lets one anonymous call run up to 2,880 seat counts (48 trips by 60 dates), while no page asks for more than 12 ids; keep it on the G1 rate limit agenda, or lower the cap.
- ⚪ `supabase/migrations/20261012172704_discovery.sql:162`, `is_featured` joins the audited trip columns, so every `trip.created` entry now records `is_featured: false` and the audit page shows a "Featured on home" change on creation. Harmless noise; `022_trips_audit` was updated to accept it.
- ⚪ `src/app/[locale]/destinations/[slug]/page.tsx:17` and `src/components/discovery/listing-pagination.tsx:5`, public pages import `SLUG_MAX`, `SLUG_PATTERN`, and `pageWindow` from `src/lib/admin/`. They are pure, but a shared `src/lib/` home would keep the public bundle from depending on admin modules.
- ⚪ `src/app/[locale]/(staff)/admin/content-image-field.tsx:12`, `src/lib/content/actions.ts:17`, import order has an alias import after a relative one and a type import last; harmless to the build, inconsistent with the neighbouring files.

## Strengths

- The migration is tight: grants start from `revoke all` and name exact columns, both new image guards check the file's type and size in `storage.objects`, the singleton table cannot be added to or removed from, and every new function is revoked from `public`, `anon`, `authenticated`, and `service_role` before the one grant. `api.trips_next_departures` sets `search_path = ''`, qualifies every reference, repeats the visibility test by hand, clamps the cutoff like `trip_departures`, caps ids, and reuses `private.departure_seat_counts` so a card can never promise more than checkout holds (rule 1).
- `060_discovery.test.sql` runs as `anon`, `authenticated`, and system, covers the sold out versus no dates split, the 60 date window, the negative and oversized cutoff, the 48 id limit, live holds, refused images, audit verbs, and the storage folder matrix; `005`, `020`, and `022` were updated on purpose rather than loosened.
- Public reads are one anonymous table read plus one definer call per page, filtered by pure, well tested TypeScript; visibility is never decided in application code, so a mistake in a filter cannot publish a draft. The paging redirect is built only from a constant path, a validated destination slug, and normalized parameters, so it cannot be an open redirect.
- The language switch keeps an allowlist of listing parameters instead of dropping a deny list, and the scrubbing work is thorough where it looked: values in addresses, `$elements_chain` hrefs, replay attributes through `maskAttributeFn` (checked in the installed recorder), blocked hidden `q` inputs, a masked echo heading, Sentry replay pausing on sensitive addresses, and span URL filtering through the shared deny list.
- Cards state only facts from the database ("Only N seats left" comes from the real counter, no rating, booked count, or "best"), content is rendered as escaped text, logical Tailwind classes are used throughout, and every new staff action starts with `requireAdmin()` and is in `guards.test.ts`.

## Test coverage

Strong for the database (71 new pgTAP checks plus updated `005`, `020`, `022`) and for the pure list logic (`discovery.test.ts`: parameters, buckets, search, paging, tie breaks, date line, home rows, metadata, sitemap, robots), and `pii.test.ts`, `sentry.shared.test.ts`, and `messages.test.ts` lock the address scrubbing and message parsing. The two e2e journeys exercise the happy path from admin upload to tourist search, Arabic, sitemap, and unpublish. Gaps: no test for header or object key scrubbing (the two Major findings), no unit tests for `src/lib/content/schemas.ts`, `agencyTaglineSchema`, the image action cleanup branches, or the language switch allowlist, and the unchecked UI steps in `verify.md` (hero upload and fallback, destination tile image, language switch with `?token=`, Arabic and 360/430px layouts, admin screens, audit entries in the browser) still need a pass before merge.

## Resolution (2026-10-14, owner: "everything")

| Finding | Outcome |
|---|---|
| Major: `Referer` in Sentry events and spans | Fixed. `referer` and `referrer` join the `httpHeaders` deny list; `scrubEvent` strips a referer value too. Tests in `sentry.shared.test.ts`. |
| Major: PostHog heatmap keys | Fixed. `capture_heatmaps: false`; the deep scrub rewrites object keys that are addresses and merges keys that collapse. Test in `pii.test.ts`. |
| Minor: `site_settings.updated_by` readable | Fixed in a new migration (`20261014050000_site_settings_read_grants`): signed in users read `id` and `hero_image_path` only. pgTAP 060 checks it. |
| Minor: failed dates call is a 500 | Fixed. `loadCardDepartures` alerts and returns null; cards render without a date line. `queries.test.ts`. |
| Minor: untested logic | Fixed. `content/schemas.test.ts`, `content/actions.test.ts` (all cleanup branches), tagline schema tests, and the language switch allowlist moved to `languageSwitchQuery` with tests. |
| Nit: `Number()` page parsing | Fixed: digits only (AC-1). Tested. |
| Nit: Arabic `holdBody` plural | Fixed with an ICU plural in both languages. |
| Nit: 48 id cap | Kept; noted on the G1 agenda (progress tracker). No page asks for more than 12 ids. |
| Nit: `is_featured` in `trip.created` audit | Accepted as is: harmless noise, and `022` already expects it. |
| Nit: public pages import from `src/lib/admin/` | Fixed: `src/lib/slug.ts` and `src/lib/pagination.ts`; admin modules re-export them. |
| Nit: import order | Fixed. |
