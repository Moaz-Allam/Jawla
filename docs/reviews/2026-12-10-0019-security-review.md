# Security review: spec 0019 (customer feedback round, cancellation requests, saved details)

**Date**: 2026-12-10
**Reviewer**: `security-reviewer` agent (fresh context, adversarial, read only, Opus), run on
`feat/customer-requests-0019` at 8ae9309 (PR #40) over `main` eff21b5
**Read**: `AGENTS.md`, `context/project-overview.md` §4, spec 0019, migration
`20261210105205_customer_requests.sql` and the earlier migrations it relies on (`admin_operations`,
`checkout_holds`, `tourist_accounts`), pgTAP `150_customer_requests` and `005_api_functions`, every
changed `src/` file
**Commands (read only)**: none beyond reading; no e2e, Docker, or database commands
**Fixes**: the same branch, commit after 8ae9309; pgTAP 1,374 pass, unit tests pass, e2e on GitHub
Actions

## Verdict

No rule that never bends is broken by a confirmed exploit. One medium finding (the tourist's reason
reached the permanent audit log through the admin cancel), several low ones, and guardrails. All are
fixed in this branch except where noted.

## Findings and what was done

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Medium | The admin page prefilled the cancel panel's reason with the tourist's words; the booking's `cancellation_reason` is copied into the audit log by `bookings_audit`, so health details or contact data would stay forever (rule 3), against the migration's own "no reason text in the audit log" | Fixed: the panel's reason starts as a neutral line ("The tourist's cancellation request (see Cancellation requests above)."); e2e checks the booking's audit entries hold the neutral line and never the reason; pgTAP confirms with the neutral reason and checks no entry contains the request text |
| 2 | Low | `api.request_my_cancellation` was granted to `authenticated`, so a signed in tourist could file a request straight through PostgREST without the team alert or the event (AC-15) | Fixed: replaced with `api.request_cancellation_by_account(user id, reference, reason)`, service role only; the action reads the user from the verified claims (`touristUserId`) after `touristBookingAccess`, and the function checks `private.tourist_email_of(user)` against the booking's lead email again. pgTAP pins the grants |
| 3 | Low | A decline and a cancel at the same moment could leave a declined request on a customer cancelled booking | Fixed: the decline locks the booking first (the admin cancel's lock order), so the second of the two sees the first. The remaining case (an admin cancels for the tourist after a decline) is a deliberate later decision, not a race |
| 4 | Low | `not_allowed` and `forbidden` were raised with SQLSTATE 42501, which `dbErrorCode` never maps, so the tourist saw "unavailable" | Fixed: `not_allowed` is an ordinary refusal (P0001) and maps; `forbidden` stays 42501 like every admin function and is no longer in the guard codes (the actions refuse non admins first) |
| 5 | Medium (guardrail) | Anyone holding a forwarded link can ask to cancel, and the admin could not tell the payer from someone else | Partly fixed: `via` now separates `link` (the email link) from `browser` (the checkout cookie of the browser that booked) and `account`; a `link` request's admin card warns that a forwarded link can ask and to contact the lead traveler if anything looks off. **Open for the owner**: an email to the booking's address when a link request arrives ("if this wasn't you...") is a new tourist email, left out of this version by the spec |
| 6 | Low (guardrail) | An open request never closed once the trip took place | Fixed: the trigger also closes it (CLOSED) when the operations job completes the booking; pgTAP runs the job |
| 7 | Low (guardrail) | A payout could be processed while a request was open | Fixed: the settlements page marks bookings with an open request ("answer it before paying out") |
| 8 | Low (guardrail) | The decline note hint said only the tourist sees it | Fixed: "Anyone with the booking link sees it on the booking page: leave out names and contact details." |
| 9 | Low (guardrail) | Reasons and notes accepted control characters and bidi overrides | Fixed: `private.has_hidden_characters` (built with `chr()`, so the migration holds no invisible character) in the table checks and the writers, the same set in TypeScript (`HIDDEN_TEXT`); line breaks normalized to LF and tabs to spaces before the length check; pgTAP and unit tests cover both |

## Checked and sound (reviewer)

`tourist_details` (RLS on, no grants, reached only through the two definer functions, deleted with the
account); `cancellation_requests` read policy (admins only, aal2); function privileges pinned in
`005_api_functions`; no IDOR on either path (the token path writes only the booking the token opened,
the account path is decided in Postgres by the proved email); no confused deputy; the limits under
races (booking row lock plus the unique index); rule 8 (no request changes a booking, payment, or
settlement); rule 7 (each request and decline audited in its transaction); enumeration (no token is a
plain not found, a bad token counted); no personal data in the alert, the event, or logs; the account
email override; the booking page loader reads only status, time, and the decline note; rule 11 (no raw
HTML); rules 4 and 10; CSRF (server action origin check, SameSite=lax); seat counts removed in the UI
only (holds still check in the database); the G3 and showcase scripts cover the new tables.
