# 0003. Trips, media, and the public trip page

**Date**: 2026-10-08
**Status**: Accepted (ratified by owner 2026-10-08)

> Decision history (context, options considered, rationale): [rationale.md](rationale.md).

## Summary

Admins can now build a complete trip listing (destination, price, duration, itinerary, what is and is not included, extra costs, pickup, photos and short videos), preview it, and publish it to a public page at `/trips/<slug>` in English and Arabic. Photos and videos live in a public Supabase storage bucket and reach phones through Next.js image resizing, so no new media vendor is added (open question Q11, resolved). Agencies also gain public profile fields and private contact details that only our team and the agency itself can read, and admins get an optional "Suggest summary" button backed by a free AI model on OpenRouter that never publishes anything without a human save. The work is split into two slices: 02a sells a trip end to end; 02b adds the agency profile, the AI button, and the extra search engine features, and can slip without blocking position 03.

## Requirements

**User stories**:
- As an admin, I want to create a trip for an agency, add its photos and videos, and publish it, so tourists can see a real listing.
- As an admin, I want to preview a draft exactly as tourists will see it, so I catch mistakes before publishing.
- As a tourist on a phone, I want a fast trip page with real photos, a clear price, what is included, extra costs, and pickup, so I can decide whether to book.
- As an admin, I want each agency's contacts stored privately, so our team can reach the agency without ever exposing them publicly.
- As an agency user, I want to see the contact details the platform has on file for us, so I can tell the team when they are wrong.
- As an admin, I want a suggested summary I can edit, so writing listings is faster without letting a machine publish claims.

**Acceptance criteria**:

*Slice 02a*

- **AC-1**: Destinations exist as records with a slug (same rules as agency slugs, unique, fixed after creation) and a name (max 80, unique ignoring case). The migration seeds Dahab, Siwa, Marsa Alam, Hurghada, Luxor, and Aswan. Anyone, including anonymous visitors, can read destinations. Nobody can delete one.
- **AC-2**: An admin can create a draft trip by choosing an active agency and a destination and entering a title (max 120) and a slug (prefilled from the title, trimmed and lowercased on the server, same rules as agency slugs, unique among trips). Creating a trip for a disabled agency is refused with `agency_disabled`. A trip's agency never changes after creation.
- **AC-3**: An admin can edit every trip field, and saving takes effect immediately, including on a published trip (last save wins): summary (max 160), description (plain text, max 5000), price per person (whole EGP, 1 to 1,000,000, stored as piasters), duration as either hours (0.5 to 24 in half hour steps) or days and nights (days 1 to 30, nights equal to days or days minus one, never 1 day with 0 nights), the inclusion checklist (transport, guide, meals, accommodation, equipment, entry tickets, each `included`, `not_included`, or not stated), up to 10 other included and 10 other not included items (max 100 each), itinerary steps (max 30, each with optional day 1 to 30, optional `HH:MM` time, required title max 100, optional details max 500), extra costs (max 15, each with label max 100, mandatory flag, unit `per person` or `per booking`, and amount in whole EGP 1 to 1,000,000 that is required when mandatory and optional otherwise; every extra cost is paid to the agency on the day, never online, so checkout never adds it), pickup area (max 120), and pickup instructions (max 1000). Long text is plain text: rendered escaped, a blank line starts a new paragraph, no links or HTML. While a trip is published, a save that would leave a publish requirement (AC-6) empty is refused with `trip_incomplete`.
- **AC-4**: The slug can change until the trip is first published; after that the database refuses any change with `slug_locked`.
- **AC-5**: An admin can add photos (JPEG, PNG, or WebP as picked, max 15 MB; the browser shrinks each to at most 2400 pixels on the long edge and re-encodes it as JPEG, so every stored trip photo is JPEG and carries no location metadata) and videos (MP4 only, max 25 MB, max 60 seconds checked in the browser only; the browser captures a JPEG poster frame, and a video it cannot read is refused). Files upload straight from the browser to the `media` bucket. Each trip holds at most 12 photos and 2 videos (amended 2026-12-12, owner: at most 15 photos and 3 videos per trip and 25 photos and 5 videos per agency, from `private.media_limit`, migration `media_limits`) (`media_limit`, enforced in the database, safe when two uploads race). A media row is accepted only when its file exists in the bucket under that trip's folder with the right type and size for its kind (`upload_missing`). New media goes to the end of the order. Each photo has an optional caption (max 160) used as its alt text. Admins can move media up or down; the first photo in the order is the cover. Only position and caption can change after upload. Deleting media removes the row and the file; deleting the last photo of a published trip is refused with `last_photo`. HEIC and other formats are refused before upload with a message saying which formats work.
- **AC-6**: Publishing is refused by the database with `trip_incomplete` unless title, slug, summary, description, price, duration, and pickup area are set and the trip has at least one photo; the admin sees which items are missing. Publishing a trip of a disabled agency is refused with `agency_disabled`. Allowed status moves: draft to published, published to unpublished, unpublished to published; any other move is refused with `invalid_transition`. The first publish records `first_published_at`; every publish records `published_at`; nobody can set or clear either one directly.
- **AC-7**: An admin can delete a trip only if it was never published (otherwise `trip_was_published`); its media rows and every file in its storage folder are deleted with it (one `trip.deleted` audit entry plus one `trip_media.deleted` per media row).
- **AC-8**: The admin trips list shows 50 per page (numbered pages), newest change first, filterable by agency and status, with title, agency, destination, status, and a "Hidden: agency disabled" mark on published trips whose agency is disabled.
- **AC-9**: `/admin/trips/<id>/preview` renders the real public trip page component for a trip in any status, for admins only, with `noindex`, and fires no `trip_viewed`. Fields a draft has not filled yet show a "Missing: <field>" placeholder, and a trip with no media shows a neutral empty gallery block.
- **AC-10**: `/trips/<slug>` and `/ar/trips/<slug>` show a trip only when it is published and its agency is active; drafts, unpublished trips, trips of disabled agencies, and unknown slugs all render the same localized 404 page. Public pages read data through a client that never sends a session, so a signed in staff user sees exactly what an anonymous visitor sees. A disabled agency's published trips disappear while it is disabled and return when it is enabled, with no status change.
- **AC-11**: The trip page follows the layout in `docs/design/README.md` (Klook structure, Leal tokens). On phones it shows, in this order: the gallery, title, a meta line (destination and agency name, `name_ar` on Arabic pages when set), a chips row (duration, pickup area, free cancellation until 24 hours before, and each included checklist item), the summary box, the price per person in EGP (formatted for the page language with Western digits, no "From") followed, when the trip has mandatory extra costs, by "+ mandatory fees paid on site" linking to the extra costs section, the Dates section, the itinerary as a timeline (steps without a day first, then one collapsible group per day, open by default, each in the order entered), included and not included (checklist items plus other items; not stated items are left out), extra costs with mandatory items first, each showing its amount, its unit (per person or per booking), and that it is paid to the agency on the day (optional items without an amount say "varies"), pickup area and instructions with a note that pickup time is the departure time, the cancellation rules in plain words (free cancellation until 24 hours before departure, no refund within 24 hours, full refund when the agency cancels), the description ("What to expect"), and the agency block; a sticky bottom bar holds the price, the fees line, and Reserve Now. On desktop (1024px and up) a breadcrumb sits above the title, the summary box and a price card share a row under the gallery, sticky section tabs appear once the gallery scrolls away, and the itinerary moves into a sticky "Trip details" sidebar beside the main column (not repeated in it); there is no bottom bar. Extra costs, pickup, and cancellation are never collapsed. Parts whose positions have not shipped appear as placeholders: the Dates section shows "Dates coming soon" with disabled "Reserve Now" (primary) and "Compare" (secondary) buttons and a "Booking opens soon" hint, Reserve Now is disabled in the price card and the bottom bar too, and a "WhatsApp support coming soon" line closes the page. Nothing from the reference that the brief excludes appears (ratings, reviews, booked counts, badges, wishlist, cart, share, map, FAQs, "Instant confirmation"). No agency phone, WhatsApp, email, or website ever appears. Page chrome is in the page language; trip content is English and each content block is marked `lang="en" dir="auto"` so it reads correctly inside right to left pages.
- **AC-12**: Gallery order is the cover photo first, then every other photo and video in their order. On phones the gallery is a full width swipe carousel with a counter over all media ("1 / 8") and a "Gallery" button; on desktop it is a mosaic (one large photo and a 2 by 2 grid, adapting when there are fewer than five items) with a "Gallery" button on the last tile. Videos show their poster with a play button and download nothing until tapped; they never autoplay. Tapping a photo or the "Gallery" button opens a full screen viewer (dark overlay, previous and next arrows that flip in Arabic, the counter, and a thumbnail strip on desktop) that swipes between items, closes with a close button, Escape, or a tap on the backdrop, and returns focus to what opened it. Images are served through Next.js image resizing in modern formats at the size each screen needs; only the first image loads eagerly. Alt text is the caption, or "<title>, photo N" when there is none (N counts photos only).
- **AC-13**: Each public trip page has a unique URL, a page title of "<trip title> | <brand name>", a meta description equal to the summary, Open Graph title, description, and image (the cover photo resized to 1200 pixels wide), a canonical URL to its own language version, and `en`, `ar`, and `x-default` (English) alternates. Trip pages are indexable now (owner decision); staff and admin pages stay `noindex`.
- **AC-14**: Opening a public trip page fires one `trip_viewed` event with the trip id, slug, and page language, and no personal data.
- **AC-15**: Row level security and storage: anonymous callers can read destinations (`id`, `slug`, `name`), the public columns of active agencies (`id`, `slug`, `name`, `name_ar`, `logo_path`, `about`, `office_area`, `founded_year`, plus `disabled_at`, which is always empty in rows they can see), published trips of active agencies, and those trips' media rows, and nothing else (no drafts, no contacts, no disabled agencies, no `disabled_reason`, no `created_by`, no write or truncate rights). An agency user keeps the 0002 access plus read only access to their own agency's contacts, and no trip access yet (position 07 adds it). Admins read and write everything in this position. In the `media` bucket only admins can upload (into a `trips/<id>/` or `agencies/<id>/` folder), list, or delete, and nobody replaces a stored file (amended 2026-10-09, owner, after the security review); anyone can fetch a file by its public URL. The bucket refuses types other than JPEG, PNG, WebP, and MP4, and files over 25 MB.
- **AC-16**: Audited changes write exactly one entry each in the same transaction: `trip.created`, `trip.published`, `trip.unpublished`, `trip.updated` (title, slug, price, duration fields, destination, extra costs), `trip.deleted`; `trip_media.created` and `trip_media.deleted` (moves and caption edits are not logged); `agency.updated` for about, office area, founded year, and logo; `agency_contact.created` and `agency_contact.updated` recording only that the contacts changed, never their values; `destination.created` and `destination.renamed`. The admin audit page's entity filter gains trip, trip media, destination, and agency contact, and each entry names its subject: the trip title, the parent trip title for media, the destination name, or the agency name for contacts; piaster amounts are shown as EGP.
- **AC-17**: Next.js image resizing accepts only public files of the `media` bucket on the configured Supabase host, and local development and end to end runs can resize images from the local Supabase. A build without Supabase settings (CI) still succeeds.

*Slice 02b*

- **AC-18**: An admin can edit an agency's public profile: about (plain text, max 2000), office area (max 120), founding year (1900 to the current year in Cairo), and a logo (JPEG, PNG, or WebP, max 2 MB as picked, shrunk in the browser to 512 pixels, kept as PNG or WebP when it has transparency and as JPEG otherwise; can be replaced or removed, and the old file is deleted).
- **AC-19**: An admin can set an agency's private contacts: phone and WhatsApp (digits, spaces, and a leading `+`, 8 to 20 characters), email (valid, lowercased), contact person (max 120), notes (max 1000), all optional. Admins and that agency's own active login can read them; anonymous callers and other agencies cannot. Contacts never appear on a public page, in analytics, logs, error reports, or session recordings.
- **AC-20**: The agency portal home (English and Arabic) shows a read only "Contact details on file" card, masked from session recording and analytics capture.
- **AC-21**: The trip page's agency block also shows the logo, "Operating since <year>" when a founding year is set, and the office area. It does not link anywhere until position 08.
- **AC-22**: In the trip editor, "Suggest summary" sends the trip's title, destination name, duration, and the description as currently typed (unsaved values, description at least 80 characters) through the AI door to the OpenRouter model named by `OPENROUTER_MODEL`, and fills the summary field with English text of at most 160 characters without saving. The admin edits and saves as usual. When the key or model is not configured, the call fails, takes over 15 seconds, hits a quota, or returns no answer text (a reasoning model that stops with `finish_reason` `length` before answering), the admin sees "Suggestion unavailable, write it yourself" and the field is untouched. Only admins can call it; it never sends agency contacts, and email addresses and phone numbers typed into the description are replaced with placeholders before sending. A summary is required to publish either way.
- **AC-23**: Each trip page embeds JSON-LD (structured data for search engines) of type `TouristTrip` with name, description (summary), images, itinerary step titles, provider (agency name), and an `Offer` with the price per person and `EGP`. The sitemap and robots file moved to spec 0005 (AC-15, 2026-10-12).
- **AC-24**: Moved to spec 0005 (AC-13, 2026-10-12): add, rename, and image on `/admin/destinations`.
- **AC-25**: Above the agency block, "More trips in <destination>" lists up to 4 other published trips of active agencies in the same destination, most recently published first, each with its cover, title, agency name, duration, and price per person, linking to its page; the section is hidden when there are none. The preview page shows it only for published trips.

## Decision

**Chosen option**: Option 1: Supabase Storage plus Next.js image resizing, MP4 video in the same bucket

All trip and agency media lives in one public Supabase bucket written only by admins, photos are shrunk in the browser before upload and resized for each screen by Next.js on Vercel, and short MP4 videos play only when tapped.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`)

## Rationale

Reasoning, options, and the calls made without asking: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (one migration, `npx supabase migration new trips_catalog`):

| Table | Column | Type | Rules |
|---|---|---|---|
| `destinations` (new) | `id` | uuid | primary key, generated |
| | `slug` | text | required, unique, `^[a-z0-9]+(-[a-z0-9]+)*$`, max 60, fixed after creation |
| | `name` | text | required, max 80, unique on `lower(name)` |
| | `created_at`, `updated_at`, `created_by` | | as `agencies` in 0002 |
| `agencies` (extend) | `logo_path` | text | optional; must start with `agencies/<id>/` |
| | `about` | text | optional, max 2000 |
| | `office_area` | text | optional, max 120 |
| | `founded_year` | smallint | optional, 1900 to 2100 (upper bound against the Cairo year in Zod) |
| `agency_contacts` (new) | `agency_id` | uuid | primary key, references `agencies(id)` on delete restrict |
| | `phone`, `whatsapp` | text | optional, `^\+?[0-9 ]{8,20}$` (staff phone rule) |
| | `email` | text | optional, lowercased, max 254 |
| | `contact_person` | text | optional, max 120 |
| | `notes` | text | optional, max 1000 |
| | `created_at`, `updated_at`, `created_by` | | set by its guard, as `agencies` |
| `trips` (new) | `id` | uuid | primary key, generated |
| | `agency_id` | uuid | required, references `agencies(id)` on delete restrict, fixed |
| | `destination_id` | uuid | required, references `destinations(id)` on delete restrict |
| | `slug` | text | required, unique, agency slug rules; fixed once `first_published_at` is set |
| | `title` | text | required, max 120 |
| | `summary` | text | optional in draft, max 160 |
| | `description` | text | optional in draft, max 5000 |
| | `price_per_person_piasters` | integer | optional in draft; 100 to 100,000,000 and a multiple of 100 |
| | `duration_hours` | numeric(3,1) | 0.5 to 24, multiple of 0.5 |
| | `duration_days`, `duration_nights` | smallint | days 1 to 30; nights = days or days minus 1; not (1 day, 0 nights). Check: either hours alone, or days and nights together, or none (draft) |
| | `incl_transport`, `incl_guide`, `incl_meals`, `incl_accommodation`, `incl_equipment`, `incl_entry_tickets` | text | NULL (not stated), `included`, or `not_included` |
| | `included_other`, `not_included_other` | text[] | default `{}`, at most 10 items each |
| | `itinerary` | jsonb | default `[]`, array of at most 30 `{day?, time?, title, details?}` |
| | `extra_costs` | jsonb | default `[]`, array of at most 15 `{label, mandatory, per, amount_piasters?}` with `per` = `person` or `booking`; check that no mandatory item lacks `amount_piasters` (`jsonb_path_exists`). All extra costs are paid on site |
| | `pickup_area` | text | optional in draft, max 120 |
| | `pickup_instructions` | text | optional, max 1000 |
| | `status` | text | `draft` (default), `published`, `unpublished` |
| | `first_published_at`, `published_at` | timestamptz | set only by the guard trigger |
| | `created_at`, `updated_at`, `created_by` | | as `agencies` |
| `trip_media` (new) | `id` | uuid | primary key, generated |
| | `trip_id` | uuid | required, references `trips(id)` on delete cascade |
| | `kind` | text | `photo` or `video` |
| | `storage_path` | text | required, unique, starts with `trips/<trip_id>/`; `.jpg` for photos, `.mp4` for videos |
| | `poster_path` | text | required for videos (`.jpg`), empty for photos, same folder rule |
| | `position` | smallint | ≥ 0; set by the guard on insert to the trip's highest position plus one; order by `position, created_at` |
| | `width`, `height` | integer | required, 1 to 10000 |
| | `caption` | text | optional, max 160 (photos only) |
| | `byte_size` | integer | copied from the storage object by the guard |
| | `created_at`, `created_by` | | set by the guard |

Element shapes inside `itinerary` and `extra_costs` are validated by Zod on every write; the database checks array type, length, and the mandatory amount rule. Indexes: `trips (status, agency_id)`, `trips (agency_id)`, `trips (destination_id)`, `trips (updated_at desc, id desc)`, `trip_media (trip_id, position)`. Seeded destinations use slugs `dahab`, `siwa`, `marsa-alam`, `hurghada`, `luxor`, `aswan`.

**Storage**: bucket `media`, public, created only in the migration (`insert into storage.buckets ... on conflict do nothing`; `supabase db reset` creates it locally, so `config.toml` does not repeat it); `file_size_limit` 25 MiB; `allowed_mime_types` `image/jpeg`, `image/png`, `image/webp`, `video/mp4`. Paths (server generated, random uuid file names, never reused): `trips/<trip_id>/<uuid>.jpg` (photos), `trips/<trip_id>/<uuid>.mp4` (videos), `trips/<trip_id>/<uuid>-poster.jpg`, `agencies/<agency_id>/logo-<uuid>.jpg|png|webp`. Uploads set `cacheControl` one year and `upsert: false`. The guards read `storage.objects.metadata->>'mimetype'` and `(metadata->>'size')::bigint` and require: photo `image/jpeg` up to 5 MB (after browser shrinking), poster `image/jpeg` up to 1 MB, video `video/mp4` up to 25 MB, logo JPEG, PNG, or WebP up to 1 MB.

**State transitions**:
- Trip: `draft` → `published` (guard: required fields, at least one photo, agency active) → `unpublished` → `published` (repeatable). `draft` → deleted only while `first_published_at` is empty. Visibility to the public = `published` AND agency active.
- Destination and agency contacts: no states.

**Guard triggers** (`before` triggers, `security definer`, empty `search_path`, in `private`, raising SQLSTATE `P0001` with the code as message like 0002):
- `trips`: only admins write (RLS plus a `caller_kind()` check like `guard_agencies`); insert forces `status = 'draft'`, empty publish times, sets timestamps and `created_by`, refuses a disabled agency; update keeps `id`, `agency_id`, `created_*` fixed, always copies `first_published_at` and `published_at` from the old row except on a publish transition (then sets `published_at`, and `first_published_at` only if empty), refuses a slug change once `first_published_at` is set, enforces the transition list, and runs the publish checks (required fields, at least one photo counted under the row lock, agency active on a publish transition) on every update whose new status is `published`, so an edit cannot empty a live trip; delete refuses when `first_published_at` is set.
- `trip_media`: insert locks the parent trip row (`for update`), checks the per trip limits, sets `position` to the highest plus one, checks that `storage_path` (and `poster_path`) exist in `storage.objects` for bucket `media` with the type and size for the kind (keys above), copies `byte_size`, sets `created_*`; delete locks the trip row when it still exists and refuses removing the last photo of a published trip; when the parent row is already gone (a draft delete cascading), the delete is allowed. Locking the trip row serializes uploads with each other and with publishing. Updates are limited by grants to `position` and `caption`.
- `agency_contacts` (new `private.guard_agency_contacts`): only admins or `system` write; `agency_id` fixed; `created_*` and `updated_at` forced like `guard_agencies`, except that `updated_at` keeps its old value when no contact field changed, so a save without changes writes no audit entry.
- `agencies` (extend `guard_agencies`): `logo_path` must sit in the agency's own folder and exist in the bucket.
- `destinations`: slug fixed; delete refused (no delete grant either).
- The `security definer` guards that read `storage.objects` (owned by Storage, row level security on) must work when called by an admin session; pgTAP proves this as `authenticated`, not as `postgres`. This couples the guards to Storage's internal table; record it in `context/architecture.md`.

**Audit** (reuse `private.audit_row_change`, plus one generic rule): a change to an audited column named `status` produces the verb `<entity>.<lower(new status)>`, checked right after the `disabled_at` rules; this is how `trip.published` and `trip.unpublished` appear, and later positions inherit it (lowercasing keeps uppercase booking and payment states within the `audit_log` action format check). Triggers: `trips` audits `status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs`; `trip_media` audits `trip_id,kind,storage_path` (so moves and captions write nothing); `agencies` trigger is recreated with `name,name_ar,disabled_at,disabled_reason,about,office_area,founded_year,logo_path`; `agency_contacts` audits only `updated_at` with id column `agency_id` (records that a change happened and when, never the values, matching 0002's rule of no personal data in the audit log); `destinations` audits `name,slug`. Deleting a draft writes `trip.deleted` plus one `trip_media.deleted` per media row (cascade). The audit page resolves subject names per entity type (trip title, parent trip title for media, destination name, agency name for contacts) and formats piaster fields as EGP.

**API surface** (server actions and pages; Zod parsed; expected failures are `{ ok: false, code }`; every staff action starts with `requireAdmin()` or `requireStaff()` and is listed in `src/lib/actions/guards.test.ts`; admin writes use the admin's own session):

| Action / page | Kind | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `createDestination` | action | name, slug | id | admin | `slug_taken`, `name_taken`, `invalid_slug` |
| `renameDestination` | action | id, name | updated row | admin | `name_taken`, `not_found` |
| `updateAgencyProfile` | action | id, about, officeArea, foundedYear | updated row | admin | `invalid_year`, `not_found` |
| `setAgencyLogo` | action | id, path or null | updated row; old file removed | admin | `upload_missing` |
| `saveAgencyContacts` | action | agencyId, phone, whatsapp, email, contactPerson, notes | saved row | admin | `invalid_phone`, `invalid_email` |
| `createTrip` | action | agencyId, destinationId, title, slug | id | admin | `slug_taken`, `invalid_slug`, `agency_disabled` |
| `updateTrip` | action | id plus every editable field (AC-3) | updated row | admin | `slug_locked`, `slug_taken`, field validation codes |
| `setTripStatus` | action | id, `published` or `unpublished` | new status | admin | `trip_incomplete` (the action adds `missing[]` by running `publishReadiness` after the refusal), `agency_disabled`, `invalid_transition` |
| `deleteTrip` | action | id | none; every file under `trips/<id>/` listed and removed through the Storage API after the row delete | admin | `trip_was_published`, `not_found` |
| `prepareMediaUpload` | action | target (`trip` or `logo`), id, kind, contentType, byteSize | storage path (and poster path for video) | admin | `media_limit`, `invalid_type`, `too_large` |
| browser upload | browser, Supabase Storage | path, file | stored object | admin session (storage policy) | storage error shown as `upload_failed` |
| `addTripMedia` | action | tripId, path, kind, width, height, posterPath (video) | media row | admin | `upload_missing`, `media_limit` (file removed on failure) |
| `updateMediaCaption` | action | mediaId, caption | updated row | admin | `not_found` |
| `moveTripMedia` | action | mediaId, `up` or `down` | new order (renumbers the trip's media 0 to n minus 1 in current order, then swaps the two) | admin | `not_found` |
| `deleteTripMedia` | action | mediaId | none; files removed | admin | `last_photo` |
| `suggestTripSummary` | action | title, destinationId, duration, description | `{ text }` | admin | `ai_unavailable`, `description_too_short` |
| `/admin/trips` | page | `?page`, `agency`, `status` | 50 per page list | admin | none |
| `/admin/trips/new`, `/admin/trips/<id>` | pages | id | create form; editor, media manager, status controls with readiness checklist | admin | 404 when missing |
| `/admin/trips/<id>/preview` | page | id | public page component | admin | 404 when missing |
| `/admin/destinations` | page | none | list, add, rename | admin | none |
| `/admin/agencies/<id>` | page (extended) | id | profile, logo, contacts forms | admin | 404 |
| `/[locale]/portal` | page (extended) | locale | contacts card | active agency user | none |
| `/[locale]/trips/<slug>` | page | slug, locale | trip page, metadata, JSON-LD | public | 404 |
| `/sitemap.xml`, `/robots.txt` | route | none | sitemap, robots | public | none |

Upload flow: `prepareMediaUpload` checks limits and type and returns a fresh path → the browser uploads to that path with the admin's own session → `addTripMedia` inserts the row (the guard verifies the object) → on any insert failure the action deletes the uploaded file. Deletes remove the database row first (audited), then the files; a failed file removal is logged with the path and left as a harmless orphan. Logo replacement uploads the new file, saves the new path, then removes the old file.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| trip page | which trip | `trips` row by `slug` read with the anonymous client and explicit column lists (never `*`, which fails under column grants); RLS limits it to published trips of active agencies |
| preview page | which trip, draft values | the same loader, given the admin's session client instead of the anonymous one; empty fields render "Missing: <field>" |
| trip page | price per person | `price_per_person_piasters / 100`, `Intl.NumberFormat(locale tag, { style: "currency", currency: platform.currency, maximumFractionDigits: 0 })` with locale tag `en` or `ar-EG-u-nu-latn` (Western digits); the same tag formats every number on Arabic pages |
| trip page | agency name | `agencies.name_ar` on Arabic pages when set, else `agencies.name` (as the 0002 portal) |
| trip page | "+ mandatory fees paid on site" line | shown when any `extra_costs[]` item has `mandatory = true` |
| trip page | chips | `duration_*`, `pickup_area`, the fixed cancellation chip from `platform.freeCancellationHoursBeforeDeparture`, and each `incl_*` column equal to `included` |
| trip page | layout, colors, spacing per section | `docs/design/README.md` (layout) and `context/ui-tokens.md` (values) |
| More trips row | which trips | anonymous client: `trips` with the same `destination_id`, `id` not the current one, ordered `published_at desc`, limit 4, each with its cover from `trip_media` and agency name; RLS already limits to published trips of active agencies |
| trip page | extra cost unit and payment place | `extra_costs[].per` through messages; "paid to the agency on the day" is fixed copy in `messages/*.json` |
| trip page | duration text | `duration_hours`, or `duration_days` and `duration_nights`, through ICU plural messages in `messages/*.json` |
| trip page | cover and gallery order | `trip_media` ordered by `position, created_at`; cover = first photo in that order; gallery = cover, then every other item in order |
| trip page | image URL | `<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/media/<storage_path>` |
| Open Graph | image URL | the cover's resized 1200 pixel URL from Next.js `getImageProps` (absolute through `metadataBase`) |
| trip page | video poster, agency logo URLs | the same public URL form with `trip_media.poster_path` and `agencies.logo_path` |
| trip page | brand name in the page title | `brand.name[locale]` from `src/config/brand.ts` |
| trip page | placeholder, pickup note, and "varies" wording; photo alt fallback | `messages/*.json` (alt fallback interpolates `trips.title` and the photo's 1 based index) |
| trip page | extra cost amounts | `extra_costs[].amount_piasters`, same formatter; "varies" when an optional item has none |
| trip page | cancellation wording | `platform.freeCancellationHoursBeforeDeparture` inserted into a `messages/*.json` string |
| trip page | "Operating since" | `agencies.founded_year` |
| trip page, sitemap | absolute URLs, canonical, alternates | `metadataBase` = `https://${VERCEL_PROJECT_PRODUCTION_URL}` when set (Vercel provides it), else `http://localhost:3000`; paths from `src/i18n/routing.ts` |
| sitemap | last modified | `trips.updated_at` |
| JSON-LD | price, currency | same piasters value and `platform.currency` |
| `trip_viewed` | properties | `trips.id`, `trips.slug`, route locale |
| `updateTrip` | slug editable or not | `trips.first_published_at` is empty |
| `setTripStatus` | missing items list | `publishReadiness(trip, photoCount)` (pure function mirroring the guard) |
| `prepareMediaUpload` | storage path | server generated `crypto.randomUUID()` plus the extension for `contentType` |
| `addTripMedia` | width, height | measured in the admin's browser after shrinking (posters: the video's frame size); admin input, used only for layout |
| `addTripMedia` | byte size, type check | `storage.objects.metadata` read by the guard |
| admin trips list | "Hidden: agency disabled" | `agencies.disabled_at` is set while `trips.status = 'published'` |
| admin trips list | order and page | `updated_at desc, id desc`; offset from `?page=N`, total from an exact count (0002 paging helpers) |
| `updateAgencyProfile` | current year limit | the current year in `Africa/Cairo` on the server |
| `suggestTripSummary` | model, key | `OPENROUTER_MODEL`, `OPENROUTER_API_KEY`, read only in `src/lib/ai/` |
| `suggestTripSummary` | prompt inputs | the action's inputs, with email and phone patterns in the description replaced by placeholders (the patterns in `src/lib/observability/pii.ts`); destination name from `destinations.name`; duration formatted in English |
| `suggestTripSummary` | returned text | first choice message, trimmed, quotes stripped, cut at the last word boundary within 160 characters |
| portal card | contacts | `agency_contacts` row of `private.my_agency_id()`, read under RLS |

**Key invariants**:
- The public sees a trip only while it is published and its agency is active; everything public is read as `anon` (RLS and column grants are the only gate).
- A published trip always has the required fields and at least one photo; its slug never changes after the first publish; its agency never changes.
- At most 12 photos and 2 videos per trip (amended 2026-12-12, owner: at most 15 photos and 3 videos per trip and 25 photos and 5 videos per agency, from `private.media_limit`, migration `media_limits`); every media row points to a real file of the right type and size in that trip's folder; after upload only its position and caption can change.
- `first_published_at` and `published_at` change only through a publish transition.
- Every mandatory extra cost has an amount (rule 2); prices are integer piasters.
- A trip that was ever published is never deleted.
- Agency contacts are readable only by admins and that agency; they appear in no public page, log, event, recording, or audit value (rule 3).
- Every audited change writes exactly one entry in the same transaction (rule 7).

**Security model**:
- **Grants first**: the migration starts with `revoke all on <each new table> from anon, authenticated, service_role` (Supabase's defaults grant everything, which would make column grants meaningless), then grants exactly what is listed here. pgTAP asserts with `has_column_privilege` and `has_table_privilege` that anon cannot read `created_by` or any non public column and holds no insert, update, delete, or truncate right.
- **Anonymous** (`anon`): column `select` on `destinations (id, slug, name)`; column `select` on `agencies` (public columns listed in AC-15) with a policy `disabled_at is null`; column `select` on `trips` and `trip_media` (every column except `created_by`; the sitemap needs `trips.updated_at`) with policies "published and agency active" (trips, via a subquery on `agencies` that runs under the same anon RLS) and "parent trip visible" (media). No functions with elevated rights are needed for public reads. Public loaders always name their columns, embeds included; `select *` fails for anon by design.
- **Agency user**: unchanged from 0002, plus `select` on their own `agency_contacts` row (`agency_id = (select private.my_agency_id())`). No trip, media, or destination writes.
- **Admin**: `select` and `insert` on all new tables; `update` on `destinations`, `agency_contacts`, `trips`, and only `update (position, caption)` on `trip_media`; `delete` on `trips` and `trip_media`; storage `insert` (only into `trips/<uuid>/` or `agencies/<uuid>/`), `select`, `delete` on `storage.objects` where `bucket_id = 'media'` and `(select private.is_admin())`; no `update`, so a registered file is never replaced after its type and size were checked (amended 2026-10-09).
- **Storage reads**: the bucket is public, so a file is fetchable by anyone holding its URL, including draft media. Paths use random uuids and there is no public list policy, so draft files are unguessable, not secret. Nothing private (verification documents, position 08) ever goes in this bucket.
- **AI door** (`src/lib/ai/`, `server-only`, a new rule 4 door enforced by lint like the email door): the only place that reads `OPENROUTER_API_KEY` or calls OpenRouter. It sends public listing text only, after replacing email and phone patterns. Free OpenRouter models may let their provider log or train on prompts; that is acceptable only because the text is public listing copy. The owner approved this fourth door on 2026-10-08 (rule 4 text in `context/project-overview.md` §4 gains it).
- **PII scrubber**: `scrubPii` gains `whatsapp` and `notes` in its dropped key list (AC-19).
- **Content**: all agency and admin text is rendered escaped (React default); no `dangerouslySetInnerHTML` except the JSON-LD script, whose JSON is serialized with `<` escaped.
- **Uploads**: type and size checked in the browser, by the bucket, and by the database guard; SVG is never accepted (script risk).

**Configuration required**:
- `OPENROUTER_API_KEY`: server only secret for the summary button (slice 02b). Owner adds it to Vercel and `.env.local`; when missing, the button reports `ai_unavailable`.
- `OPENROUTER_MODEL`: the OpenRouter model id, a current free (`:free`) model chosen by the owner; changeable without a code change. Set 2026-10-08 to `dots-studio/dots-3-note-preview:free`, a reasoning model (see rationale, "Model check"); a free model that answers without a reasoning phase is preferable.
- Request shape (task 12): `max_tokens` 1500 and OpenRouter's `reasoning` parameter asking for low effort; task 12 first checks that the chosen model honors it, and the action treats empty `content` as `ai_unavailable` either way.
- OpenRouter account (owner): allow free model routing in its privacy settings, or free model requests fail; the free tier allows about 20 requests a minute and 50 a day (1000 a day after a one time 10 USD credit purchase), as reported by the discovery search on 2026-10-08.
- `next.config.ts`: `images.remotePatterns` for `<supabase host>/storage/v1/object/public/media/**` built from `NEXT_PUBLIC_SUPABASE_URL` (when unset, as in CI's build job, no remote pattern and one build warning, never a throw); `images.dangerouslyAllowLocalIP` only when that host is local; `images.minimumCacheTTL` 31 days (paths are never reused).
- `.env.example`: the two OpenRouter names with empty values.

**Rendering**: the trip page and the sitemap call `await connection()` so they render on every request and are never cached at build or first visit; an unpublish must give 404 at once (AC-10). The end to end unpublish check runs against `next start`, not the dev server.

**Critical test scenarios**:
- Happy path: admin creates a trip, fills the required fields, uploads a photo and a video, publishes, and the English and Arabic pages show it with the cover, price in EGP, and placeholders; unpublishing turns both into 404, verifies **AC-2**, **AC-3**, **AC-5**, **AC-6**, **AC-10**, **AC-11**
- Failure case: publishing with no photo is refused with the missing list; two uploads racing for the twelfth photo slot leave exactly 12; deleting the last photo of a published trip is refused; changing the slug after publishing is refused; clearing `first_published_at` or `published_at` directly has no effect; blanking the price of a published trip is refused; changing a media row's `trip_id` or `kind` is denied; deleting a draft with media succeeds and writes 1 + N audit entries, verifies **AC-3**, **AC-4**, **AC-5**, **AC-6**, **AC-7**
- Grants: anon has no privilege on `created_by` or any non public column and no write or truncate right; a guard reading `storage.objects` works when the caller is an admin session, verifies **AC-15**, **AC-5**
- Freshness: on `next start`, unpublishing a viewed trip makes the next request 404, verifies **AC-10**
- Auth/permission: anonymous callers read no draft, no contacts, no `disabled_reason`; an agency user reads only their own contacts and no trips; a non admin cannot upload to or delete from the bucket; disabling the agency hides its published trip, verifies **AC-10**, **AC-15**, **AC-19**
- Audit: publish, unpublish, a price change, a media upload, and a contacts change each write exactly one entry, and the contacts entry holds no contact values; a caption edit writes none, verifies **AC-16**
- AI: missing key, timeout, 429, an empty answer with `finish_reason` `length`, and an overlong answer each behave as AC-22; the request body contains no contact fields, and an email and a phone number typed into the description arrive as placeholders, verifies **AC-22**

## Build plan

Tracer bullet, in two lettered slices (build plan rule "split into lettered positions"). **02a** threads one trip from the migration to the public page, then thickens it; **02b** adds the agency profile, contacts, AI button, and search extras on top. Risky paths are tests first (`context/code-standards.md`). UI tasks (marked UI) build from `docs/design/README.md`: the owner's Klook screenshots in `docs/design/` set the layout and component shapes, `context/ui-tokens.md` and `ui-rules.md` set every value, and the rules that never bend win over the reference.

*Slice 02a*

1. pgTAP tests first, then migration `trips_catalog` with the whole data model (02b's columns and `agency_contacts` included, so 02b needs no migration): tables, checks, indexes, seed destinations, `revoke all` then grants and column grants, RLS policies, storage bucket and policies, guard triggers (including `guard_agency_contacts`, pinned publish times, completeness while published, media position, cascade allowance), the lowercased `status` rule in `audit_row_change`, audit triggers. Tests cover the anonymous, agency, and admin matrix (column and table privileges asserted directly, the contacts table, media update limited to position and caption), storage policies, publish checks, slug lock, pinned publish times, transitions, delete rule with cascade, media limits under two sessions, last photo, object existence, type, and size with the guard called by an admin session, every audit entry, and that 0002's audit tests still pass. Satisfies **AC-1**, **AC-2**, **AC-4**, **AC-5**, **AC-6**, **AC-7**, **AC-15**, **AC-16**, and the database half of **AC-19**
2. Regenerate `database.types.ts`; add the cookie free anonymous server client (`src/lib/supabase/public.ts`); image settings in `next.config.ts` (no throw without Supabase settings); new database codes in `src/lib/db/errors.ts` and both message files. Satisfies **AC-10**, **AC-17**
3. Pure logic with unit tests: slug normalizing (reuse the agency rule), whole EGP to piasters, duration rules and formatting, Zod schemas for every trip field (mandatory cost needs an amount, every cost has a unit; published trips keep required fields), `publishReadiness`, paragraph splitting, itinerary grouping, gallery order, number formatting per locale tag (Western digits in Arabic), metadata builder (title, description, Open Graph with the 1200 pixel image, canonical, alternates). Satisfies **AC-3**, **AC-6**, **AC-11**, **AC-13**
4. Data layer (public loaders with explicit column lists, taking a client so preview can pass the admin session) and server actions for trips and media (create, update, status, delete with folder cleanup, prepare upload, add, caption, move with renumbering, delete media with file cleanup), each added to the guards test. Satisfies **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-6**, **AC-7**
5. UI, thin thread: admin trips list and create form, a minimal editor (required fields), single photo upload with browser shrinking, publish; public page showing title, price, and cover, with 404 for anything not visible. Satisfies **AC-2**, **AC-6**, **AC-8**, **AC-10**
6. UI, thicken the editor: every field from AC-3 (list editors for itinerary, inclusions, extra costs), the media manager (photos and video with poster capture, captions, move, delete, limits), readiness checklist, unpublish, delete draft, preview page. Satisfies **AC-3**, **AC-5**, **AC-7**, **AC-9**
7. UI, thicken the public page per `docs/design/README.md`: public header, every section in AC-11 order, chips, summary box, the phone sticky bottom bar, the desktop mosaic, price card, sticky section tabs, and itinerary sidebar, the mandatory fees line, placeholders, `lang="en" dir="auto"` content blocks, the carousel and full screen viewer, video on tap, alt text, `trip_viewed`, metadata from task 3, `await connection()`. Satisfies **AC-11**, **AC-12**, **AC-13**, **AC-14**
8. Audit page: entity filter, subject names per entity type, field labels, piasters shown as EGP for trip, trip media, destination, agency contact. Satisfies **AC-16**
9. End to end at 390px, English and Arabic, on `next start` (the existing wrapper): admin creates and publishes a trip with a fixture photo, the public page renders in both languages, unpublish gives 404 on the next request, a disabled agency hides the trip, an anonymous REST probe gets no draft and no contacts, and `select=*` as anon is refused. Satisfies **AC-6**, **AC-10**, **AC-11**, **AC-15**, **AC-17**

*Slice 02b*

10. Agency profile and contacts: actions (`updateAgencyProfile`, `setAgencyLogo`, `saveAgencyContacts`) and the UI on `/admin/agencies/<id>` with logo shrinking; portal contacts card, masked. Satisfies **AC-18**, **AC-19**, **AC-20**
11. Trip page agency block with logo, "Operating since", and office area; the "More trips in <destination>" row (phone rows, desktop grid). Satisfies **AC-21**, **AC-25**
12. AI door `src/lib/ai/` with a lint rule (only the door reads the OpenRouter variables), `suggestTripSummary` with unit tests (missing configuration, timeout, 429, overlong output, payload has no contacts, email and phone patterns replaced), the button in the editor, and `whatsapp` and `notes` added to `scrubPii`. Satisfies **AC-22**
13. JSON-LD on the trip page, with a unit test for its builder (the sitemap and robots file moved to spec 0005). Satisfies **AC-23**
14. Destinations admin page: moved to spec 0005 (AC-13). Satisfies **AC-24**
15. Docs: `context/project-overview.md` §4 rule 4 gains the AI door (owner approved 2026-10-08), `context/architecture.md` (media pipeline, public client, trips domain, AI door, the guards' coupling to `storage.objects`), `context/code-standards.md` (upload and media rules, explicit column lists for public reads, AI door), `context/ui-registry.md` (new components), `.env.example`, `context/progress-tracker.md` (Q11 resolved, OpenRouter owner steps, decisions); flag for `/sync`: `AGENTS.md` services row (OpenRouter), rule 4 door list, the declined Composio skill. Supports **AC-22**, **AC-17**

## Consequences

**Positive**:
- No new media vendor, secret, or door: one bucket, one policy set, and image resizing that already ships with the framework.
- Publishing rules, limits, and visibility live in the database, so a bad request or a race cannot produce a broken public page.
- The 02a and 02b split lets position 03 start after 02a if time runs short.
- Comparison (09) and filters (06) get structured facts (inclusions, duration, destination) without another migration.

**Negative / tradeoffs**:
- Video has no adaptive streaming: a tourist who taps play downloads the whole file (up to 25 MB) from Supabase, which counts against the plan's egress allowance (to be checked at G3, see Follow-up). Longer clips must be compressed by the admin.
- Supabase Free gives 1 GB of storage until gate G3; a few dozen test videos can fill it.
- Vercel Hobby includes a limited monthly image resizing quota (figure to be checked at G3); the 31 day cache keeps usage low, and Pro at G3 raises it.
- A deleted file can still be served for a while: uploads carry a one year cache header at Supabase's CDN, and Next.js keeps resized copies for 31 days. Deleting media is not instant public removal; anything that must vanish at once needs a manual CDN purge.
- Mandatory extra costs are paid on site and never part of the online total; the page must say so clearly, and checkout (04) must repeat it.
- An MP4 recorded in HEVC (common from iPhones) plays on Apple devices but not on many Android phones; the admin's browser check catches it only when the admin uses a browser without HEVC. Admins should export H.264.
- Draft media files are reachable by anyone who has the exact URL.
- The AI button adds a vendor and two env vars outside the brief, depends on free models that come and go, and free models may log prompts; the summary stays a human written field, so the pilot never depends on it.
- Pages are indexable now while the database holds test data; test trips may show up in search results until gate G3 wipes them and their URLs return 404.
- Placeholders show disabled buttons that testers may report as bugs until positions 03, 04, 09, and 12 land.
- Last save wins: two admins editing one trip can overwrite each other (the audit shows who).
- Orphan files can remain after a failed cleanup; nothing removes them automatically.
- Position 02 grew (agency profile, contacts, AI, JSON-LD, sitemap, full screen viewer) on a schedule of 13 positions in 14 days.

**Neutral**:
- Trip content stays English (Q20); Arabic pages show it as is.
- Pages render on every request; caching can come later if traffic needs it.
- The generic audit trigger gains a lowercased `status` rule that later positions (bookings, payments) inherit.
- Rule 4 gains a fourth door (`src/lib/ai/`), approved by the owner 2026-10-08.
- Database guards now read Storage's internal `storage.objects` table; a Supabase Storage change to that table could break uploads (pgTAP would catch it).

## Follow-up

- [x] Owner: design screenshots shared in `docs/design/` (2026-10-08); mapped in `docs/design/README.md`
- [ ] Owner (before task 12): create an OpenRouter account, allow free model routing in its privacy settings, choose a free model id, add `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` to Vercel and `.env.local`
- [ ] Owner: connect the `@th3nolo/openrouter-mcp` server in your own MCP settings if you still want it (community package that runs with your API key)
- [ ] `/sync`: record OpenRouter in AGENTS.md services, the AI door in rule 4 and the lint rules, and the declined Composio "OpenRouter Automation" skill (needs Rube MCP, unknown source and license)
- [ ] Decision log: Q11 resolved (Supabase Storage plus Next.js images, MP4 up to 25 MB in the same bucket); indexing on before launch; AI summary via OpenRouter; rule 4 AI door; extra costs paid on site per person or per booking; Western digits on Arabic pages
- [ ] Gate G3: check the real Supabase storage and egress and Vercel image resizing figures on the paid plans; consider Supabase image resizing or a streaming service if video traffic grows
- [ ] Position 04: checkout repeats the mandatory fees paid on site next to the total (rule 2)
- [ ] Before G1: PostHog sends automatic pageviews on staff and admin pages too (`instrumentation-client.ts` starts it everywhere); decide whether to turn capture off on staff paths (0002 already stops session recording there)
- [ ] Position 03: departures replace the "Dates coming soon" placeholder and become the pickup time
- [ ] Position 07: agency read access to its own trips and media (policies and tests)
- [ ] Position 08: the agency page links from the trip page's agency block; agency photos and videos for the profile
- [ ] Gate G1 security review covers the new anon grants, storage policies, and the AI door
