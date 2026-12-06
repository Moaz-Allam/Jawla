# Security review: spec 0018 (search visibility, position 15)

**Date**: 2026-12-06
**Reviewer**: `security-reviewer` agent (fresh context, adversarial, read only, Opus), run on the
uncommitted working tree of `pos/15-seo` (worktree `D:\work\web\jawla-pos15`) over `main` 83eb6ff
**Read**: `AGENTS.md`, `context/project-overview.md` §4, spec 0018, migration
`20261206132541_arabic_content.sql` and the earlier migrations it touches (`staff_auth`,
`trips_catalog`, `departures`, `discovery`, `admin_operations`, `contact_rule_hardening`), pgTAP
`140_arabic_content` and the `020_trips_access` diff, every changed `src/` file, `eslint.config.mjs`,
`package-lock.json`
**Commands (read only)**: `npx vitest run` on the new and changed modules (7 files, 70 tests pass),
`npm run lint`, `npm run typecheck`; two ESLint stdin probes of the raw HTML rule. No e2e, Docker, or
database commands.
**Fixes**: the same branch (not yet committed); see the tracker entry and spec 0018 Build notes

## Verdict

No confirmed vulnerability; no rule that never bends is broken. The database changes are additive and
admin written; the JSON-LD escaping is complete; IndexNow has no SSRF and only announces URLs that are
or were public. The most useful fix before merge: the lint rule promises more than it enforces.

## Confirmed vulnerabilities

None.

## Likely issues

- **Low** `src/lib/trips/actions.ts:165`, `:204` (with `:45-56`): `pingTripPages(saved as unknown as
  PublicPages)` builds `/destinations/${trip.destination.slug}` in the action after the write
  committed. The cast disables type checking of the read-back shape; if it ever changes (the select
  edited, or an embed returned as an array or null), the line throws and the admin sees an error for
  a save that happened (breaks AC-16). Safe today (`!inner` on NOT NULL foreign keys). Fix: type the
  select, or build the path list where nothing can throw after the commit.
- **Informational** `src/lib/seo/indexnow.ts:61-65`: `sendIndexNow` is documented as never throwing,
  but its default `base = siteUrl()` and `indexNowRequest(...)` run outside its `try`; a malformed
  `VERCEL_PROJECT_PRODUCTION_URL` would throw inside `after()` (the action is unaffected; the log line
  holds the host, not the key). Fix: the whole body inside the `try`.

## Missing guardrails

- **Low (lint probe)** `eslint.config.mjs:32-38` and the override blocks: the rule 11 lint is weaker
  than the spec and `architecture.md` say.
  - **Other syntax:** only `JSXAttribute[name.name='dangerouslySetInnerHTML']` is selected; a spread
    object (`{...{ dangerouslySetInnerHTML: ... }}`) and `createElement("div", { dangerouslySetInnerHTML })`
    pass.
  - **Door overrides:** flat config replaces `no-restricted-syntax` in later blocks; the email,
    payments, `supabase/admin.ts`, and `scripts/*` blocks never re-add `rawHtmlSyntax` (probes in
    `src/lib/email/` and `src/lib/payments/` raised nothing). Emails are named in rule 11.
  - **Impact today:** none; `src/components/seo/json-ld.tsx` is the only raw HTML site and it is safe.
  - **Fix:** add `Property[key.name='dangerouslySetInnerHTML']` and
    `Property[key.value='dangerouslySetInnerHTML']`; optionally `innerHTML`/`outerHTML` assignments and
    `insertAdjacentHTML`; spread `...rawHtmlSyntax` into every override block.
- **Low** `supabase/tests/database/140_arabic_content.test.sql:122-151`, `:172-178`: only an agency
  login is tested as a writer (the build plan says agency and tourist); the "(the summary only change
  writes none)" assertion filters `new_value ? 'title_ar'`, so a stray summary audit row would pass.
  Fix: a signed in user with no staff row trying both tables; an exact count of `trip.*` rows after a
  marker.
- **Informational** `src/lib/trips/schemas.ts:234-236`, `src/lib/content/schemas.ts:32-36`, migration
  `:15-30`: text made only of invisible characters (U+200F) passes Zod `.trim()` and `btrim()`, showing
  an empty `<h1>`, `<title>`, and JSON-LD `name` on `/ar`; bidi overrides (U+202A to U+202E, U+2066 to
  U+2069) are accepted. Admin only, so a mistake rather than an attack. Fix: require a letter
  (`\p{L}`) and refuse those controls in the Arabic schemas.
- **Informational** `src/lib/trips/actions.ts:165`, `:204`: `setTripStatus` pings when the status did
  not change; `updateTrip` pings for a published trip of a disabled agency (404 pages). Every URL was
  public before; nothing new is disclosed.
- **Informational** `src/lib/db/errors.ts:98-101`: the unique violation mapping searches
  `message + details`, and `details` carries the typed value; a `name_ar` containing another
  constraint's name could map to the wrong message. Cosmetic, admin only. Fix: match the constraint
  name from `message`.
- **Informational** `src/app/indexnow-key.txt/route.ts`: the key is public by protocol, so anyone can
  submit `leal.world` URLs to IndexNow; that only causes extra crawls. Accepted by the spec.

## Checked and sound

- **Trigger recreation:** `trips_audit` and `destinations_audit` match `20261012172704_discovery.sql:157-169`
  exactly plus `title_ar` and `name_ar`; names, events, and function unchanged, so firing order is the
  same; nothing else touched; drop and create in one migration. `audit_row_change` already names a
  `name`/`name_ar` change `renamed`.
- **Writers:** `guard_trips` and `guard_destinations` raise for `caller_kind() = 'user'`; the update and
  insert policies require `is_admin()`; no SQL function or service role code writes either table;
  agency logins, tourists, and anon cannot write the new columns.
- **Readers:** anon gains exactly four column grants, pinned by `020`; RLS still hides drafts,
  unpublished trips, and disabled agencies; no function returns the `trips` row type or a whole row's
  JSON.
- **Constraints:** mirror the English columns; the Zod limits are the same or stricter.
- **JSON-LD escaping (rule 11):** with every `<` replaced, `</script`, `<!--`, and `<script` cannot
  appear; U+2028/U+2029 do not matter in a data block; the RSC copy is escaped by Next
  (`htmlEscapeJsonString`); the `type` is constant; the CSP does not apply to data blocks.
- **Other new text output:** React text, Next's metadata escaping, and `encodeURIComponent` for the
  WhatsApp message.
- **Rule 3:** builders write their keys one by one and never spread inputs; the agency node is
  `@id`, `name`, `alternateName`, `url`, `logo`, `description`, `foundingDate` only; inputs come from
  anon loaders that cannot read contacts or verification data; a unit test passes a phone and email
  as extra fields and checks they never appear. IndexNow carries only slug based URLs.
- **Rule 2:** offer price and availability from the same `trip` and `departures` the page renders; no
  offer with no price or a mandatory cost; no rating or review markup.
- **404 paths:** JSON-LD only after `notFound()` on trip, agency, and destination pages; the admin
  preview and `generateMetadata` build none; e2e checks an unpublished trip's 404.
- **IndexNow sending:** fixed endpoint; key in the POST body only; host and URLs from `siteUrl()`
  (env), never the Host header; production only; `after()` with a 5 second timeout; logs carry status,
  URL count, and error name only. Key file dynamic, 404 without a valid key, `text/plain`, letters,
  digits, and hyphens only, outside the proxy.
- **Never public slugs:** cannot be announced (`guard_trips` refuses publishing a disabled agency's
  trip; `updateTrip` pings only when saved as published).
- **Read back `.select(...)`:** admin session and existing privileges only; data stays on the server;
  `!inner` always matches for an admin.
- **Admin forms:** Zod after `requireAdmin()`; unknown keys dropped; a missing field clears the value;
  a duplicate Arabic name maps to `name_ar_taken`.
- **Rule 10:** `INDEXNOW_KEY` has no `NEXT_PUBLIC_` prefix and is read only in a `server-only` module
  (lint); `schema-dts` 2.1.0 is a pinned dev dependency with `import type` only, no install script,
  and a dev only sub-dependency `schema-dts-lib`.
- **Rules 1, 5, 6, 8, 9:** untouched by the diff.
- **Vendored skills:** four `SKILL.md` files only, overrides in AGENTS.md.

## Fixes (2026-12-06, same branch, not yet committed)

- **Low, casts in `pingTripPages`** fixed: literal select strings type the rows, so the casts are
  gone; `pingTripPages` catches and logs (without the key) anything thrown after the write committed.
  Tested: a throwing ping still returns success.
- **Informational, `sendIndexNow` outside its try** fixed: everything after the production and key
  gate, `siteUrl()` and the request building included, runs inside the try. Tested with a malformed
  `VERCEL_PROJECT_PRODUCTION_URL`: no throw, no fetch, one warning without the key.
- **Low, rule 11 lint gap** fixed: the rule also matches the `dangerouslySetInnerHTML` object key
  (identifier and string forms), `innerHTML` and `outerHTML` writes, and `insertAdjacentHTML`, and
  every lint block (the door overrides included) spreads it and the `INDEXNOW_KEY` rule back in.
  Probed in the payments, email, admin client, and component paths.
- **Low, pgTAP 140 writers** fixed: a tourist login is refused too, and the audit checks pin the
  exact rows after a marker, with old value, new value, `actor_user_id`, and `actor_role`.
- **Informational, Arabic text with no letter or with bidi controls** fixed: Arabic trip fields and
  the Arabic destination name, when set, need a letter (`\p{L}`) and refuse U+202A to U+202E and
  U+2066 to U+2069 (`hasVisibleLetters`); tested. The database constraints stay as they are (null or
  non blank); the admin is the only writer.
- **Informational, repeat status pings** accepted and recorded in architecture.md.
- **Informational, unique violation matching** fixed: `dbErrorCode` searches the message first and the
  details only when the message names no known constraint, so a typed value that contains another
  constraint's name never wins; tested.
- **Informational, public key route** accepted: public by protocol; nothing to change.
