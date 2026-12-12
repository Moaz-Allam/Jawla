# 0006. Agency pages: listing, public profile, media, and verification

**Date**: 2026-10-13
**Status**: Accepted (ratified by owner 2026-10-13)

> Decision history (context, options considered, rationale, calls made without asking, cross check): [rationale.md](rationale.md).

## Summary

Tourists get a public page for each agency and a list of all agencies, so they can see who runs a trip before they book. Admins fill in each agency's profile (about text, area, founding year, logo, photos, and videos). A second slice lets admins record an agency's verification and shows a "Verified Provider" mark once it is approved. The pages are built first and are higher priority than comparison. The verification slice can be cut without touching the pages.

## Requirements

**User stories**:
- As a tourist, I want a page for the agency behind a trip, so I can see who they are, what they look like, and what else they run.
- As a tourist, I want to browse all agencies, so I can find one I trust and see its trips.
- As a tourist, I want a clear mark when Leal has checked an agency, so I can tell it apart from one that is not checked yet.
- As an admin, I want to write each agency's profile and add its photos and videos, so the public pages look real.
- As an admin, I want to record the documents and checks behind an agency's verification, and approve or suspend it, so the badge always reflects what we actually checked.

**Acceptance criteria**:

*Slice 08a: pages*

- **AC-1**: `/agencies` and `/ar/agencies` list every active agency that has at least one visible trip (a published trip, agency active), alphabetical by the name shown on that page (`name_ar` on Arabic pages when set, compared with the page language's collator, ties by slug), 12 per page (`platform.listingPageSize`). The page number is `?page=N` and is normalized as spec 0005 AC-1 (anything that is not a whole number above 0 counts as 1; page 1 never redirects; a page past the last, or above 10,000, redirects with HTTP 307 to the last page, keeping the other parameters and leaving `page` out when it is 1). The page shows "N agencies" and numbered page links with previous and next.
- **AC-2**: Each agency card shows, in this order: the logo (an initials tile when there is none; the logo is decorative because the name sits beside it), the name, the title (`tagline`) when set, the office area when set, "N trips" (the agency's visible trips), and, when AC-18 applies, a plain "Verified Provider" text mark. The whole card is one link to `/agencies/<slug>`, so nothing inside it is interactive. No rating, ranking, "best", booked count, or compare control appears on agency cards (trip cards on agency pages carry the spec 0008 compare toggle, amended 2026-10-14). Cards sit in 1 column below 640 pixels, 2 from 640, 3 from 1024.
- **AC-3**: Search `q` is trimmed, whitespace collapsed, cut to `platform.searchMaxLength` (80) characters, and split into at most `platform.searchMaxWords` (6) words, as spec 0005 AC-4. An agency matches when every word appears, ignoring case, in at least one of: name, Arabic name, title, office area. An empty search means no search. A search with no match shows an empty state that repeats the search, offers "Clear search" (drops only `q`), and on Arabic pages says that names are in English. The filter is a plain GET form that works without JavaScript; empty fields count as absent; invalid values are dropped silently. The search text is masked in session replay and stripped from addresses as in spec 0005 AC-16.
- **AC-4**: `/agencies/<slug>` and `/ar/agencies/<slug>` show an active agency. An unknown slug and a disabled agency render the same localized 404 as an unknown trip. In order, the page shows: the header (logo or initials tile, name, title, and the Verified mark when AC-18 applies); facts (office area, and "Operating since <year>" when a founding year is set); About (the agency's text, in paragraphs, escaped); the media gallery (AC-9); and the trips (AC-5). A section with nothing to show is left out. It never shows phone, WhatsApp, email, contact person, notes, staff names, a website, or a direct booking link (rule 3, brief §7). Reviews and completed bookings are not shown (brief: later).
- **AC-5**: Below the profile, the agency's visible trips use the same listing view as `/destinations/<slug>` (spec 0005 AC-1 to AC-7: cards with next date and seats, search, price and duration filters, sort, numbered pages, URL state) with the agency fixed and no destination chips. The heading is "Trips with <name>" with the count. An agency with no visible trip still shows the whole profile, and the trips section says "No trips here yet." without search or filters.
- **AC-6**: Links: each item in the home partner agencies row links to its profile, and the row ends with "See all agencies" to `/agencies`; the trip page agency block shows the logo (initials tile when none), name, office area, and "Operating since <year>" (spec 0003 AC-21, taken whole into this slice) and links to the profile; the public footer has "All agencies"; the public header has an "Agencies" link from 640 pixels up (below that there is no room next to the logo, search icon, language switch, and the 06b currency picker, so phones reach the listing from the footer, the home row, and the trip page agency block). `PublicHeader` gets a `nav` option that is off on checkout, payment return, and booking pages, which keep their minimal header (logo and language). Header search follows existing rules: `/agencies` like the trips listing, the profile like a destination page. The admin agency page has "View public page".
- **AC-7**: An admin can edit an agency's public profile on `/admin/agencies/<id>`: About (plain text, max 2000), office area (max 120), founding year (1900 to the current year in Cairo), and logo (JPEG, PNG, or WebP, max 2 MB as picked, shrunk in the browser to 512 pixels; the stored file must be at most 1 MiB, the limit the existing guard enforces, so a larger result is encoded as WebP and else refused with `too_large`; kept as PNG or WebP when it has transparency and as JPEG otherwise; replaced or removed, with the old file deleted after the new path is saved). The server generates the logo path (`prepareAgencyLogoUpload`). About, the title, the office area, the agency's names, and photo captions refuse text that looks like an email address, a web address, or a phone number (a run of 9 or more digits with spaces, dots, dashes, or brackets between them), in the Zod schema and in the database (the agency and media guards, `contact_in_text`; a web address is a scheme, `www.`, or a common web suffix such as `.com` or `.eg`; amended 2026-11-19). *(Hardened 2026-11-19, owner, migration `contact_rule_hardening`:)* bidi overrides, and a direction mark beside a dot or an at sign, are refused; invisible characters and combining marks (keycaps, harakat, variation selectors, tags) are removed, NFKC applied, and full stop lookalikes read as `.` before matching; a phone is checked with spaces removed and may have up to 3 other separators between digits (slashes, underscores, any dash, pipes, plus, quotes, bullets, tatweel; never commas or colons); social handles, more suffixes (`.ee`, `.be`, `.gl`, `.tv`...), a space before the dot, and spelled out `[at]`, `(dot)`, `[.]`, `dot com` count as contacts. Each change writes `agency.updated` in the same transaction (rule 7). This moves spec 0003 AC-18 here.
- **AC-8**: An admin can manage an agency's media on `/admin/agencies/<id>`, also while the agency is disabled: up to `platform.agencyMediaPhotosMax` (12) photos and `platform.agencyMediaVideosMax` (2) videos (amended 2026-12-12, owner: at most 15 photos and 3 videos per trip and 25 photos and 5 videos per agency, from `private.media_limit`, migration `media_limits`), with the same file rules as trip media (spec 0003 AC-5: photos shrunk in the browser to 2400 pixels as JPEG and refused above 5 MB; MP4 up to 25 MB and 60 seconds with a poster), an optional caption on photos (max 160, AC-7 text rule), reordering, and delete (the files are removed). Files are stored in the public `media` bucket as `agencies/<agency id>/<uuid>.jpg`, `<uuid>.mp4`, and `<uuid>-poster.jpg`. Only admins write. `agency_media.created` and `agency_media.deleted` are audited (moves and caption edits are not, as for trips). A photo or video past the limit is refused by the database, also when two admins add at once.
- **AC-9**: The profile gallery shows the agency's media in order with the trip page's viewer (phone swipe, desktop mosaic, full screen dialog), the alt text is the caption else the agency name, and a video plays only when tapped. The gallery is left out when there is no media. Media rows of a disabled agency are not readable by visitors (the files keep their public addresses, as trip media).
- **AC-10**: Public reads are anonymous and use row level security: the listing and the profile's trips come from the one visible trips read of spec 0005 (its agency columns gain `slug` and `office_area`), the profile adds one read of the agency's public columns (active agencies only) and one of its media rows, so the number of reads does not grow with the number of agencies or trips. Anonymous callers have no insert, update, delete, or truncate right on `agency_media`; `select *` on `agencies` still fails for them; `agency_contacts` and every private column stay unreadable.
- **AC-11**: `/agencies`, the profile, and the sitemap render on every request, so disabling an agency, unpublishing its last trip, or editing its profile shows at once.
- **AC-12**: Metadata: the listing's title is "Agencies in Egypt | Leal" and the profile's is "<name> | Leal" (brand from `brand.ts`, Arabic from `messages`); descriptions: listing "Local tourism agencies on Leal, with live seats and prices in EGP."; profile: the first 150 characters of About cut at a word boundary with no ellipsis, else "Trips by <name> on Leal, with live seats and prices in EGP."; each has a canonical URL to its own address, `en`, `ar`, and `x-default` alternates, and Open Graph title and description (image: the first agency photo, else the logo with no width or height, else none). `noindex, follow` applies to the listing with a valid `q`, to a profile with a valid non default `q`, price, duration, or sort, and to a profile with no visible trip; page 2 and later of an unfiltered list or profile stay indexable with their own canonical. `/sitemap.xml` also lists `/agencies` (last modified: the newest visible trip's update time, as `/trips`) and every agency with at least one visible trip, in both languages with alternates, with the newest of its visible trips' update times as last modified (profile edits do not move it, because `agencies.updated_at` is not public).
- **AC-13**: `agency_viewed` (the event name already declared in `analytics.ts`) fires once per profile page load with the locale and the agency slug (a filter submit is a new page load and fires it again), carries no personal data or search text, and is not sent from staff pages. The agency pages send no `search_submitted` or `filters_applied`.
- **AC-14**: Every new public page works at 360, 390, and 430 pixels and on desktop, in English and Arabic right to left, with logical Tailwind classes only, Western digits on Arabic pages, tap targets of at least 44 pixels, text never below 14 pixels, and no horizontal page scroll (as spec 0005 AC-18).

*Slice 08b: verification and the badge*

- **AC-15**: An admin can keep a verification record per agency on `/admin/agencies/<id>`: a status (Pending, Under review, Approved, More information required, Rejected, Suspended), internal notes (max 2000), and one item per requirement in `platform.verificationRequirements` (tourism license, commercial registration, company identity, office and contact information, authorized representative; brief §8): a value (max 300), an optional document, and a "checked" mark that records who set it and when. Replacing or removing a document or changing a value clears that item's mark. Every agency has a record (the migration creates a Pending one for each existing agency and a trigger creates one for each new agency). The page shows "N of M checked" beside the status. ~~Saving Approved with an unchecked item asks for a confirmation (it is not blocked). The requirement list is configuration, so it changes without a migration.~~ *(Amended 2026-11-20, owner, migration `verification_approval_requires_checks`:)* moving into Approved is refused until every requirement is checked (`unchecked_items`), and while the status is Approved no item's mark can be cleared, by unticking, a new value, or a replaced or removed document (`verification_approved`; change the status first). The requirement list lives in `platform.verificationRequirements` and in `private.verification_requirements()`, which must stay equal, so changing it is a migration.
- **AC-16**: An admin can set any status at any time (*amended 2026-11-20:* except Approved, which needs every requirement checked, AC-15). Each status change writes an audit entry named by the existing status rule (`agency_verification.approved`, `.under_review`, `.suspended`, and so on, with old and new status, `.created` for the first row) in the same transaction. A save that changes only the notes writes `agency_verification.updated` with no values. Item changes (value, document, checked) write `agency_verification_item.updated` with the checked state and no value or document content; the audit page resolves an item to "agency, requirement". Items are never deleted. Notes and values never appear in the audit log, logs, analytics, or error reports.
- **AC-17**: Documents are PDF, JPEG, PNG, or WebP files up to 10 MB, stored in a new private bucket `verification` as `<agency id>/<uuid>.<ext>`; the item guard checks that the object exists with an allowed type and size. Only admins can upload, open, or delete them, and opening one goes through a server action that returns a signed link valid for `platform.verificationSignedUrlSeconds` (60), opened by navigating the current tab. A document is never in the public `media` bucket, never in a page or email, and a replaced or removed document's file is deleted after the new path is saved.
- **AC-18**: The "Verified Provider" mark shows only while the status is Approved, read from `agencies.verified_at`, which only the status trigger sets and clears, inside the same transaction as the status change. It appears on the agency page header, agency cards (AC-2), the trip page agency block, trip cards (home, listing, destination, agency pages; in the agency meta line, not on the image corner), and the home partner agencies row. On the agency page header and the trip page agency block an "i" control beside it opens a short explanation on hover, keyboard focus, and tap (never hover only); the other three surfaces are links as a whole and show the plain mark. The wording is owner approved (2026-11-20: "Verified Provider" / "مزوّد موثّق", and "{brand} reviewed this agency's business documents and approved it as a provider. It is not a rating of its trips." with its Arabic). No other verification fact is displayed: not the status name, values, notes, or documents (the approval time in `verified_at` is readable but never shown).
- **AC-19**: Setting the status to Suspended also disables the agency in the same transaction (a trigger sets `disabled_at` with the reason "Verification suspended" unless it is already disabled), so its trips, page, and listing entry disappear at once and new holds are refused as for any disabled agency; existing holds and confirmed bookings follow spec 0004 AC-34 (a hold can still be paid, confirmed bookings stay). Before saving Suspended the page shows "N upcoming confirmed bookings, which are not cancelled". The action then syncs the agency login's ban as "Disable access" does, and runs that sync again on every save with status Suspended so a retry after `ban_sync_failed` converges. While the status is Suspended the database refuses enabling the agency (`verification_suspended`); moving off Suspended does not re enable it, and the page says access is still disabled and links to Enable. Moving off Approved removes the mark at once.
- **AC-20**: Verification tables and the `verification` bucket are readable and writable only by admins (row level security and storage policies). Anonymous callers and agency logins read nothing from them, and the only column of this slice an anonymous caller can read is `agencies.verified_at`.
- **AC-21**: The admin agencies list shows each agency's verification status as a text pill (colour never alone).

## Decision

**Chosen option**: Option 1: Agency pages in 08a, derived from the visible trips read, with verification as a separable 08b

Build the listing and profile from the same anonymous visible trips read the discovery pages use, add an `agency_media` table that mirrors trip media, move the profile editor in from 02b, and keep verification as private admin records whose only public output is one column, `agencies.verified_at`.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`)

## Rationale

Reasoning, options, the calls made without asking, and the cross check: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (two migrations: `agency_media` in 08a, `agency_verification` in 08b):

| Table | Column | Type | Rules |
|---|---|---|---|
| `agency_media` (new, 08a) | `id` | uuid | primary key, default `gen_random_uuid()` |
| | `agency_id` | uuid | required, references `agencies(id)` on delete restrict, fixed |
| | `kind` | text | `photo` or `video` |
| | `storage_path` | text | required, unique; photo `agencies/<agency_id>/<uuid>.jpg`, video `agencies/<agency_id>/<uuid>.mp4` (check constraint, as `trip_media`); a logo file name starts with `logo-`, so the two never clash |
| | `poster_path` | text | unique; required for videos as `<uuid>-poster.jpg` in the same folder, null for photos |
| | `position` | smallint | 0 to 1000, default 0 |
| | `width`, `height` | integer | 1 to 10000 |
| | `caption` | text | photos only, 1 to 160 characters after trimming, no contact details (`contact_in_text`, the media guard) |
| | `byte_size` | integer | default 0 |
| | `created_at`, `created_by` | timestamptz, uuid | set by the guard |
| `agencies` (existing, 08a) | `slug`, `name`, `name_ar`, `logo_path`, `about`, `office_area`, `founded_year`, `tagline` | | already readable by anonymous callers (spec 0003 AC-15, spec 0005); the migration makes the agency guard refuse contact details in `about` and `tagline` when they change (`contact_in_text`; amended 2026-11-19: a guard, not a check constraint) |
| `agency_verifications` (new, 08b) | `agency_id` | uuid | primary key, references `agencies(id)` on delete restrict; one row per agency (seeded for existing agencies, created by an `agencies` after insert trigger) |
| | `status` | text | `pending`, `under_review`, `approved`, `more_info_required`, `rejected`, `suspended`; default `pending` |
| | `notes` | text | optional, max 2000 |
| | `created_at`, `created_by`, `updated_at`, `updated_by` | | set by the guard; `updated_at` keeps its old value when nothing changed |
| `agency_verification_items` (new, 08b) | `id` | uuid | primary key |
| | `agency_id` | uuid | required, references `agencies(id)` on delete restrict |
| | `requirement` | text | required, lowercase snake case (database checks the format; the app checks it against `platform.verificationRequirements`); unique with `agency_id`; fixed |
| | `value` | text | optional, max 300 |
| | `document_path` | text | optional, unique; must start `<agency_id>/` and exist in bucket `verification` with an allowed type and size (guard) |
| | `checked_at`, `checked_by` | timestamptz, uuid | set together by the guard when the mark is set, cleared together, and cleared when `value` or `document_path` changes |
| | `created_at`, `updated_at` | timestamptz | set by the guard |
| `agencies` (extend, 08b) | `verified_at` | timestamptz | optional; the guard refuses any change unless it runs inside the status trigger (`pg_trigger_depth() >= 2`) and forces null on insert; anonymous callers may read it |

Indexes: `agency_media (agency_id, position)`, `agency_verification_items (agency_id)`. The listing and profile need no new index; the catalogue is dozens of agencies.

**Storage**: public bucket `media` keeps its insert rule (`agencies/<uuid>/<file>`), so agency media needs no policy change. New private bucket `verification` (`public = false`, 10 MiB, `application/pdf`, `image/jpeg`, `image/png`, `image/webp`): insert only for admins and only for names matching `^<uuid>/<uuid>\.(pdf|jpg|png|webp)$`, admin only `select` and `delete`, no update policy (a file is never replaced in place).

**State transitions**: verification status moves freely between the six values (an admin choice, audited). The status trigger runs after an insert or an update of `status` and acts only when the status actually changed: into Approved sets `agencies.verified_at`, out of Approved clears it, and into Suspended disables the agency (AC-19). Re saving the same status changes nothing. Media has no states.

**Reads** (all through `createPublicClient()`, explicit columns, no session):
- **Visible trips loader** (spec 0005): its agency selection gains `slug` and `office_area` (08a) and `verified_at` (08b); `PartnerAgency` gains `slug` and `verifiedAt`, and `ListingTrip.agency` gains `slug`, `officeArea`, and `verifiedAt`. Listing, counts, search, and profile trips are pure functions over this array.
- **Trip page query** (`TRIP_PAGE_COLUMNS`): gains `verified_at` in 08b.
- **Agency by slug**: one read of `agencies` (`id, slug, name, name_ar, logo_path, about, office_area, founded_year, tagline`, and `verified_at` in 08b); row level security returns nothing for a disabled agency.
- **Agency media**: one read of `agency_media` by `agency_id`, ordered by `position, created_at`.
- **Next dates**: the existing `api.trips_next_departures` for the page's trip ids (spec 0005).
- **Admin**: the admin's own session reads `agency_verifications`, `agency_verification_items`, and the count of upcoming confirmed bookings; no secret key is used by any new path.

**URL surface**:

| URL | Params | Notes |
|---|---|---|
| `/agencies`, `/ar/agencies` | `q`, `page` | listing |
| `/agencies/<slug>`, `/ar/agencies/<slug>` | every listing parameter (`q`, `min`, `max`, `dur`, `sort`, `page`, and `cur` once 06b lands) | profile, trips as the listing view with the agency fixed |
| `/admin/agencies/<id>` | none | extended: profile, media, verification (08b) |

**API surface** (server actions; Zod parsed; expected failures are `{ ok: false, code }`; every staff action starts with `requireAdmin()` and is listed in `src/lib/actions/guards.test.ts`; admin writes use the admin's own session):

| Action | Kind | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `updateAgencyProfile` | action | agencyId, about, officeArea, foundedYear | updated row | admin | `invalid_input`, `contact_in_text`, `not_found` |
| `prepareAgencyLogoUpload` | action | agencyId, contentType, byteSize | storage path `agencies/<id>/logo-<uuid>.<ext>` | admin | `invalid_type`, `too_large` |
| `setAgencyLogo` | action | agencyId, path or null | updated row; old file removed | admin | `upload_missing`, `too_large`, `not_found` |
| `prepareAgencyMediaUpload` | action | agencyId, kind, contentType, byteSize | storage path (and poster path) | admin | `invalid_type`, `too_large`, `media_limit` |
| `addAgencyMedia` | action | agencyId, path, kind, width, height, byteSize, posterPath | id | admin | `upload_missing`, `media_limit` |
| `updateAgencyMediaCaption` | action | id, caption | updated row | admin | `contact_in_text`, `not_found` |
| `moveAgencyMedia` | action | mediaId, direction (`up` or `down`, as `moveTripMedia`; amended 2026-11-19) | new order | admin | `invalid_input`, `not_found` |
| `deleteAgencyMedia` | action | id | removed; files deleted | admin | `not_found` |
| `saveAgencyVerification` (08b) | action | agencyId, status, notes (~~confirmUnchecked~~, removed 2026-11-20) | updated row | admin | `invalid_input`, `unchecked_items`, `ban_sync_failed`, `not_found` |
| `saveVerificationItem` (08b) | action | agencyId, requirement, value, checked | item row | admin | `unknown_requirement`, `invalid_input` |
| `prepareVerificationDocument`, `setVerificationDocument`, `removeVerificationDocument` (08b) | action | agencyId, requirement, file details or path | path; old file removed | admin | `invalid_type`, `too_large`, `upload_missing` |
| `openVerificationDocument` (08b) | action | agencyId, requirement | signed link, expires in 60 seconds | admin | `not_found` |

An unreferenced upload (the registering call failed) is removed only when no `agency_media` row and no `agencies.logo_path` points at it (the trip media helper `unreferencedFiles` is generalized to check both).

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| listing | which agencies | distinct agencies of the visible trips array (published trips of active agencies, by row level security) |
| listing | trips per agency | count of that array's trips with the agency id |
| listing | order | the displayed name through `Intl.Collator` for the page language, ties by `slug` |
| listing | limit, offset, last page | `platform.listingPageSize` (12), `(page − 1) × 12`, `max(1, ceil(matches / 12))` |
| listing | search words | `q`: trim, collapse whitespace, cut to `platform.searchMaxLength`, at most `platform.searchMaxWords` words |
| card, profile | displayed name | `agencies.name_ar` on Arabic pages when set, else `name` |
| card, profile | logo | `logo_path` through `mediaUrl`; none means an initials tile (spec 0005 helper) |
| card, profile | title, area | `tagline`, `office_area` |
| profile | which agency | `agencies` row by `slug`, anonymous read (a disabled agency returns no row) |
| profile | "Operating since" | `founded_year` |
| profile | About paragraphs | `about` through the trip page's paragraph splitting (spec 0003) |
| profile | media | `agency_media` rows of the agency, `position` then `created_at` |
| profile | trips | the visible trips array filtered by agency id, then spec 0005's search, filters, sort, paging |
| profile | next dates, seats | `api.trips_next_departures` with `platform.bookingCutoffHours` (spec 0005) |
| metadata | OG image | first agency photo's path, else `logo_path` |
| metadata | description | first 150 characters of `about` (whole words), else the fixed message |
| sitemap | last modified | newest `updated_at` among the agency's visible trips; `/agencies`: the newest of all |
| analytics | locale, slug | route locale, route slug |
| admin | founding year bounds | 1900 and the current year in Cairo (`Africa/Cairo`, as trips) |
| admin | media limits | `platform.agencyMediaPhotosMax`, `platform.agencyMediaVideosMax` |
| admin (08b) | requirement list | `platform.verificationRequirements`; labels from `messages` |
| admin (08b) | "N of M checked" | items with `checked_at` set, over the length of `platform.verificationRequirements` |
| admin (08b) | upcoming confirmed bookings | bookings with a confirmed state whose departure is after now, on trips of this agency (admin session read) |
| admin (08b) | document link | server action using the admin's session; lifetime `platform.verificationSignedUrlSeconds` |
| badge (08b) | verified or not | `agencies.verified_at is not null` |
| suspend (08b) | disable reason | fixed text "Verification suspended" |

**Key invariants**:
- A listing or profile shows an agency only while it is active; trips shown on it are visible by row level security, never by app code.
- About, the title, the office area, the names, and captions cannot be written with an email address, a web address, or a phone number (Zod and the database: `private.contact_in_text` in the agency and media guards, checked when a value changes; amended 2026-11-19), and the contacts card and verification record are never read by a public page.
- `agencies.verified_at` is set if and only if the verification status is Approved, and only the status trigger writes it.
- A suspended agency is also disabled, and the database refuses enabling it while its status is Suspended; leaving Suspended never re enables by itself.
- Media of one agency never counts against another; at most 12 photos and 2 videos per agency (amended 2026-12-12, owner: at most 15 photos and 3 videos per trip and 25 photos and 5 videos per agency, from `private.media_limit`, migration `media_limits`), enforced under a row lock on the agency (`select … for update`, as `guard_trip_media`).
- A "checked" mark always refers to the value and document currently on the item.
- Verification values, notes, and documents appear in no audit value, log, event, error report, page, or email.
- 08b's `create or replace guard_agencies` carries forward every rule of spec 0003 (the logo path rule included), covered by a test.

**Security model**:
- **Public**: anonymous reads under row level security and column grants; `agency_media` readable only for active agencies; `agencies.verified_at` is the single public verification fact. No new definer function and no secret key on any visitor path.
- **Admin**: writes through the admin's own session and the guards; storage insert into `agencies/<uuid>/` already exists; verification uses a separate private bucket reachable only by admins.
- **Agency logins**: no access to media writes, verification, or documents (they keep their own contacts card from spec 0003).
- **Content**: About, titles, names, and notes are rendered escaped (rule 11).
- **Sensitive data**: verification documents can hold company registration and an authorized representative's personal details. They are admin only, private storage, short lived links, and never in analytics or replay (staff pages record nothing).
- **Abuse**: the public pages read the database per request with the same input caps as spec 0005 (80 characters, 6 words, page clamps); the G1 agenda item "cache or rate limit the public pages" now covers `/agencies`.

**Configuration required**:
- `src/config/platform.ts` gains `agencyMediaPhotosMax` (12), `agencyMediaVideosMax` (2), and in 08b `verificationRequirements` (`tourism_license`, `commercial_registration`, `company_identity`, `office_contact`, `authorized_representative`), `verificationDocumentMaxBytes` (10 MB), `verificationSignedUrlSeconds` (60).
- No new environment variable and no new secret.
- Deploy order: each migration is applied to the cloud project before the code that selects its columns ships (a missing grant on `verified_at` would make every public page fail), and a pgTAP check asserts the anonymous grant.
- Owner content steps after the build: write each agency's profile and add photos; later, collect each agency's documents and approve.

**Critical test scenarios** (database tests run as `role anon`, as an agency login, and as admin, never as `postgres`):
- Happy path: an admin fills an agency's profile and adds a photo; the agency appears on `/agencies`, is found by name search, its profile shows logo, About, facts, gallery, and its trips in both languages, verifies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-7**, **AC-8**, **AC-9**
- Failure case: an agency with no visible trip is absent from the list but its profile loads with content and "No trips here yet" and is `noindex`; a disabled agency is a 404 and vanishes from the list, the sitemap, and its media rows; a photo past the limit is refused, also by two sessions at once; a page past the end redirects, verifies **AC-1**, **AC-4**, **AC-5**, **AC-8**, **AC-10**, **AC-11**, **AC-12**
- Auth and permission: anonymous and agency logins cannot write media or read verification tables, documents, notes, or contacts; `select *` on agencies is refused; a non admin cannot upload into the `verification` bucket; no caller can write `verified_at` directly, verifies **AC-10**, **AC-18**, **AC-20**
- Content: markup in About and the title renders as text; an email, a web address, or a phone number in About, the title, or a caption is refused; contacts never appear on any new page, verifies **AC-4**, **AC-7**
- Audit: profile, logo, media create and delete, status change, a notes only save, and an item change each write one entry with the named verb and no values for notes or items, verifies **AC-7**, **AC-8**, **AC-16**
- Verification: Approved sets `verified_at` and the mark shows on all five surfaces; leaving Approved clears it at once; a value or document change clears the item's mark; Suspended disables the agency, hides its trips and page, cannot be undone by Enable, and keeps it disabled after the status moves on; a document opens only by signed link and the link expires; a replaced `guard_agencies` still enforces the logo rule, verifies **AC-15**, **AC-17**, **AC-18**, **AC-19**
- SEO and analytics: filtered, searched, and empty profiles are `noindex`; the sitemap lists only agencies with visible trips; `agency_viewed` fires with counts only, verifies **AC-12**, **AC-13**
- Layout: at 360, 390, and 430 pixels in English and Arabic no horizontal scroll, 44 pixel targets, the header link only from 640 pixels, verifies **AC-14**, **AC-6**

## Build plan

Tracer bullet, in two lettered slices (build plan rule "split into lettered positions"). **08a** threads the listing and profile from the migration to the page, then adds the editor, media, and links; **08b** adds verification and the badge on top and can be cut alone. Risky paths are tests first (`context/code-standards.md`). UI tasks build from `docs/design/README.md`, `context/ui-tokens.md`, and `ui-rules.md`; check `context/ui-registry.md` before creating a component. Build on a branch cut from `main` after 06a is merged (this spec reuses its loader, listing view, cards, header, footer, and sitemap).

*Slice 08a: pages*

1. pgTAP tests first, then migration `agency_media`: table, checks, index, guard (path pattern, kind and poster rules, caption for photos only, limits 12 and 2 under a row lock on the agency), `contact_in_text` checks on `agencies.about`, `agencies.tagline`, and captions, row level security and grants (anonymous select for active agencies, admin insert, update of `position` and `caption`, delete), audit triggers (`agency_media.created`, `agency_media.deleted`), a two session race test (as `023_trip_media_race`), anonymous probe. Satisfies **AC-7**, **AC-8**, **AC-10**
2. Regenerate `database.types.ts`; add the `platform` settings; new error codes in `src/lib/db/errors.ts` (`media_limit`, `contact_in_text` and the others in the action table); message namespaces for the listing, profile, admin profile and media, header link, and footer in both `messages/*.json` (Arabic copy flagged for the native review); a test that parses every message. Supports **AC-14**
3. Pure logic with unit tests in `src/lib/agencies/`: derive agencies from the visible trips array (distinct, counts, collator order, slug ties), search matching, card and profile view models, About paragraphs, the contact text rule, metadata and `noindex` decisions, sitemap entries, OG image choice, description cut. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-7**, **AC-12**
4. Loaders and actions: extend the visible trips agency selection and its view models, `loadAgencyBySlug`, `loadAgencyMedia`; `updateAgencyProfile`, `prepareAgencyLogoUpload`, `setAgencyLogo`, and the five media actions (sharing the trip media helpers, with `unreferencedFiles` generalized); each action added to the guards test. Satisfies **AC-7**, **AC-8**, **AC-10**
5. UI, thin thread: `/agencies` (cards, search, paging) and `/agencies/<slug>` (header, facts, About, trips through the listing view with destination chips off), the 404, `await connection()`. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-11**
6. Gallery: make `TripGallery` accept any media list (a thin trip wrapper stays) and show it on the profile. Satisfies **AC-9**
7. Admin UI on `/admin/agencies/<id>`: profile editor with logo shrinking, media manager (the trip media manager generalized to an owner kind), audit page labels and entity filter for agency media. Satisfies **AC-7**, **AC-8**
8. Links: home partner row items and "See all agencies", trip page agency block (logo, facts, link; spec 0003 AC-21), footer, header link from 640 pixels with the `nav` option off on the minimal header pages, admin "View public page". Satisfies **AC-6**, **AC-14**
9. SEO and analytics: metadata, `noindex` rules, sitemap entries, `agency_viewed` through `src/lib/observability/analytics.ts`. Satisfies **AC-12**, **AC-13**
10. End to end at 390 pixels, English and Arabic, on `next start`: admin fills a profile and adds a photo, the listing finds the agency by search, the profile shows content and trips, an empty agency, a disabled agency gone from list and sitemap, the footer and home links, an anonymous probe. Satisfies **AC-1** to **AC-14**
11. Docs: `context/architecture.md` (agency reads, media), `context/code-standards.md`, `context/ui-registry.md`, `docs/design/README.md` (agency card and page), `progress-tracker.md`; flag for `/sync`. Supports **AC-10**

*Slice 08b: verification and the badge*

12. pgTAP tests first (as anon, agency login, admin; a separate file such as `070`), then migration `agency_verification`: the two tables, checks, guards, `agencies.verified_at` with its guard (depth rule, null on insert) and anonymous grant (asserted), seeded Pending rows and the new agency trigger, the status trigger (sets and clears `verified_at`, disables the agency on Suspended), `guard_agencies` refusing enable while Suspended with the logo rule carried forward, private bucket and storage policies, audit triggers without values. Satisfies **AC-15**, **AC-16**, **AC-17**, **AC-18**, **AC-19**, **AC-20**
13. Actions and config: the verification actions, signed link, ban sync after and on every Suspended save, confirmation for unchecked items, `platform.verificationRequirements` and messages for labels and statuses, each action in the guards test. Satisfies **AC-15**, **AC-16**, **AC-17**, **AC-19**
14. Admin UI: the Verification section on the agency page (status, notes, "N of M checked", items, documents, upcoming bookings note, "Enable" hint after a suspension) and the status pill in the agencies list; audit page labels for the new entities. Satisfies **AC-15**, **AC-16**, **AC-17**, **AC-19**, **AC-21**
15. Badge: a plain `VerifiedBadge` mark plus the explanation control on the agency page header and trip page agency block; `verified_at` added to the loaders and trip page query. Satisfies **AC-18**
16. End to end and docs: approve shows the mark on all five surfaces, leaving Approved removes it, Suspended hides and stays hidden, Enable is refused while Suspended, a document opens by signed link, anonymous probe sees only `verified_at`; docs and `/sync` flags. Satisfies **AC-15** to **AC-21**

## Consequences

**Positive**:
- Every trip's agency becomes a real, linkable page, which is what brief §7 asks for from day one, and the home partner row stops being a dead end.
- The listing and profile add no new reads of other tables and no definer function: row level security stays the only gate, and the pages are plain TypeScript over data the discovery pages already load.
- The badge can be cut without touching the pages, and its public footprint is one column.

**Negative / tradeoffs**:
- 08a is a large slice (two admin tools, two public pages, link changes, and the 02b profile editor) with launch on October 21. Cut order inside 08: all of 08b, then agency videos (keep photos), then the listing search, then the header link.
- Suspended has a side effect beyond the badge: the agency's login is blocked too (it reuses the disable switch). An admin who only wanted to remove the badge must pick another status. Existing holds can still be paid and confirmed bookings stay (spec 0004 AC-34).
- The header "Agencies" link shows only from 640 pixels; phones reach the listing from the footer, home, and trip page.
- The agency listing is not in the brief (brief §40: ask before building). The owner approved it on 2026-10-13; it sits beside brief §7.
- Verification records are admin only, so an agency in "More information required" has no channel inside the product until the agency portal (07) shows it.
- ~~"Admin sets any status" allows Approved with nothing checked; the page shows "N of M checked" and asks for a confirmation, but does not block (owner decision).~~ *Amended 2026-11-20 (owner):* Approved needs every requirement checked, and checked items are locked while Approved; a requirement added later is a migration that also demotes Approved records.
- Search matches English names and titles; Arabic only finds `name_ar`. Content stays English (Q20).
- A "Verified Provider" mark is a claim the platform makes. The owner must approve the wording, and legal pages (Q22) are still open.
- The contact text rule can refuse harmless text that looks like a phone number (9 digits in a row); an admin rewords it.

**Neutral**:
- Spec 0003 loses AC-18 (the profile editor) and its task 10's profile half, and AC-21 (trip page agency block) moves into 08a; contacts (AC-19, AC-20), the AI summary, and JSON-LD stay in 02b.
- Spec 0005's follow up "Position 08 links the partner agencies row and the trip page agency block" is fulfilled by AC-6.
- `src/lib/agencies/` is a new module; no new door under rule 4.
- `agencies.verified_at` also reveals the approval time to anonymous callers; it is never displayed.

## Follow-up

- [x] Owner: approve the wording of "Verified Provider" and its explanation text, and the Arabic copy (approved 2026-11-20; a native Arabic review still applies, build plan track "Arabic UI copy review") (build plan track "Arabic UI copy review"); this is a launch gate for 08b. The requirement list may change after legal research (brief §8, tracker row "Agency verification requirements").
- [ ] Owner: after 08a, write each agency's profile, add logos and photos, and fill agency titles; after 08b, collect documents and approve agencies.
- [ ] `/sync`: build plan row 08 split into 08a and 08b (and the cut order 09, then 08b), spec 0003 amendment (AC-18 and AC-21 moved here, task 10 split), decision log rows (agency listing added beyond the brief; Suspended disables; verification as config items with a private bucket; mark on five surfaces), project overview and AGENTS.md status, ui registry rows.
- [ ] Spec 0003: amend in place when 08a is accepted (AC-18 and AC-21).
- [ ] Spec 0005 follow up "Position 08 links the partner agencies row": tick when 08a lands.
- [ ] Position 07 (agency portal): decide whether agencies see their own verification status and edit their profile and media (admin only here).
- [ ] 02b: agency JSON-LD (`TravelAgency` or `Organization`) is not included; add with trip JSON-LD if time allows.
- [ ] G1 agenda: caching or rate limiting the public pages now also covers `/agencies`.
- [ ] Open: legal pages and a footer text (Q22), which should say what "Verified Provider" does and does not promise.
- [ ] Build note for task 12: the Suspended trigger updates `agencies` from inside another table's trigger; the cross check confirmed the caller kind and audit actor resolve to the admin there, and a pgTAP case must keep it so.
