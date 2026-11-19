# Position 07 slice review: agency portal (spec 0007)

**Verdict: Approve, after a small fix-up.** Nothing blocks the merge and no §4 rule is broken. Minors 1 to 4 are cheap and worth doing on this branch; the rest can follow. Deploy order: migration `agency_portal` on the cloud project before merging (PR previews share the production database).

**Reviewer**: project agent `slice-reviewer` (Claude Opus 5.5), fresh context, read only. Reviewed branch `pos/07-agency-portal`, commit `2c01474`, against `main` (`03c2966`) and `docs/specs/0007-agency-portal/index.md`. Code and tests read; nothing run.

## Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | Five pages; `requireStaffPage("portal")` in `layout.tsx` and every page; noindex and `StaffPrivacy` from `(staff)/layout.tsx`; dynamic through session cookies; `portal/not-found.tsx` (e2e checks 404, heading, nav); admin goes to `/admin`. See Nit 11 |
| AC-2 | Met | One header (logo, "Agency portal", agency name with `name_ar` on Arabic pages, language switch, Change password, Sign out); `PortalNav` with `aria-current`, scrolls inside itself; e2e checks `aria-current` |
| AC-3 | Met | Next 5 departures (order departs_at, title, id) and 5 bookings from `recent` (never contacts); separate empty states; no money; "Egypt time" in the column label |
| AC-4 | Met | `agency_trips`; per person or per adult plus the child line; next date or "No upcoming dates"; "View on site" only when published; empty text |
| AC-5 | Met (Minor 1) | 404 unless a valid uuid among `agency_trips`; upcoming and past views, 25 per page, 307 past the last page; bookings link or plain "0 bookings"; Cancelled or Departed label |
| AC-6 | Met | Steps of 1 between 0 and 500, no floor limit, hint, state per departure; action Zod then RPC; unchanged value writes nothing; audit names agency user and role (pgTAP); e2e brief test 6 |
| AC-7 | Met | Refusal codes in order; floor numbers read under the lock; revalidate plus `router.refresh()`; typed value kept; departed, cancelled, not found kept in `SeatEditorNotices`; access codes with a sign in link; unexpected errors alert with only the code |
| AC-8 | Met (Nit 9) | Only bookings ever confirmed; plain GET form; invalid or foreign filters dropped; malformed `ref` is no match; ordering; empty states and Clear filters |
| AC-9 | Met (Minor 3) | 168 hour window and status rule in SQL; traveler position 1; cells masked, phone `dir="ltr"`; note once under the table; email, nationality, payments not returned |
| AC-10 | Met | `agency_profile` never returns `notes`; select policy admin only (pgTAP `070`, `020`); read only cards with "Not set"; logo through `AgencyLogo`; login form moved here |
| AC-11 | Partly proven (Minor 2) | Scoping and grants; admin, temporary password, disabled agency get no rows; the write's `not_found` proven for the admin only; no direct table reads |
| AC-12 | Met | Guard agency path equivalent to the spec's wording; rest of the guard unchanged from 0003 (compared line by line); pgTAP guard section; `030` label renamed |
| AC-13 | Met (Minor 4) | `071` races cut against hold and late confirmation, both orders, proven by lock waits |
| AC-14 | Met (Minors 1, 5) | Logical classes; 14px minimum; Western digits; ICU plurals with all six Arabic forms; cards below 640px; e2e checks no sideways scroll at 390px in EN and AR |
| AC-15 | Met | `e2e/portal.spec.ts`: confirmed booking and live hold, brief tests 5 and 6, booking with contact, admin redirect, EN and AR |
| AC-16 | Met | No analytics calls; `ref` in `SENSITIVE_PARAMS` (shared by Sentry, PostHog, Vercel); no `{ get: true }`; unit test |

## Rule by rule

Rules 1, 2, 3, 7, 10, 11 upheld (database locking and recheck, counts from `departure_seat_counts`, definer functions scoped to `my_agency_id()` and contacts admin only, the existing audit trigger in the same transaction, session client only, escaped text). Rules 4, 5, 6, 8, 9 not touched (`071` also shows a late payment after a cut is not confirmed). The only new write is `agency_set_departure_seats` plus the guard's narrow branch; nothing inherited. No scope beyond the spec.

## Findings

### Blocker
None.

### Major
None.

### Minor
1. **On phones the trip page's departure date loses its "Egypt time" label** (`trips/[id]/page.tsx`, title cell has no `data-label`, header is `sr-only` below 640px). Fix: an "Egypt time" suffix in the title cell.
2. **AC-11's "`not_found` from the write" is proven only for the admin.** Add the write for the temporary password and disabled logins, and a guard check for them.
3. **The 168 hour window test is loose** (fixtures at 24h and 192h). Add departures at 167 and 169 hours.
4. **The late confirmation race does not check the refund** (`isnt(..., 'confirmed')` would pass on an error). Assert the outcome, a `seats_unavailable` refund, and the booking status.
5. **The dashboard's trip link is under 44px tall on phones.** Add `inline-flex min-h-11 items-center`.
6. **`PortalPagination` near-duplicates `ListingPagination`.** Reuse one, or record why both exist.
7. **The progress tracker still says the contact rule hardening gates 07**, contradicting the new decision row, and drops the "`081` racer as admin" item silently. The decision itself is sound (07's profile is read only; the gate's premise does not hold). Fix the line, keep the `081` item, tell the owner.

### Nit
8. Ordering ties are not tested (two departures at the same time on different trips, two bookings confirmed at the same moment).
9. A reference search looks only in the selected `when` view, so a past booking's reference on the default Upcoming view finds nothing. Follows the spec; ask the owner whether `ref` should ignore `when` and `trip` like `departure`.
10. The single markup cards: sound (no duplicate editor). `display:block` on table elements can drop table semantics in some screen readers; explicit `role` attributes would keep them.
11. Unknown portal addresses (`/portal/xyz`) get the site wide 404, not the portal frame. A `portal/[...rest]/page.tsx` calling `notFound()` fixes it.
12. Arabic Western digits rely on a convention nothing enforces; a vitest that fails on `#` or a printed plural argument in `portal.*` Arabic messages.
13. `hasBookingFilters` computed twice on the bookings page.

## Checked and fine

Guard copy matches 0003 apart from the agency block; `caller_kind()` is `user` inside the definer function for the agency; `#variable_conflict use_column` is safe (every column qualified); no new deadlock path; paging capped (`parseListingPage`), page 1 never redirects, `redirect()` gives 307; after a save the editor state survives the refresh (rows keyed by id); no app code reads `agency_contacts` directly; EN and AR portal keys match.

## Verification gaps

Nothing run by the reviewer. 360, 430, 640 to 1023px checked by hand only. No test of the 307 status or target. No e2e for the past view, the departed, cancelled, or not found refusals (`SeatEditorNotices`), or the access messages. No UI test of "Not shown" for a booking cancelled after confirming. No end to end check of a real PostHog or Sentry event from `?ref=`.

## Resolution (2026-11-19, author)

- Minor 1: fixed, the title cell shows "(Egypt time)".
- Minor 2: fixed, pgTAP `070` asserts `not_found` and the guard's `42501` for the temporary password and disabled logins.
- Minor 3: fixed, `070` adds confirmed bookings on departures 167 hours (contacts shown) and 169 hours (contacts null) ago.
- Minor 4: fixed, `071` asserts `refund_needed`, the booking `ADMIN_CANCELLED`, and a `seats_unavailable` refund; it also adds a cut racing a payment on a live hold (security review).
- Minor 5: fixed.
- Minor 6: kept apart on purpose, reason recorded in the `PortalPagination` registry row.
- Minor 7: fixed in the tracker; the `081` admin racer stays open without a gate; the owner is told in the PR.
- Nit 11: fixed (`portal/[...rest]/page.tsx`). Nit 12: fixed (`src/lib/portal/messages.test.ts`).
- Nit 9: question for the owner. Nits 8, 10, 13 and the verification gaps: follow up.
