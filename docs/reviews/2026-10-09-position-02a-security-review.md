# Security review: position 02a (spec 0003)

*2026-10-09 · `security-reviewer` on Sonnet (fresh context, read only; the code was written on Opus) · branch `pos/02a-trips`, before the first commit*

Threat model: an attacker holding the publishable key (it ships in the browser) calling Supabase REST,
Storage, and Auth directly; possibly signed in as an agency user, an admin still on a temporary
password, or a disabled user with a stale token; plus a careless or malicious admin typing content.

Verdict at review time: **fix then merge.** Nothing Critical or High.

## Findings and resolution

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Medium | `addTripMedia` removed the named files on any insert error. Replaying a registered path failed on the unique key, and the cleanup then deleted the live file of a published trip's photo (bypassing `last_photo`, no audit entry). Two videos could also share one poster file | **Fixed.** Cleanup removes only files no media row references; `trip_media_storage_path_key` and the new unique `poster_path` map to `already_added`. Unit test `media-actions.test.ts` (replayed path keeps the file); pgTAP `021` (two videos never share a poster) |
| 2 | Low | Element shapes inside `extra_costs` and `itinerary` were checked only by Zod. A direct API write could store `"mandatory": "true"` without an amount (dodging rule 2) or a `null` element that crashed the public page | **Fixed.** Check constraints `trips_extra_costs_elements` (object, text label, boolean flag, person or booking) and `trips_itinerary_elements` (object, text title, typed optional fields); `content.ts` compares `mandatory === true`. pgTAP `021` covers the three cases |
| 3 | Low | Storage write policies were not path scoped, and the update right let an admin overwrite a registered file after its type and size were checked | **Fixed (owner decision 2026-10-09).** Inserts only into `trips/<uuid>/` or `agencies/<uuid>/`; the update policy is gone (no replace). Spec AC-15 and the security model amended. pgTAP `020` covers both |
| 4 | Low | `agency_contacts.notes` is readable by the agency's own login through REST | **Deferred to 02b.** Contacts (notes included) are visible to the agency by AC-19; 02b's admin form will label the field "visible to the agency", or the owner moves internal remarks elsewhere |
| 5 | Low | Uploaded bytes are not verified (the guards trust the declared type); videos keep their own metadata (for example location) | **Recorded.** Photos are re-encoded in the browser; videos are documented in `context/architecture.md` (admins export clean H.264). Check `nosniff` on the cloud Storage domain at G1 |
| 6 | Guardrail | No anti framing headers: admin publish and delete buttons were clickjackable | **Fixed.** `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every route (`next.config.ts`). Full CSP (with `img-src` and `media-src`) on the G1 agenda |
| 7 | Guardrail | Edits to inclusions, itinerary, pickup, summary, and description of a published trip are not audited | **G1 agenda (owner).** Spec consistent (AC-16 lists the audited fields); widening the list is a spec change |
| 8 | Guardrail | The public trip page is uncached and unthrottled (every request runs one query) | **G1 agenda.** Accepted for the pilot; caching with revalidation on publish, or edge rate limiting, before launch traffic |
| 9 | Likely | `moveTripMedia` renumbers row by row (two admins can deadlock); `max(position)+1` on a `smallint` could overflow if a position is set huge through REST | **Partly fixed.** Positions are capped at 1000 (check constraint, pgTAP `021`). Deadlock between two admins moving media in one trip recorded for G1 |
| 10 | Likely | `on conflict do nothing` keeps the settings of a pre existing cloud `media` bucket | **Checked.** The cloud project has no `media` bucket (2026-10-09), so the migration creates it with the intended limits |
| 11 | Note | A trailing secret file pattern in `.gitignore` re-ignored `.env.example` | **Fixed.** Line removed (`git check-ignore` now resolves to the `!.env.example` rule) |
| 12 | Note | pgTAP `013` failed once on a cold first run (`function is(...) does not exist`), then passed | **Recorded.** Not reproduced in four later runs; watch CI |
| 13 | Note | Untracked `.codegraph/daemon.pid` was not ignored | **Fixed.** Ignored in `.gitignore` |
| 14 | Note | The generic audit `status` rule requires state names of letters and underscores | **Fixed.** Rule added to `context/code-standards.md` |

## Checked and sound

Anon has no `created_by`, `disabled_reason`, contacts, write, or truncate right; `select=*` is
refused. Storage refuses anon, agency users, temporary password admins, and disabled admins.
`last_photo` holds. The public client sends no session, hidden and unknown slugs share one 404 path,
no `dangerouslySetInnerHTML` exists, the image proxy allows one host and one path only, every action
runs `requireAdmin` first, and the admin preview is admin only, `noindex`, and sends no event.
