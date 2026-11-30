# Gate G2 second independent slice review (2026-11-30)

Fresh context `slice-reviewer` (Opus), read only, did not write the code. Scope: the G2 row of
`context/build-plan.md`: **brief §43 tests 5 to 10**, and the merged **agency portal** (spec 0007),
**admin cancel and refunds** (spec 0009, spec 0004 slice 05), and **booking access** (rule 9) against
their specs and every rule in `context/project-overview.md` §4. The admin two step login has its own
reviews (`2026-11-30-g2-two-step-*`). Owner decision 2026-11-30: tests 7 to 9 count through an admin
cancelling on the tourist's or the agency's behalf; tourist self service cancellation (position 10)
is after launch.

**Checkout:** `pos/g2-gate` at `45cabf9` (`main` plus the new `e2e/brief-cancellations.spec.ts` and
`departWithin`). Nothing was run; claims for tests 5, 6, 7, and 10 rest on code reading and earlier
green CI.

**Read:** `AGENTS.md`, `context/project-overview.md` §4, `context/build-plan.md` (G2, 12),
`context/progress-tracker.md` (G2), brief §43, spec 0009, earlier reviews (pos-07 slice and security,
pos-11, G1 security, pos-05 payment). E2E: `brief-cancellations`, `admin-operations`, `portal`,
`compare`, `support/{db,payments,trips,staff}.ts`, `playwright.config.ts`. App: `messages/en.json`,
the admin booking page, `cancel-panel.tsx`, `booking-money.tsx`, `departures-panel.tsx`, the tourist
booking page, `src/lib/admin/operations-actions.ts`, `src/lib/bookings/{booking-page,tokens,actions,recheck}.ts`,
`src/lib/portal/actions.ts`, `seat-editor.tsx`, `src/config/platform.ts`. Database: `admin_operations`,
`payments` (parts), `departures`, `staff_auth` (`caller_kind`), pgTAP `100_admin_operations`.

**Verdict:** no critical or major finding. Nothing in the merged portal, admin cancel, refund, or
booking access code breaks a §4 rule. Findings are weak test assertions, test gaps, and gate
housekeeping. Recommendation: fix R1 and R2, then a green CI run with tests 8 and 9; close or waive R8
before G2 is recorded as passed.

## Brief §43 tests

| Test | Verdict | Evidence |
|---|---|---|
| 5 | Proved | `e2e/portal.spec.ts` "an agency sees live seats, is refused below the floor, adds 5 seats, and sees its booking (… brief tests 5 and 6)": the refusal shows the server's floor (`seat-editor.tsx`, `portal/actions.ts`); Arabic test; pgTAP `070_agency_portal` "seats below confirmed + held are refused (brief test 5)", race `071_agency_seats_race` |
| 6 | Proved | Same journey: 10 + 5 = 15, available 7 → 12, and a fresh visitor sees "12 seats available" on one load (the trip page renders per request) |
| 7 | Proved (admin for the tourist) | `e2e/admin-operations.spec.ts` "an admin finds, notes, and cancels a booking with a refund, …": full refund, Refunded only after the fake webhook, seats back, settlement held, email; pgTAP 100 b2 |
| 8 | Partly at review time: well designed, not yet run, R1 and R2 weakened it | `e2e/brief-cancellations.spec.ts` "brief test 8: …"; real proof is the database derived "No refund applies…" on the tourist page and in the email, and no refund audit; pgTAP 100 b3 |
| 9 | Partly at review time: not yet run | `e2e/brief-cancellations.spec.ts` "brief test 9: …"; pgTAP 100 b5 departed 10 days out only (R4) |
| 10 | Proved, small gaps (R6) | `e2e/compare.spec.ts` "a tourist picks trips, … (brief test 10)": 3 columns at 390px, no page overflow, third column reachable; Arabic test |

## Findings

**R1 (minor; fix before merge: yes).** `brief-cancellations.spec.ts` 52 and 101:
`toContainText("Eligible")` cannot fail: the Settlement panel always shows "Eligible from {date}", so
test 8's "the agency is still owed" was unchecked. Fix: check the badge (`getByText("Eligible", {
exact: true })`) and `not.toContainText("Not eligible yet")`.

**R2 (minor; fix before merge: yes).** `brief-cancellations.spec.ts` 99 to 100: `not.toContainText(
/Refund requested/i)` cannot fail (the panel shows "Refund pending" or "Refunded"), and "the payment
stays Paid" was not checked. Fix: the money panel contains "Paid, " and not "Refund pending"; no
payment refund audit rows.

**R3 (minor; fix before merge: no).** `departWithin`: `alter table … disable trigger` holds SHARE ROW
EXCLUSIVE on three tables until commit while the suite runs fully parallel: other workers' booking
writes wait, small deadlock window. Correctness fine. Fix: `set local session_replication_role =
replica` as pgTAP's `move_departure` does.

**R4 (minor; fix before merge: no).** pgTAP 100: every agency cancel case departs 10 days out, so
"agency cancels inside 24 hours → 100 %" is covered by the e2e only, and b5 checks status and percent
but not the refund row or payment. Fix: move a case to now + 12 hours, cancel as agency, assert one
`booking_cancelled` refund of 150000, payment `REFUND_PENDING`, settlement `HELD` "Booking refunded".

**R5 (minor; fix before merge: no).** Spec 0009 lists "exactly at the line (0 %)" as critical; only
the TypeScript rule tests it (`operations.test.ts`). The database rule that decides
(`admin_operations.sql` 1191, `v_now < departs_at - …`) has no boundary test. Fix: an immutable
`private.refund_percent(...)` tested at line −1 ms, at the line, +1 ms.

**R6 (minor; fix before merge: no).** `compare.spec.ts`: only the Arabic test checks that row labels
stay put while scrolling; no touch swipe; seeded covers are broken images. Fix: the sticky label check
in the English test too.

**R7 (note).** `departWithin`'s comment said the audit triggers still record it: only true for the
departure (`bookings_audit` tracks status and reason, `settlements_audit` not `eligible_at`), and the
departure move leaves a `departure.updated` entry. Fix the comment.

**R8 (note, gate).** `build-plan.md` row 12 says spec 0010's AC-7 live PostHog check (after S9) comes
before G2; the tracker shows it open. Do not record G2 as passed until it is done or the owner waives
it.

**R9 (note, rule 9).** G1 left token expiry and revocation to position 10, now after launch; tokens
never expire (nothing bumps `token_version`). Failed cookie checks are not rate limited (only link
checks are). Not exploitable with 256 bit tokens. Fix: owner accepts it for launch, or spec 0012
takes it on. (Same as security review S3, S4.)

**R10 (note, `departWithin` honesty).** Honest: departure, booking snapshot, and settlement due time
move together, then the job runs; the percent comes from the database (`clock_timestamp()` against the
booking's `departs_at`), so the tests cannot pass for the wrong reason. The only unreal state is
`created_at`/`paid_at` inside the sales cutoff, which nothing reads. No timing, Cairo date, or worker
flake beyond R3. Selectors and strings match the admin page (`en.json` cancel strings, departures
panel columns) and the tourist page.

## Disposition (2026-11-30, on `pos/g2-gate`)

| ID | Fix before merge | Done |
|---|---|---|
| R1 | yes | Fixed: `expectSettlementDue` checks the exact badge and refuses "Not eligible yet" |
| R2 | yes | Fixed: the money panel shows "Paid, ", no "Refund pending" or "Refunded"; no `refund.` or `payment.refund` audit rows |
| R3 | no | Fixed: replica mode, no DDL locks (also security review L1) |
| R4 | no | Fixed: pgTAP 100 b5 now cancels as agency at now + 12 hours and asserts refund, payment, settlement (plan 112) |
| R5 | no | Follow-up (tracker); needs a migration |
| R6 | no | Fixed: English sticky label check at the left edge |
| R7 | no | Fixed: comment rewritten |
| R8 | no | Open for the owner: AC-7 after S9, or waive it for G2 |
| R9 | no | Owner acceptance for launch (tracker), with security S3 and S4 |
| R10 | no | No action |
