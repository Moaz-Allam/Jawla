# 0006. Agency pages: listing, public profile, media, and verification: rationale

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: three things changed between the build plan row and this design. (1) Row 08 said "Agency profile page + admin verification records; Verified Provider badge". The owner added an **agencies listing** (`/agencies`) on 2026-10-13, which is not in the brief (brief §40: ask before building); it was approved in chat. (2) The profile editor (spec 0003 AC-18, part of 02b) is **not built**, so the public page would have no content to show; it moves into 08a. (3) The owner chose that **Suspended hides the agency**, so verification now controls visibility, not only a badge. Each is recorded below.

Position 08 makes the agency behind a trip visible. Brief §7 says agency profiles must exist from day one and lists what the page shows (name, logo, about, area, years operating, verification status, real photos and videos, trips on the platform) and what it must not (phone, WhatsApp, email, personal staff information, a direct booking link, a website link that invites bypassing). Brief §8 asks for admin verification records with configurable fields and a public "Verified Provider" only after approval, never the documents.

The platform already has the pieces around it. Agencies have `slug`, `name`, `name_ar`, `logo_path`, `about`, `office_area`, `founded_year`, and (from 06a) `tagline`, all readable by anonymous callers, and private contacts in `agency_contacts`. The trip page shows an agency block that links nowhere ("until position 08", spec 0003 AC-21). The home page has a partner agencies row that links nowhere (spec 0005 AC-12). Discovery (06a) loads all visible trips once and builds lists in TypeScript.

Forces:
- **Launch on October 21**: 8 days from this spec, with 06a not yet merged, 06b, 07, 11, 12, and 09 queued. The owner ranks the pages above comparison and the badge below it.
- **Privacy**: verification documents are business registration papers that can carry a representative's personal details; contacts and documents must stay private (rule 3) while the page stays useful.
- **Visibility is already one switch**: `agencies.disabled_at` hides trips, refuses holds, and blocks the login (specs 0002 to 0004), and every policy and function already keys on it.
- **No ranking** (rule 2, brief §40 "automatic agency scoring"): lists are alphabetical and factual.
- **Two languages**: content stays English (Q20); only `name_ar` and the interface are Arabic.

## Options considered

### Option 1: Pages in 08a derived from the visible trips read, verification as a separable 08b (chosen)

The listing, counts, and search are pure functions over the array 06a already loads; the profile adds one agency read and one media read. Media gets its own `agency_media` table that mirrors `trip_media`. Verification is admin only records plus a private bucket, and publishes exactly one column.

**Pros**:
- No new definer function or secret key, and the same row level security gate as every public page.
- Reuses the listing view, trip cards, gallery, and media manager, so most of 08a is wiring.
- The badge slice is cuttable on its own.

**Cons**:
- 08a is still large for the time left.
- Counting trips per agency in TypeScript inherits 06a's 500 trip cap (it already alerts).

### Option 2: SQL listing function for agencies (a definer function with counts)

One function returns agencies with their trip counts and the first photo, called by the listing.

**Pros**:
- The count and the sort live in the database and survive the 500 trip cap.

**Cons**:
- A new function in the `api` schema to secure, test, and keep in step with the visibility rules; the data is already in memory on the same request.
- Duplicates logic that 06a deliberately kept out of SQL.

### Option 3: Profile page only, listing later

Build `/agencies/<slug>` and link it from the home row and the trip page; skip `/agencies`.

**Pros**:
- Smallest change; the listing is the least certain part of the scope.

**Cons**:
- Tourists have no way to browse agencies, which the owner asked for; the home row shows at most 8.

## Rationale

Option 1 follows the grain of the code. The discovery pages already load every visible trip with its agency, so "which agencies, how many trips, who matches this search" is a few lines of TypeScript, and it cannot show an agency that a visitor could not already see through its trips. A definer function (Option 2) would be justified by a catalogue of thousands, which is the same moment 06a already plans to move the loader into SQL. Option 3 saves little because the listing shares the card, search, and paging code with the profile.

Slicing 08 into pages and verification matches what the owner ranked: tourists see agencies, and the badge is a layer on top. The public footprint of verification is deliberately one nullable column, so the badge slice can be removed or delayed without changing any page, and nothing private is ever one query away from a public page.

### Calls made without asking (pick, why, runner up)

- **Agency media table** (`agency_media`, a mirror of `trip_media`) over reusing `trip_media` with a nullable agency column. Why: separate foreign keys and check constraints stay simple, the policies read plainly, and a trip's cascade rules do not touch agencies. Runner up: one polymorphic media table (fewer tables, weaker constraints).
- **Same path scheme inside `agencies/<id>/`** (`<uuid>.jpg`, `<uuid>.mp4`, `<uuid>-poster.jpg`; logos keep `logo-<uuid>.<ext>`). Why: the existing storage insert rule already allows one folder level, so no policy or bucket change. Runner up: a `media/` subfolder (needs a storage policy change).
- **Suspended reuses `disabled_at`** (a trigger on the verification status sets it with reason "Verification suspended") over a second visibility flag. Why: every policy, function, and test already hides disabled agencies, so there is nothing new to keep consistent, and it happens in the same transaction. Runner up: a derived "public" function used everywhere (cleaner meaning, but touches many policies at the busiest point of the schedule). Side effect, accepted: the login is blocked too.
- **Leaving Suspended never re enables.** Why: a cascade that hides on the way in and re shows on the way out can reopen a bad agency by one status click; enabling stays an explicit act with its own reason and audit entry.
- **One public column** (`agencies.verified_at`, kept by a trigger) over a view or function exposing the status. Why: anonymous callers read it under the same column grant as the other public columns and no status name leaks.
- **Verification items from config** (`platform.verificationRequirements`) with a format check in the database, not an enum. Why: brief §8 says the fields are configurable and the legal list may change after research. Runner up: fixed columns (simpler to read, a migration per change).
- **Private bucket plus signed links** for documents over storing only text values. Why: the owner chose it, and a short lived link keeps the file out of any public URL. Cost: a new bucket, policies, and an action.
- **Admin only writes for now.** Agency logins do not edit their profile or media or see their verification (the portal is 07).
- **Notes and values are not audited as values.** Why: same rule as contacts (spec 0003 AC-16); the audit page is for who and what changed, not the content.
- **No agency JSON-LD** in this spec; trips' JSON-LD stays in 02b and agencies can follow.
- **Destination chips off on the agency profile.** Why: spec 0005 made destinations routes, so chips would send the visitor away from the agency; an agency's trips are few. Runner up: a `destination` parameter on the profile.
- **`noindex` for an agency with no visible trip** though its page shows content. Why: it matches empty destination pages and keeps thin pages out of search; the page still works for people with the link. The sitemap lists only agencies with visible trips.
- **Header link from 640 pixels up** (cross check). The owner asked for header, footer, and home links, but the header at 360 pixels holds the logo, search icon, and language switch, and 06b adds a currency picker. Phones use the footer, the home row, and the trip page agency block. Runner up: a link at every width (risk of a crowded or wrapping header).
- **The "i" explanation on two surfaces only** (cross check). Agency cards, trip cards, and partner row items are one link as a whole, and a button inside a link is invalid and mis taps. The agency page header and the trip page agency block carry the "i"; the others show the plain mark. Runner up: an "i" everywhere (needs a popover primitive and a non link area on cards).
- **House audit verbs for verification.** The built audit rule names a `status` change `<entity>.<status>`, so statuses log as `agency_verification.approved` and so on; a notes only save logs `.updated` with no values.
- **A verification row for every agency** (seeded, plus a trigger for new agencies), so the status trigger and the audit stay simple and two admins cannot collide on a first insert.
- **A check never outlives its evidence:** changing a value or document clears the item's mark.
- **No contact details in free text:** About, the title, and captions refuse email, web address, and long digit runs, so the "no contacts on public pages" rule is enforced instead of hoped for. A harmless 9 digit number may be refused; an admin rewords it.
- **Approving with unchecked items is allowed but confirmed,** and the page shows "N of M checked" (honours "admin sets any status" while keeping rule 2 honest).
- **`verified_at` is public** (it carries the approval time), accepted as the single column the badge needs; it is never displayed.
- **Reviews and completed bookings left out** (brief §7 says "later").

### Open items

| Item | State |
|---|---|
| Wording of "Verified Provider" and its "i" text | Owner approval needed before launch (gate for 08b); Arabic copy review; legal pages (Q22) are open |
| Requirement list for verification | Draft from brief §8; may change after legal research (tracker row "Agency verification requirements") |
| Suspended side effect on the login | Chosen by the owner for hiding; the login block is a consequence to confirm |
| Spec 0003 amendment (AC-18, AC-21 and task 10 moved here) | Needed when 08a is accepted |
| Agency portal (07) viewing or editing its own profile and status | Out of scope here; decide in 07 |
| 500 trip cap in the visible trips loader | Already alerts (spec 0005); the listing inherits it |
| Build order | Recommended: 08a right after 06a (brief §41 lists agency profiles first among P1), then 07; 08b after 12 or cut |

## Cross check (2026-10-13, Opus, read only)

An independent read of the spec against the migrations and code found 20 gaps; the design held and the 08a and 08b cut is real (08a needs nothing from 08b). The owner chose to apply every recommended fix. Resolution of each:

| # | Finding (severity) | Resolution in the spec |
|---|---|---|
| 1 | Enable path re enables a suspended agency (high) | AC-19: `guard_agencies` refuses enable while Suspended (`verification_suspended`); invariant and test added |
| 2 | Audit verbs: the built rule names status changes `<entity>.<status>` (high) | AC-16 rewritten to the house verbs; notes only save logs `.updated` |
| 3 | Nothing stops a direct write of `verified_at` (high) | Data model and task 12: guard refuses unless inside the trigger (`pg_trigger_depth() >= 2`), null on insert; trigger acts only on a real status change |
| 4 | First save is an insert; races (medium) | AC-15: a Pending row for every agency (seeded plus insert trigger) |
| 5 | Item audit writes nothing for most edits; `.deleted` is dead (medium) | AC-16: audit `checked_at, updated_at`; items never deleted; audit page resolves item to "agency, requirement" |
| 6 | A check survives a later edit (medium) | AC-15 and data model: guard clears the mark when value or document changes |
| 7 | "i" control inside one link cards (medium) | AC-18: "i" only on the agency header and trip page agency block; plain mark elsewhere; mark sits in the agency meta line on trip cards |
| 8 | Header link does not fit with the currency picker (medium) | AC-6: from 640 pixels up; `nav` option; search modes named |
| 9 | Logo has no prepare action; stored size limit (medium) | AC-7 and API: `prepareAgencyLogoUpload`, 1 MiB stored limit, WebP re encode or `too_large` |
| 10 | Open holds, paid bookings, in flight payments (medium) | AC-19: cites spec 0004 AC-34, shows upcoming confirmed bookings before saving Suspended |
| 11 | Ban sync retry (low to medium) | AC-19: sync on every Suspended save; `not_found` added |
| 12 | Loader and trip page columns missing (medium) | Reads section lists each; 08a takes spec 0003 AC-21 whole (AC-6, task 8) |
| 13 | "No contacts in text" unenforceable (medium) | AC-7 and invariants: `contact_in_text` check in Zod and the database |
| 14 | AC-9 "not readable" vs public file URLs (low) | AC-9 reworded |
| 15 | AC-13 once per open ambiguous (low) | AC-13: once per page load; no `search_submitted` or `filters_applied` |
| 16 | Profile omits `cur` (low) | URL surface accepts every listing parameter |
| 17 | Small values unnamed (low) | AC-12 names last modified, page 2 indexability, OG size, no ellipsis |
| 18 | Storage details (low) | Storage section: regex, no update policy, type and size guard; open link by navigating |
| 19 | Lock and tests (low) | Invariant names the row lock; race test in task 1; `unreferencedFiles` generalized; media allowed while disabled (AC-8) |
| 20 | Copy untestable until approved (low) | Follow-up: owner approval is a launch gate for 08b |

Soundness additions applied: "N of M checked" and a confirmation when approving with unchecked items; deploy order (migration before loaders, grant asserted in pgTAP); `verified_at` exposing the approval time is stated and accepted.

## Evidence: existing state read for this design (2026-10-13)

- Agencies columns present: `slug`, `name`, `name_ar`, `disabled_at`, `disabled_reason`, `logo_path`, `about`, `office_area`, `founded_year`, `tagline`; contacts in `agency_contacts` (admins and the agency's own login only).
- Admin agency page has rename, title, and enable or disable; no profile or logo editing (02b task 10 not built).
- Storage insert rule for the public `media` bucket: `^(trips|agencies)/<uuid>/[^/]+$`, admin only; logo path pattern `agencies/<id>/logo-<uuid>.(jpg|png|webp)`.
- `trip_media` constraints used as the model: kind check, unique `storage_path` and `poster_path`, position range, caption rules, path regex per kind.
- The event name `agency_viewed` is already declared in `src/lib/observability/analytics.ts`.
- `src/lib/trips/media-actions.ts` (224 lines) and `media-manager.tsx` (433 lines) are the code to generalize rather than copy.

## Build notes, slice 08a (2026-11-19)

Calls made while building, each a default the owner may override (decision log, 2026-11-19):

- **Contact rule in the guards, not a check constraint.** `private.contact_in_text` runs inside `guard_agencies` (About, title) and `guard_agency_media` (captions), both security definer, and raises `contact_in_text`. A check constraint calling a `private` function needs execute rights for every role that writes (the local seed writes agencies with the secret key), and it would also fail any unrelated update of a row whose older text breaks the rule (a rename, a disable). The guard checks a value only when it changes. Spec index amended in place (data model, AC-7 wording, invariants).
- **What counts as a web address:** a scheme, `www.`, or a name ending in a common web suffix (`.com`, `.net`, `.org`, `.info`, `.biz`, `.eg`, `.io`, `.co`, `.me`, `.app`, `.site`, `.online`, `.world`, `.link`, `.ly`). Travel words (`.tours`, `.travel`) are left out on purpose: "boats.Tours" is a missing space, not an address. Phone runs count Arabic digits too.
- **`moveAgencyMedia` takes `mediaId` and `direction`,** as `moveTripMedia` does, so the one admin `MediaManager` drives both owners; the spec's `agencyId, orderedIds` would have needed a second move control. API table amended in place.
- **pgTAP files `080` and `081`** (access, guards, audit, contact rule; the two session race), numbered after the position.
- **Shared pieces instead of copies:** `pageOf` is generic (trips and agencies), `unreferencedFiles` and file removal moved to `src/lib/media/server.ts` (agency uploads count logos as uses), `TripGallery` became a thin wrapper of `MediaGallery` (optional `label`, `overlay` for the trip page's sheet), `ListingView` takes `cardHeadingLevel` and exports `EmptyState`.
- **Found and fixed:** the gallery's phone counter sat under the "Gallery" button on Arabic pages (trip pages since 02a): the counter carried its own `dir="ltr"`, which turned its logical start into the left. The direction now sits on the text only.
