# Verify: Trips, media, and the public trip page (slice 02a) · spec 0003 · updated 2026-10-08

_Steps derived from spec 0003 acceptance criteria (slice 02a) and its Value sourcing table. `/check verify` runs these; `/test` locks the durable ones. Run locally: `npm run db:start`, `npm run db:env`, `npm run db:seed`, `npm run dev`; sign in as `admin@jawla.local`._

## UI / manual

- [ ] `/admin/trips/new`: the Agency list shows only active agencies; type a title → the web address fills from it; create → lands on the editor as a Draft → AC-2
- [ ] Create a second trip with the same web address → "That web address is already in use." → AC-2
- [ ] Editor: fill summary, description (two paragraphs), price `1,500`, duration 8 hours, inclusions, one other item each side, three itinerary steps (one without a day, two on day 1 with times), a mandatory extra cost with an amount and an optional one without, pickup area and instructions → Save → "Saved." → AC-3
- [ ] Mark an extra cost mandatory with no amount → Save → "Every mandatory extra cost needs an amount." → AC-3, rule 2
- [ ] Duration days 1 and nights 0 → Save → the duration error → AC-3
- [ ] Add photos: a 3000px PNG becomes one JPEG at most 2400px on the long edge (check `storage.objects` metadata `image/jpeg`); a `.heic` file is refused before upload with the list of formats that work → AC-5
- [ ] Add an MP4 under 60 seconds → a video tile with a poster; an MP4 longer than 60 seconds is refused → AC-5
- [ ] Add a 13th photo or a 3rd video → refused (`media_limit`) → AC-5
- [ ] Caption a photo, move it later, delete a video → caption saved, order changed (cover = first photo), files gone from the bucket → AC-5
- [ ] Publishing panel lists every missing item on an empty draft; after filling everything and one photo → "Everything needed to publish is in place." → Publish → "Published." → AC-6
- [ ] Published trip: the web address field is read only; clearing the price and saving → refused with "Price per person" missing → AC-3, AC-4
- [ ] Delete the last photo of a published trip → refused (`last_photo`) → AC-5
- [ ] Published trip shows no "Delete draft" form; a never published draft with a photo deletes, and its folder in the bucket is empty afterwards → AC-7
- [ ] `/admin/trips`: newest change first, agency and status filters, "Hidden: agency disabled" on a published trip of a disabled agency → AC-8
- [ ] `/admin/trips/<id>/preview` of an empty draft shows "Missing: summary / price / duration / pickup area / photos", the page is `noindex`, no `trip_viewed` is sent → AC-9
- [ ] `/trips/<slug>` at 390px: gallery first (counter `1 / N`, Gallery button), title, "Dahab · by <agency>", chips (duration, pickup, free cancellation, included items), summary box, "EGP 1,500 per person" with no "From", "+ mandatory fees paid on site" linking to Extra costs, Dates placeholder with disabled Reserve Now and Compare, itinerary timeline, included / not included, extra costs (mandatory first, unit, "Paid to the agency on the day", "Varies"), pickup with "Pickup time is the departure time.", cancellation rules, What to expect, agency block, "WhatsApp support coming soon", sticky bottom bar → AC-11
- [ ] Same page at 1280px: breadcrumb, title, chips, mosaic with Gallery on the last tile, summary + price card row, sticky section tabs after scrolling past the gallery, "Trip details" sidebar with the itinerary (not repeated in the main column), no bottom bar → AC-11, AC-12
- [ ] Gallery viewer: opens from a tile or Gallery, arrows and counter, thumbnails on desktop, swipe on phones, closes with the close button, Escape, or a tap on the dark area, and focus returns to the opener; a video plays only after a tap → AC-12
- [ ] `/ar/trips/<slug>`: right to left chrome, trip content left to right in English, Western digits in prices and durations, `name_ar` used for the agency when set, arrows mirrored → AC-11
- [ ] Unpublish → the next request to both language pages is the localized 404; draft, unknown slug, and a trip of a disabled agency give the same 404; enabling the agency brings it back with no status change → AC-10
- [ ] Signed in as admin, the public page shows exactly the published content (no draft edits leak, no admin only fields) → AC-10
- [ ] Audit log, filter "Trips": `trip.created`, `trip.updated` (price shown as EGP), `trip.published`, `trip.unpublished`; filter "Trip media": entries name the parent trip; a caption edit or a move writes nothing → AC-16

## Value sourcing checks

- [ ] Price: set 1500 EGP → stored `price_per_person_piasters = 150000`; English shows "EGP 1,500", Arabic shows "1,500" with Western digits → value sourcing (price)
- [ ] Agency name: set `name_ar` on the agency → Arabic page shows it, English shows `name` → value sourcing (agency name)
- [ ] Fees line appears only when at least one extra cost is mandatory → value sourcing (fees line)
- [ ] Chips: only checklist items marked Included appear; Not stated items appear nowhere → value sourcing (chips)
- [ ] Duration: 1.5 hours → "1.5 hours"; 3 days 2 nights → "3 days, 2 nights" (Arabic plural forms on `/ar`) → value sourcing (duration)
- [ ] Cover and order: move a different photo to first → it becomes the cover and the Open Graph image; videos never become the cover → value sourcing (cover, gallery order)
- [ ] Image URLs go through `/_next/image?url=<supabase>/storage/v1/object/public/media/...` → value sourcing (image URL)
- [ ] Page metadata: title "<trip title> | Jawla" (Arabic "| جولة"), description = summary, canonical to its own language, `en` / `ar` / `x-default` alternates, `og:image` with `w=1200` → AC-13
- [ ] Cancellation wording and chip use `platform.freeCancellationHoursBeforeDeparture` (24) → value sourcing (cancellation)
- [ ] With PostHog configured, one `trip_viewed` per public page open with `trip_id`, `trip_slug`, `locale` and nothing else → AC-14
- [ ] Missing items list after a refused publish comes from `publishReadiness` and matches the database refusal → value sourcing (missing items)
- [ ] Admin list order is `updated_at desc`; editing an older trip moves it to the top → value sourcing (admin list order)

## Commands

- [ ] `npm run test:db` → 247 tests pass (020 access matrix, 021 guards, 022 audit, 023 media race) → AC-1, AC-2, AC-4 to AC-7, AC-15, AC-16
- [ ] `npm test` → unit tests pass (schemas, readiness, formatting, content shaping, metadata, image config, browser media checks, guards test covers every new action) → AC-3, AC-6, AC-11, AC-13, AC-17
- [ ] `npm run test:e2e` → 13 journeys pass, including publish → EN/AR pages → unpublish 404, disabled agency hides the trip, anonymous REST probe → AC-6, AC-10, AC-11, AC-15, AC-17
- [ ] Build with empty `NEXT_PUBLIC_SUPABASE_URL` → succeeds with a warning, no throw → AC-17
- [ ] Anonymous REST: `GET /rest/v1/trips?select=*` and `/rest/v1/agency_contacts?select=agency_id` with the publishable key → refused → AC-15

## Acceptance-criteria coverage

- AC-1 · pgTAP 020, 021, 022 (seeds, unique names, fixed slug, no delete)
- AC-2 · UI steps 1 to 2, pgTAP 021, e2e publish journey
- AC-3 · UI steps 3 to 5 and 11, unit schemas tests, pgTAP 021
- AC-4 · UI step 11, pgTAP 021
- AC-5 · UI steps 6 to 9 and 12, pgTAP 021 and 023, unit browser media tests
- AC-6 · UI step 10, pgTAP 021, e2e
- AC-7 · UI step 13, pgTAP 021 and 022
- AC-8 · UI step 14, e2e hide journey
- AC-9 · UI step 15
- AC-10 · UI steps 20 to 21, e2e publish and hide journeys
- AC-11 · UI steps 16 to 19, value sourcing checks, e2e
- AC-12 · UI steps 17 to 18, value sourcing (cover, image URL)
- AC-13 · value sourcing (metadata), unit metadata tests
- AC-14 · value sourcing (`trip_viewed`)
- AC-15 · pgTAP 020, e2e REST probe, commands
- AC-16 · UI step 22, pgTAP 022, unit audit format tests
- AC-17 · unit image config tests, commands (build without Supabase), e2e (local Supabase resizing)
