# Slice review: agency self service and unlimited seats (2026-12-11)

Fresh context reviewer (slice-reviewer agent) of `git diff e8e5e9d 10d29d2` (PR #46, merged by the
owner before review; no spec, owner's choice: the owner's decisions of 2026-12-11 were the acceptance
criteria). Fixes: branch `fix/agency-self-service-review`; status at the end.

## Critical

- **Rule 3:** `guard_trips` never applied the contact rule to trip text; agencies now write and
  publish it live at once. Fix: the contact rule on every changed public text field, every caller.

## Major

- **AC-5:** the only refund signal for a departure cancelled with confirmed bookings was the server
  action's best effort email. A Data API cancel sends none; a failed send is silent; the booking then
  completes and its settlement turns payable, after which an admin can no longer cancel it.
- **Docs:** rule 1 text (unlimited trips have no allocation floor), `architecture.md` (the agency is
  no longer limited to five definer functions; `agency_trips` returns drafts), `AGENTS.md`, and the
  progress tracker were not updated.
- **Tests missing:** unlimited switch-off against a concurrent hold; audit rows of an agency's profile
  edit; trip media writes on another agency's trip; agency deletes (own draft, other agency, published);
  disabled agency; the `cancelDeparture` alert path.

## Minor

- The editor shows the raw key when switching unlimited off is refused (`{floor}` dropped).
- The admin departure page shows "Available 100000" for an unlimited trip.
- The admin trips list shows a hidden trip as plain "Unpublished".
- An admin can only hide a published trip, not an unpublished one.
- An agency's deleted draft leaves its files behind (storage policy needs the trip row).
- `unlimitedSeats` defaults to false, so a caller that leaves it out switches unlimited off.
- `removeStaleTripUploads` lists every trip folder of the agency on every upload.
- `cancel-alerts.ts` hard-codes English "the agency" / "an admin".
- New messages write "Leal" literally instead of `{brand}`.
- The cancel success message uses the page's counts, not the action's `confirmedBookings`.
- Itinerary, extra cost, and included item strings have no length limit in the database.
- `src/i18n/request.ts` would throw if `ar.admin` were removed.
- A departure is capped at 500 seats: an unlimited departure that sold more cannot be switched off.

## Acceptance criteria (before fixes)

| AC | Status |
|---|---|
| AC-1 profile text | Met (audit not tested) |
| AC-2 trips | Met, rule 3 broken |
| AC-3 admin hide | Met (list and unpublished hide gaps) |
| AC-4 trip media | Met |
| AC-5 departures, cancel with bookings | Partial |
| AC-6 unlimited seats | Partial |
| AC-7 English and Arabic | Met (no e2e for the new portal pages) |

No regression found in checkout limits, customer pages (no seat counts), holds and late payments, or
the admin panel and portal dashboard.

## Status of fixes (branch `fix/agency-self-service-review`)

- Critical rule 3: fixed (`trips_text_guard`, every caller, changed strings only; pgTAP 176).
- Major AC-5: fixed in the database (see the security review, finding 1).
- Major docs: rule 1 exception recorded in `project-overview.md` §4 and `AGENTS.md` (the owner's
  unlimited seats decision), `architecture.md`, progress tracker, and `AGENTS.md` status updated.
- Major tests: added audit of an agency's profile edit, media on another agency's trip, agency deletes
  (own draft, another agency's, published), disabled agency, cancelled departure handling (pgTAP 176),
  and `deleteTrip` (unit). Still open: a concurrency test of unlimited switch-off against a hold (the
  locking was reviewed as sound) and a unit test of the alert path.
- Minor, fixed: floor in the switch-off message; "Unlimited" on the admin departure page; "Hidden by
  admin" badge in the admin trips list; admin hides an unpublished trip; draft files removed on
  delete; `unlimitedSeats` required; alert detail is a code; `{brand}` in the new messages; success
  message from the returned count; element lengths in the database; `ar.admin` fallback guarded.
- Minor, kept: `removeStaleTripUploads` scans every trip folder (the unused file cap is per agency, so
  an abandoned upload on another trip must be cleared too); departures stay capped at 500 seats, so an
  unlimited departure that sold more cannot be switched off before it leaves.
- E2E on `main` after the merge failed on 4 tests (the admin button now reads "Hide from the site";
  the portal heading "Edit your public profile" matched the region "Public profile"): fixed.
