# Verify: discovery pages (slice 06a) · spec 0005 · updated 2026-10-13

_Steps derived from spec 0005 acceptance criteria and its value sourcing table. `/check verify` runs these; `/test` locks the durable ones. Slice 06b (display currency, AC-20 to AC-26) adds its own steps when it is built._

## UI / manual

- [ ] Open `/` at 390px in English: hero with the tagline, the supporting line, and a search card; destination tiles only for destinations with a visible trip; the featured row with flagged trips first, each with the "Featured" mark; four steps; trust facts; partner agencies; the support line → AC-9, AC-10, AC-11, AC-12
- [ ] Set a hero image on `/admin/home`: the home hero shows it under a dark overlay with readable text; remove it: the hero is the brand colour again → AC-9, AC-13
- [x] Email off (`emailStatus().on` false): in How booking works, step 4 reads "Your confirmation shows on screen straight after payment." and the Trust section shows 3 fact cards, none titled "Confirmation by email". Email on: step 4 reads "...straight after payment, and arrives by email." and a fourth card "Confirmation by email" shows → AC-12
- [ ] With `NEXT_PUBLIC_SUPPORT_WHATSAPP` unset, the support band says "WhatsApp support coming soon"; set, it shows "Chat on WhatsApp" opening wa.me with no booking reference → AC-12
- [x] Search "safari" from the home hero: lands on `/trips?q=safari`, shows only matching trips, and the page has `noindex, follow` → AC-4, AC-15
- [ ] Search a word that only appears in an agency name or a summary: the trip is found; search "zzzz": "No trips match", "Clear search" drops only `q`; on `/ar/trips?q=zzzz` the note says trip names are in English → AC-4
- [ ] `/trips?min=500&dur=half&dur=multi&sort=price_asc`: only trips of 500 EGP or more that last 4 to 8 hours or several days, cheapest first; each chip removes its own filter; "Clear all" keeps `q` and `sort` → AC-5, AC-6, AC-7
- [x] `/trips?min=900&max=100` behaves as 100 to 900; `/trips?min=١٥٠٠` behaves as 1500; `/trips?min=abc` drops only that bound → AC-5, AC-7
- [x] `/trips?q=&min=&max=&sort=newest&page=` is the same page as `/trips` and is indexable → AC-7, AC-15
- [ ] `/trips?page=99999&sort=price_desc` redirects to the last page keeping `sort`; an empty list never redirects from page 1 → AC-1
- [x] Cards: a trip with a child price says "per adult"; one with a mandatory extra cost shows "+ mandatory fees paid on site"; a date with 3 seats or fewer says "Only N seats left"; a trip whose dates are all full says "Sold out"; a trip with no dates, or only a date inside 24 hours, says "No dates available yet" → AC-2, AC-3
- [ ] `/destinations/dahab`: banner (destination image, else brand colour), name, trip count, the same listing with Dahab fixed; `/destinations/no-such-place` is the 404 page; a destination with no visible trip says "No trips here yet" and is `noindex` → AC-8
- [ ] A destination with no own image shows its newest trip's cover on its home tile; after uploading an image the tile uses it → AC-11
- [ ] On a trip page at 1280px the breadcrumb destination links to its destination page; the header has an inline search field; at 390px a search icon instead → AC-8, AC-19
- [ ] Checkout and booking pages keep the minimal header (logo and language only) → AC-19
- [ ] On `/trips?q=safari&dur=half`, the language switch opens `/ar/trips?q=safari&dur=half`; on a page with `?token=` or `ct=` the switch drops them → AC-19
- [ ] Every new page at 360, 390, and 430px in English and Arabic: right to left in Arabic, Western digits, no horizontal page scroll, tap targets of 44px → AC-18
- [ ] Admin `/admin/destinations`: add a destination (slug prefilled from the name), rename it, upload, replace, and remove its image; refused cases show a message → AC-13
- [ ] Admin trip editor: tick "Featured on the home page", save: the trip leads the home row with the mark; untick: the mark is gone → AC-10
- [ ] Admin agency page: set a title, it appears under the agency in the home partner row → AC-12, AC-13
- [ ] Audit log: one entry each for the featured flag (`trip.updated`), the destination image (`destination.updated`), the agency title (`agency.updated`), and the hero (`site_settings.updated`, subject "Home page") → AC-13
- [ ] Unpublish a trip: on the very next request it is gone from the home row, `/trips`, its destination page, and `/sitemap.xml` → AC-17
- [ ] PostHog: opening home sends `homepage_viewed`; a search sends `search_submitted` with the query length and result count only; a filter sends `filters_applied`; no event or `$current_url` contains the search text, and Sentry and replay addresses have no `q` → AC-16

## Commands

- [x] `npm run test:db` → 655 tests pass, including `060_discovery` → AC-3, AC-10, AC-13, AC-14
- [x] `npx vitest run src/lib/discovery src/lib/observability src/lib/actions` → pass → AC-1, AC-4 to AC-7, AC-10 to AC-12, AC-15, AC-16
- [x] `npm run test:e2e -- --workers=2` → 19 journeys pass, including `discovery.spec.ts` → AC-1 to AC-19
- [x] `curl -s http://localhost:3000/sitemap.xml` lists home, `/trips`, destinations with trips, and trips in both languages with alternates; `curl -s http://localhost:3000/robots.txt` disallows staff, checkout, booking, and API paths in both languages → AC-15

## Acceptance criteria coverage

- AC-1 paging and redirect · AC-2, AC-3 card facts · AC-4 search · AC-5 to AC-7 filters, sort, URL state · AC-8 destination pages · AC-9 to AC-12 home · AC-13 admin content and audit · AC-14 pgTAP and the anonymous probe · AC-15 metadata, sitemap, robots · AC-16 events and scrubbing · AC-17 freshness · AC-18 phone and Arabic layout · AC-19 header and language switch
- AC-20 to AC-26 belong to slice 06b (not built)
