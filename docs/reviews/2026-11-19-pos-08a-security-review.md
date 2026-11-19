# Position 08a security review, spec 0006 slice 08a (agency pages), 2026-11-19

**Reviewer**: project agent `security-reviewer` (Claude Opus 5.5), fresh context that did not write the code, read only.
**Scope**:
- Branch `pos/08a-agency-pages` (PR #16): commits d127599 and 31d4d38 (e2e only), against `main` bce2058.
- Migration `20261119092823_agency_media.sql`, now applied to the cloud project.
- `src/lib/agencies/`, `src/lib/media/`, the two agency pages, and the admin profile, logo, and media tools.
- pgTAP tests 080 and 081.
- Paths are relative to `D:\work\web\jawla`.

**Run**:
- `npx vitest run src/lib/agencies src/lib/media src/lib/actions/guards.test.ts src/lib/discovery`: 7 files, 239 tests pass.
- Regex timings and Zod 4.6.5 behavior were checked in memory against the installed packages.
- Not run: pgTAP and e2e (no Docker). CI is green on 31d4d38.

**Verdict**: no critical or high findings; 08a can merge once the owner decides on the office area gap (Medium below).

## Confirmed vulnerabilities

1. **Medium: the office area and the agency name have no contact rule, and 08a is the first slice to show office area publicly.**
   - **Where**:
     - `src/lib/agencies/schemas.ts:37-41`: `officeAreaSchema` never calls `containsContact`.
     - `supabase/migrations/20261119092823_agency_media.sql:119-122`: the guard checks only `about` and `tagline`.
     - Names: `src/lib/admin/schemas.ts:37-47`.
     - Office area is shown at `src/app/[locale]/agencies/[slug]/page.tsx:166-170`, `src/components/agencies/agency-card.tsx:47-51` and `src/components/trips/trip-page-view.tsx:555-560`.
     - Anon can also read it through the Data API (grant at `20261008143529_trips_catalog.sql:284`).
   - **Scenario**:
     - An agency sends its profile text. The admin pastes "Dahab Marina, WhatsApp 0100 123 4567" into Office area, or creates the agency as "NileTours.com".
     - Both the form and the database accept it. `containsContact` returns true for that string, but nothing runs it on this field.
     - The text then shows on the listing card, the profile header, and the agency block of every trip page.
   - **Impact**:
     - This is the platform bypass that rule 3 and brief §7 forbid and AC-7 exists to stop.
     - The spec's invariant "public agency text cannot hold contact details" is false for one of the four free text fields on the profile (two if names count).
     - It is a spec gap: AC-7 names only About, title, and captions.
   - **Status**: confirmed by tracing the code.
   - **Fix**:
     - Add `office_area` to the guard's changed-value check, and wrap `officeAreaSchema` with `withoutContacts`.
     - Give the form a field-specific error code: `profile-form.tsx:16-21` maps `contact_in_text` to About only.
     - Ask the owner whether `name` and `name_ar` get the rule too (a brand like "X.com" would then need rewording).
     - Add pgTAP and unit cases.

2. **Low: invisible characters, bidi overrides, lookalike digits, and other separators get past both copies of the contact rule.**
   - **Where**: `src/lib/agencies/contact.ts:7-26` and `supabase/migrations/20261119092823_agency_media.sql:28-34`.
   - **Scenario**: run against the TypeScript patterns. The SQL copy uses the same explicit character sets, and format characters are not whitespace in glibc or ICU, so it misses the same strings.
     - "Call 0100\u200B123\u200B4567" (zero-width spaces) displays as "Call 01001234567" and passes.
     - A word joiner (U+2060) or soft hyphen inside "niletours.com" passes.
     - "\u202Emoc.sruotelin\u202C" is stored reversed and displays as "niletours.com".
     - Also passing:
       - "0100/123/4567", "0100_123_4567", and en dashes;
       - fullwidth digits, and "niletours\uFF0Ecom";
       - `linktr.ee/...`, "Instagram @niletours", and "bookings [at] niletours [dot] com".
   - **Impact**:
     - Today only admins write these fields, so this needs an agency that crafts its text and an admin who pastes it unread.
     - It becomes the main control as soon as position 07 lets agencies edit their own profile.
   - **Status**: confirmed for TypeScript by running it; confirmed for SQL by reading (same patterns).
   - **Fix**, in both copies:
     - Refuse bidi controls (U+202A to U+202E, U+2066 to U+2069).
     - Before matching only, remove other format characters (`\p{Cf}`) and apply NFKC (`normalize(value, NFKC)` in Postgres).
     - Treat a run of up to 3 non-alphanumeric characters as a phone separator.
     - Add a social handle rule if the owner wants handles covered.
     - Run one shared list of cases in both vitest and pgTAP, and make this a gate for position 07.

## Likely issues (needs a test to confirm)

1. **Low: the two copies of the rule disagree on Unicode spaces and letters.**
   - **Where**:
     - `contact.ts:7-20` uses `\s` and `\p{L}\p{N}`.
     - The migration's `:29-32` uses `[[:space:]]` and `[[:alnum:]]`, which follow the database's character type.
   - **Scenario**:
     - With a `C` or glibc `C.UTF-8` character type, a no-break space (U+00A0) or U+202F is not `[[:space:]]`.
     - So "0100\u00A0123\u00A04567" is refused by the form but accepted by a direct Data API write from an admin session.
     - In a plain `C` character type, non-ASCII letters also act as word boundaries in SQL, so the copies disagree on text like "café.com".
   - **Impact**: an admin-only bypass through the API, and a form and database that disagree.
   - **Status**: likely. It depends on the cloud project's locale, and no SQL test covers these cases.
   - **Fix**:
     - Normalize as in confirmed finding 2, or list the Unicode spaces explicitly.
     - Test with one shared list of cases. 080 also has no SQL case for Arabic-Indic digits (the rationale says they count), `https://`, `.eg`, or a phone written with dots.

2. **Low: file cleanup checks references, then deletes, with nothing tying the two steps together.**
   - **Where**: `src/lib/media/server.ts:35-66`, called from `src/lib/agencies/actions.ts:130-133`, `:140-143`, `:145-147` and `:211-215`.
   - **Scenario**:
     - Admin A replaces logo L with P1; after A's update, `unreferencedFiles` finds L unused.
     - Admin B saves L again before A's `storage.remove` runs. B's save passes the guard because L still exists.
     - A then deletes L, and the live logo returns 404.
     - A refused `addAgencyMedia` racing another registration of the same upload has the same window.
   - **Impact**: a broken image. It needs two admin sessions acting on the same file within milliseconds.
   - **Status**: likely; needs a two-session test.
     - What holds: a single replayed or crafted call cannot delete a live file. Paths are pinned by regex and check constraints, and anything referenced at check time is kept (`actions.test.ts:179-279`).
   - **Fix**: accept and document it, or have a trigger record replaced or deleted paths and a job delete only files that are still unreferenced.

## Missing guardrails

- **Low (confirmed, admin only): the email pattern takes time that grows with the square of the input, and nothing caps the input first.**
  - Where: `contact.ts:7`, reached from `src/lib/agencies/schemas.ts:21-33` and `src/lib/admin/schemas.ts:54-61`.
  - Zod 4.6.5 still runs the contact check after `.max()` fails (checked).
  - Cost: 40,000 characters take 1.3 s, so a 1 MB action body costs minutes of CPU per call, from anyone holding an admin session.
  - Fix:
    - Use `.max(n, { error, abort: true })` before the contact check.
    - Use a pattern that runs in linear time, such as `/[^\s@]@[^\s@]+\.[^\s@]/`.
    - `src/lib/observability/pii.ts:28` has the same pattern; it predates this slice.
- **Low (confirmed, admin only): `setLogoSchema` builds a regex from an `agencyId` that failed validation.**
  - Where: `src/lib/agencies/schemas.ts:83-85` and `:97-101`.
  - The object-level check still runs after the uuid check fails, and `isLogoPath` compiles a `RegExp` from the raw string.
  - Scenario: `agencyId: "("` throws a `SyntaxError` (checked), giving an unhandled 500. A nested quantifier would cause a regex denial of service. Nothing is bypassed, because the parse fails anyway.
  - Fix:
    - Test `agencyId` against the fixed UUID pattern first, or compare the path prefix as a plain string.
    - Do the same in `isAgencyMediaPath` (`:112-119`), which is safe today only because its pipe stops on the failed uuid first.
- **Tests**:
  - 081 runs both sessions as `postgres`. The racer is the `system` caller, and the holder skips the guard in replica mode (`081:16-23`, `:61-77`). The spec says database tests never run as `postgres`.
    - The locking inside the definer guard is the same either way, so this is about test fidelity, not a hole.
    - Run the racer as an admin (authenticated role with admin claims), and make the holder a real guarded insert.
  - 080 lacks:
    - disabling an agency whose stored About already breaks the rule (only a rename is tested, `080:321-330`; "an admin can always disable" is the path that matters);
    - a caption update on a video row;
    - the SQL parity cases above.
- **Info: production `main` now runs against the new guard.** The migration is on the cloud project before the merge, and `main`'s title save has no contact check. `main`'s `errors.ts` (`:66-77`) doesn't know `contact_in_text`, so `refusal()` throws (`main:src/lib/admin/actions.ts:27-31`). A title with contact details then gives an error page and a Sentry error instead of a form message; nothing is stored. Merging soon ends this.
- **Info: text saved before today is never re-checked.** The guard checks only changed values (by design). All current data is test data that G3 wipes. If any of it is kept, run a one-off read-only check of `about` and `tagline` first.
- **Info: `prepareAgencyMediaUpload` builds the path from the client's `agencyId`** (`actions.ts:183-186`). `z.uuid()` accepts uppercase, which fails closed because the storage policy allows lowercase only. Use `agency.id`, as `prepareAgencyLogoUpload` does (`:109`).
- **Info: page cost.** Each profile request makes about 5 anonymous reads, including the visible-trips read of up to 500 rows. This is already the G1 item "cache or rate limit the public pages".

## Checked and sound

- **`agency_media` grants** (`migration:82-90`): everything revoked first; anon reads 11 columns, never `created_by`; authenticated can select, insert, delete, and update only `position` and `caption`; the secret key has no rights (pgTAP `080:49-87`).
- **Row level security** (`:234-249`): anon sees media only of agencies it can see itself (active ones), admins see all through `is_admin()`, agency logins see nothing (`080:344-389`; the e2e probe also checks after a disable).
- **`guard_agency_media`** (`:150-220`):
  - checks the caller first;
  - locks the agency row before counting 12 photos and 2 videos per agency (081);
  - checks the file's type and size in `storage.objects`, poster included;
  - sets position, size, and author on the server;
  - allows only `position` and `caption` to change;
  - checks captions on insert and on change;
  - is security definer with an empty search path, and PUBLIC execute is revoked (`:256-259`, `010:226`).
- **The replaced `guard_agencies`** (`:95-144`) carries forward every rule of `20261008143529_trips_catalog.sql:339-383`, line for line:
  - the caller check and the logo file rule;
  - insert defaults, and the fixed slug and author;
  - `already_disabled`, and `updated_at`.
  - It keeps its function privileges, and it is tested at `080:332-342`, `011:62`, `011:123` and `010:130`.
- **`contact_in_text`**:
  - it is null-safe;
  - it runs only on changed values, so renaming or disabling is never blocked;
  - it has no backreferences;
  - only admin or system writes reach it;
  - the phone and web-suffix patterns run in linear time in JavaScript (timed).
- **Data exposure**:
  - Public loaders use `createPublicClient()` and name their columns (`src/lib/agencies/queries.ts:24-64`, plus the visible-trips read).
  - No contacts, `created_by`, `disabled_reason` or `updated_at` are read.
  - Unknown and disabled slugs give the same 404, and `select *` fails for anon on both tables.
- **Admin actions**: all 8 call `requireAdmin()` first (each is listed in `guards.test.ts`), validate with Zod, and write with the admin's own session. Browser uploads use that session too, and no new path uses the secret key.
- **Paths**:
  - every file name is a server-generated uuid;
  - the Zod rules match the database check constraints;
  - logo names (`logo-<uuid>`) never collide with media names;
  - there is no storage update policy and uploads use `upsert: false`, so no file is overwritten.
- **Cleanup**: a refused save removes only files that no media row and no logo uses; deleting removes the audited row, then only that row's files; replays of add, delete, or set-logo cannot delete a live file.
- **Browser**: logos are re-encoded through a canvas (SVG refused, metadata dropped), and only JPEG, PNG, and WebP are accepted.
- **Rule 11**: there is no `dangerouslySetInnerHTML` anywhere in `src`; About, titles, captions, names, and area render as escaped React text; next-intl arguments are values, not markup.
- **Analytics and replay**:
  - `agency_viewed` sends only `agency_slug` and `locale`, and only from the public profile.
  - The agency pages send no search or filter events.
  - `q` is stripped from PostHog events and replay attributes; inputs and the "no match" title are masked.
  - Sentry replay is off on addresses with `?q=`, and Vercel Analytics drops the query.
- **Redirects**: page-past-the-end redirects are built from the checked locale, a slug from the database, and `listingQuery`, so there is no open redirect. Checkout, payment return, and booking pages keep the minimal header.
- **Audit (rule 7)**: `agency_media.created` and `.deleted` record the agency, kind, and path; profile and logo changes write `agency.updated`; moves and caption edits are not logged, as the spec says (`080:257-278`, `:314-319`).
