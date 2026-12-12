# Security review: agency self service and unlimited seats (2026-12-11)

Fresh context reviewer (security-reviewer agent), after the merge of PR #46 (owner chose to merge
before review). Reviewed `git diff e8e5e9d 7d8cae1` (the PR's tip). Fixes: branch
`fix/agency-self-service-review`; status of each finding is at the end.

## Confirmed

1. **High: a departure cancelled with confirmed bookings can go unnoticed.** The team alert is sent
   only by the `cancelDeparture` server action after the commit. An agency can cancel through the
   Data API directly (`PATCH /rest/v1/departures`), and a Resend failure or a crash after the commit
   is also silent. The bookings stay CONFIRMED, `private.operations_tick` completes them at departure
   + 24 hours, their settlements turn ELIGIBLE, and `admin_cancel_booking` then refuses (past the 24
   hour window): the tourist paid for a trip that never ran and the agency shows as payable.
   Fix: in the database, never complete bookings or open settlements on a cancelled departure, let
   admin cancel and refund them whenever, and list them on the admin dashboard.
2. **High: trip text has no contact rule.** `guard_trips` never calls `private.contact_in_text`;
   agencies can now publish phone numbers, emails, and web addresses in trip text, live at once
   (rule 3). Fix: apply the contact rule to every public trip text field in `guard_trips`.
3. **Medium: storage can fill without a limit.** `deleteTrip` deletes the row, then removes the folder
   with the agency's session, but the storage policies no longer see the folder: the files are
   orphaned and stop counting toward the 4 unused file cap. Nothing caps the number of drafts.
   Fix: remove the folder with the server's storage door once the agency's own delete succeeded; cap
   draft trips per agency.

## Likely (low)

- The 4 unused files cap is a count without a lock: concurrent uploads can pass it.
- IndexNow is pinged on every status call and every save of a published trip, now callable by
  agencies in a loop.
- `alertConfirmedBookingsOfCancelledDeparture` returns 0 on failure (no UI reads it).

## Missing guardrails

- A verified agency can rename itself and keep the mark (owner decision); no admin is told.
- An admin cannot hide a draft (draft to unpublished is not a valid move); they can delete it or
  disable the agency.
- Unregistered uploads stay public until the agency's next upload; no scheduled sweep.
- No rate limit on agency writes (`createTrip`, `createDepartures`, `setTripStatus`).
- No pgTAP for: an agency cancelling a departure with confirmed bookings through the Data API; an
  agency deleting a draft with files; unlimited switch-off against a hold.

## Checked and sound

Disabled agency and temporary password logins get nothing (`my_agency_id()` is null); the agencies
guard's column allow list keeps `verified_at`, disabled state, and slug admin only; no new access to
verification records; the trips, trip media, departures, and storage guards and policies hold the
agency to its own rows; unlimited seats keep rule 1 (locks and recounts, no interleaving found that
oversells a capped departure); API functions keep their filters; server actions check the agency id;
the service role is used only after the agency's own update returned the row; no new tourist PII to
agencies; audit covers the new columns; content is escaped.

## Status of fixes (branch `fix/agency-self-service-review`)

| Finding | Status |
|---|---|
| 1 cancelled departure strands a tourist | Fixed in the database (`agency_self_service_fixes`): `operations_tick` never completes a confirmed booking on a cancelled departure nor makes its settlement eligible; `settlements_refund_review_guard` refuses processing or settling one (`refund_review_pending`); `admin_cancel_booking` and the bookings guard allow the admin cancel at any time once the departure was cancelled; `api.admin_bookings_on_cancelled_departures` feeds a list on the admin bookings page, whatever happened to the email. pgTAP 176 |
| 2 trip text without the contact rule | Fixed: `trips_text_guard` applies `private.contact_in_text` to every new or changed public string (each list item on its own), every caller, plus element lengths. The editor shows the database's `contact_in_text` message. pgTAP 176 |
| 3 storage fill | Fixed: `deleteTrip` removes an agency's draft folder through the server's storage door after the agency's own delete returned the row (unit test `delete-trip.test.ts`); 20 drafts per agency, serialized per agency. The unused file count still joins existing trips (no orphans now arise) |
| 4 unused files cap race | Accepted for the pilot (same pattern as spec 0014) |
| IndexNow spam | Status changes ping only when the status changed; a save of a published trip still pings (a real edit) |
| Alert count 0 on failure | Accepted: the admin bookings list is the durable record; the success message only drops its refund note |
| Rename of a verified agency | Open (owner decision: mark stays, audited) |
| Admin cannot hide a draft | Admins hide unpublished trips now too; a draft is deleted by an admin or the agency is disabled |
| Unused uploads stay public, no sweep | Open |
| No rate limit on agency writes | Open (drafts capped) |
