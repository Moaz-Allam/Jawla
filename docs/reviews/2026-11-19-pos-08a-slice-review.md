# Position 08a slice review: agency pages (spec 0006 slice 08a)

**Verdict: Approve.** Merge only after the `agency_media` migration is on the cloud project (spec deploy order, `docs/specs/0006-agency-pages/index.md:185`). Nothing blocks the merge. The minor findings can go in a small follow-up or in 08b.

Reviewed: branch `pos/08a-agency-pages`, commits `d127599` and `31d4d38`, against `main` (`bce2058`). Paths are relative to `D:\work\web\jawla`.

## Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | Agencies come from the visible trips array, each once with its trip count (`src/lib/agencies/listing.ts:29-51`). Sorted with the page language's collator on the shown name, ties by slug (`:54-64`). 12 per page (`platform.listingPageSize`, `src/config/platform.ts:33`). A page past the end or above 10,000 redirects, keeping `q` and leaving out `page` when it is 1 (`src/app/[locale]/agencies/page.tsx:63-68`, `src/lib/agencies/params.ts:21-25`). Count and numbered pages at `page.tsx:119-134`. Tests: `src/lib/agencies/agencies.test.ts:249-324`, `e2e/agencies.spec.ts:199` |
| AC-2 | Met | Card order: logo, name, title, area, "N trips" (`src/components/agencies/agency-card.tsx:29-63`). The whole card is one link (the name's link stretches over it), with no rating, ranking, or compare control. Logo is decorative (`src/components/agencies/agency-logo.tsx`). 1, 2, then 3 columns (`page.tsx:122`). The Verified mark belongs to 08b |
| AC-3 | Met | Search text capped at 80 characters and 6 words (`params.ts:21-25`). Every word must appear in name, Arabic name, title, or area, ignoring case (`listing.ts:67-76`). Plain GET form (`page.tsx:83-105`). No-match state repeats the search (masked in replay), offers "Clear search", and shows the English-names note on Arabic pages (`page.tsx:110-116`). `q` is stripped from analytics addresses on every path (`src/lib/observability/pii.ts:66-74`) |
| AC-4 | Met | Unknown or disabled agency gives the localized 404 (`src/app/[locale]/agencies/[slug]/page.tsx:75-76`; row level security hides disabled agencies). Order: header and facts (`:112-182`), About as escaped paragraphs (`:186-198`), gallery (`:200-215`), trips (`:219-258`). Only public columns are read (`src/lib/agencies/queries.ts:28`). Tests: markup and no-email checks in `e2e/agencies.spec.ts` (around `:98-105`) |
| AC-5 | Met | The agency's trips are filtered, sorted, and paged (`[slug]/page.tsx:83-91`). `ListingView` gets no destination chips, the heading "Trips with <name>" with the count, and the "No trips here yet." empty state (`:219-258`). Search and filters are hidden when the agency has no trips (`src/components/discovery/listing-view.tsx:135`) |
| AC-6 | Met (see Minor 1) | Home row items link to profiles (`src/components/discovery/home-sections.tsx:303`). "See all agencies" (`:291`) sits at the end of the row's heading line, the same layout as the featured row's "See all" (`:167-177`). Trip page agency block (`src/components/trips/trip-page-view.tsx:541-575`). Footer link (`src/components/public/public-footer.tsx:53`). Header `nav` link shows from 640px (`src/components/public/public-header.tsx:87-90`). Checkout, payment return, and booking pages do not pass `nav`. Admin "View public page" shows only while the agency is active (`src/app/[locale]/(staff)/admin/agencies/[id]/page.tsx:59-69`) |
| AC-7 | Met | Profile limits: About 2000, area 120, year 1900 to the current Cairo year (`src/lib/agencies/schemas.ts:57-64`). Logo type, 1 MiB, and path rules (`:87-101`). Logo shrink: 512px, opaque to JPEG, transparent to PNG or WebP, over 1 MiB to WebP, else refused (`src/lib/media/browser.ts:122-202`). Old logo file removed after the save; a refused upload removed only when unused (`src/lib/agencies/actions.ts:116-150`). Contact rule in Zod (`contact.ts:7-26`, `schemas.ts:29-33`, `src/lib/admin/schemas.ts:60`) and in the database (migration `:22-35`, `:119-122`, `:171-173`, `:188-190`). `agency.updated` comes from the existing agencies audit trigger, whose columns include about, office_area, founded_year, logo_path, and tagline. pgTAP `080:281-319` |
| AC-8 | Met | Table, path, kind, poster, and caption rules (migration `:41-70`). Guard (`:150-220`) locks the agency row (`:178`) before counting (`:183-186`). Only `created` and `deleted` are audited (`:223-229`). Writes are admin only (`:237-249`). Actions at `actions.ts:157-312`. Tests: pgTAP `080:94-255`, two-session race `081:60-117`. Media can be changed while the agency is disabled (`080:217-222`) |
| AC-9 | Met | Alt text is the caption, else the name (`[slug]/page.tsx:96-105`). Gallery left out when empty (`:200`). Same viewer as trip pages. Anonymous policy reads agencies under anonymous row level security (migration `:234-236`). Tests: `080:375-380`, and the e2e check that media rows disappear after disabling |
| AC-10 | Met | Agency embed gains `slug` and `office_area` (`src/lib/discovery/queries.ts:19`). The profile adds two cached reads (`queries.ts:24-64`). Anonymous callers get column select only, never `created_by`, and no writes; the secret key gets nothing (migration `:82-90`). Tests: `080:50-87`, `:381-389`, plus the e2e anonymous Data API checks |
| AC-11 | Met | `await connection()` in both pages and their metadata (`page.tsx:36,54`, `[slug]/page.tsx:45,71`) and in the sitemap (`src/app/sitemap.ts:11`) |
| AC-12 | Met | Listing metadata (`page.tsx:35-51`). Profile metadata, description, OG image, and noindex rules (`[slug]/page.tsx:44-68`, `src/lib/agencies/profile.ts:24-61`). Canonical and en/ar/x-default alternates (`src/lib/discovery/seo.ts:37-56`). Sitemap adds `/agencies` and listed agencies (`:88`, `:93-95`). Tests: `agencies.test.ts:327-378`, the sitemap test in `src/lib/discovery/discovery.test.ts`, and the e2e robots checks |
| AC-13 | Met | `agency_viewed` sends only the slug and locale (`src/components/agencies/agency-viewed.tsx:10-21`), mounted only on the profile (`[slug]/page.tsx:261`). Agency pages render no `ListingViewed`, so no `search_submitted` or `filters_applied` |
| AC-14 | Met (360 and 430px checked by hand only) | No physical-direction classes or text under 14px in the changed TSX (`text-small` is 14px, `src/app/globals.css:32`). Tap targets use `min-h-11`. Western digits on Arabic pages (`src/lib/trips/format.ts:7`, `ar-EG-u-nu-latn`). e2e checks no horizontal scroll at 390px in English and Arabic (`e2e/agencies.spec.ts:106,112`). The gallery counter now sits correctly on Arabic pages (`src/components/media/media-gallery.tsx:189-191`) |

## Findings

### Blocker
None.

### Major
None.

### Minor
1. **The trip page agency block is one big link, which conflicts with 08b.** Where: `src/components/trips/trip-page-view.tsx:541-575`, documented at `docs/design/README.md:131`.
   - Problem: AC-18 (`index.md:45`) puts an "i" control on this block and says only the *other three* surfaces are links as a whole. `context/ui-rules.md:37` also lists "View Agency" as a secondary button.
   - Failure scenario: 08b puts the "i" button inside this link. That is a button inside an anchor: invalid HTML and easy to mis-tap, the exact problem cross check #7 resolved. Otherwise 08b has to rebuild this block and its design doc line.
   - Fix: make only "View agency" a link (secondary button style; the name can be a link too). Leave the rest of the block non-interactive and update the README line.
2. **The agency media manager shows trip wording in some errors.** Where: `messages/en.json:612,616`, shown through `src/app/[locale]/(staff)/admin/media-manager.tsx:162,186`; unused string at `messages/en.json:389`.
   - Failure scenario: two admins add the 12th photo at once, or a stale tab adds one. The agency page then says "A trip holds at most 12 photos and 2 videos." A duplicate registration says "That file is already on this trip."
   - Fix: use owner-neutral wording, or a message per owner. Use or delete `admin.agency.media.limitReached` (the trip copy at `:810` is also unused).
3. **The database copy of the contact rule is tested much less than the TypeScript copy.** Where: `supabase/tests/database/080_agency_media.test.sql:165-177,281-312` compared with `src/lib/agencies/agencies.test.ts:79-106`.
   - Problem: the database is the layer that enforces the rule. Arabic digits, `https://`, a dotted phone, `.eg`, `facebook.com/...`, and every false-positive case exist only in the TypeScript test. The code-standards line added in this same commit says to keep the examples in step.
   - Failure scenario: someone edits the SQL regex, or an editor's encoding breaks its Arabic digit ranges. No test fails while `containsContact` still passes, so the two copies drift apart unnoticed.
   - Fix: add one table-driven pgTAP check, e.g. `select is(private.contact_in_text(t), want, label) from (values …) v(label, t, want)`, with the same 19 examples.
4. **Text saved before the migration is never checked.** Where: `supabase/migrations/20261119092823_agency_media.sql:119-122` checks only changed values; `src/app/[locale]/agencies/[slug]/page.tsx:186-198` makes About public for the first time.
   - Failure scenario: an About or title saved earlier with a phone number or web address is published on `/agencies/<slug>` until someone edits that field. The spec invariant (`index.md:166`) says the text "cannot hold" contact details. The title has been editable since 06a; About was only writable through SQL or the seed.
   - Risk now: low, because cloud data is test data until G3.
   - Fix: count the rows that break the rule in the migration (`raise warning`) or with a read-only query before deploy. Reword the invariant to "cannot be written with", which is what the guard does.
5. **`office_area` is public free text outside the contact rule.** Where: `src/lib/agencies/schemas.ts:37-41` and migration `:119-122`.
   - Problem: the field (120 characters) shows on every card, the profile facts, and the trip page block. AC-7 covers only About, the title, and captions, so this is a gap in the spec.
   - Failure scenario: "Dahab, call 069 364 0000" is accepted and shown on three public surfaces. Rule 3 says an agency phone is never public.
   - Fix: ask the owner. If agreed, wrap `officeAreaSchema` with `withoutContacts`, add `office_area` to the guard's check, and amend AC-7.

### Nit
6. **The error message does not match the rule.** Where: `messages/en.json:632` says "(9 or more digits in a row)", but the rule also counts digits separated by spaces, dots, dashes, or brackets.
   - Failure scenario: "Since 1998 2004 2010" or "10 000 - 20 000 EGP" is refused, and the admin cannot find 9 digits in a row.
   - Fix: "9 or more digits close together (spaces, dots, dashes, or brackets between them still count)".
7. **Repeated empty message on a profile with no trips.** Where: `src/app/[locale]/agencies/[slug]/page.tsx:237-240` and `:251-256`. The page shows "No trips yet" under the heading, then "No trips here yet." right below. Fix: show the count line only when `inScope.length > 0`.
8. **Removing a logo can fail silently.** Where: `src/app/[locale]/(staff)/admin/agencies/[id]/logo-field.tsx:109-122`. `onRemove` has `try/finally` with no `catch`. When the action throws on an unexpected database error (`actions.ts:29-33`), the admin sees no message and the rejection goes unhandled. Fix: catch and show an error, as `onPick` does at `:96-103`.
9. **Two spec amendments are not marked.** Where: `docs/specs/0006-agency-pages/index.md:31,166`. AC-7 and the invariant were changed in place without the "(amended 2026-11-19)" marker used at `:78` and `:124`. Fix: add the marker, since AC-7 is an owner-ratified criterion.

## Spec amendments (2026-11-19)
- **Contact rule in the guards instead of a check constraint: sound.**
  - The deciding reason holds: Postgres re-checks every check constraint on every update. A validated constraint would fail the migration on existing data. A `NOT VALID` one would block renaming or disabling any agency whose older text breaks the rule.
  - The execute-rights reason is weaker: granting execute on a pure function in an unexposed schema would be harmless. It is not wrong, though.
  - The guard covers inserts and every changed value, for every caller including the secret key.
  - Cost: rows saved earlier are never checked (Minor 4).
- **`moveAgencyMedia(mediaId, direction)`: sound.** It matches `moveTripMedia`, lets one `MediaManager` serve both owners, and avoids having to validate a full ordering sent by the browser (ownership, completeness). Only positions change, nothing is audited, and no rule is touched.

## Checked and fine
- The replaced `guard_agencies` keeps every rule from 0002 and 0003 unchanged; the logo rule is re-proved at `080:333-342`. Its contact cases will catch 08b if it drops the new rule.
- Write access: this slice grants only what it needs and changes no `agencies` grant.
  - Anonymous callers: column reads only.
  - Signed-in users: insert, delete, and updates to position and caption, all limited to admins by row level security.
  - Secret key: nothing.
  - These grants are asserted at `080:50-87`.
- The race test `081` is meaningful. Without the guard's row lock, the second upload would pass the count and commit a 13th photo once its foreign key check unblocked, and three assertions would fail.
- File cleanup keeps the rule from security review 02a #1. Paths are checked against the agency's own folder, and logos count as uses (`src/lib/media/server.ts:35-66`). Tested at `actions.test.ts:180-271`.
- Rules 4, 10, 11: no new secret and no secret-key client on any new path. Agency text renders as React text, and `t.rich` takes the name as a value. The e2e test shows `<b>` printed as text.
- Public message keys match in English and Arabic (0 missing either way). The admin pages are English only by design.
- Commit `31d4d38` changes only the e2e test and is correct. The real assertion is "no card for this agency". Accepting "No agencies are listed yet." is right on a fresh database, and the first journey already showed the agency listed before it was disabled.

## Verification gaps
- I did not run pgTAP, e2e, or the build (no Docker). I relied on the author's local runs and the green CI on `31d4d38`. I did run the unit suites for the touched modules: 9 files, 258 tests passed.
- The e2e "no contact detail" check only looks for the agency login's email. No `agency_contacts` row is seeded, so a stored phone, WhatsApp number, or email is never checked for on the list, profile, or trip page.
- No test checks that `nav` is off on checkout, payment return, and booking pages.
- The header from 640 to 1023px, where the "Agencies" link first appears beside search, currency, and language, was not screenshot-checked, especially in Arabic. The 360 and 430px checks were by hand only; CI runs 390px. Overflow on the Arabic agency list (`/ar/agencies`) is not tested.
- The 307 status for a page past the end is not tested for `/agencies` (the test checks the address only). No test checks the audit entry written by a logo change.

## Recommendation
**Merge**, once `agency_media` is applied to the cloud project. Until it is, the PR preview (which shares the production database) and production would throw on `/agencies/<slug>` (`loadAgencyMedia`, `src/lib/agencies/queries.ts:47-54`, also called in the page's metadata) and on `/admin/agencies/<id>` (`listAgencyMedia`). The green Vercel check only covers the build. Do Minor 1 before or in 08b. Minors 2 to 5 and the nits can follow in a small fix-up.
