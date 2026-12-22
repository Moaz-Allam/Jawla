# 0028. Agency payout details

**Date**: 2026-12-22
**Status**: In Progress (owner, voice call 2026-12-22: "It's a required step to add an Instapay number
or a Vodafone Cash or like a wallet number or anything that we can pay for them. And settlements.")
**Branch**: `claude/agency-payout-details`
**Amends**: [spec 0007](0007-agency-portal/index.md) (portal sections), [spec 0009](0009-admin-operations/index.md)
(settlement pages), [spec 0023](0023-staff-sign-in-security.md) (one more security notice)

## Summary

Settlements say how much Leal owes an agency, never where to send it. Each agency now gives its payout
details in the portal, as a required step: InstaPay, Vodafone Cash, another mobile wallet, or a bank
account (IBAN), plus the name on the account. Admins see them where they settle. Rule 6 stands:
nothing moves money; an admin pays by hand and records it.

A swapped payout number is how settlement money gets stolen, so a save asks for the login's password
again, no earlier details are ever overwritten, and a change is announced to the login and the team.

## Acceptance criteria

- **AC-1 (required step)**: until an agency has payout details, every portal page but Bookings leads to
  `/portal/payout`. Bookings stays open (travelers may be on their way) with a notice that links to the
  step. A failed read never locks the portal. Existing agencies meet the step on their next visit.
- **AC-2 (database)**: without details an agency login cannot publish a trip or add a date
  (`payout_details_required`). Trips already live stay live and editable; admins are not held.
- **AC-3 (what is accepted)**: InstaPay: an address ending in `@instapay` or an Egyptian mobile number.
  Vodafone Cash and other wallets: an Egyptian mobile number (any network prefix, numbers move between
  networks). Bank: an Egyptian IBAN with its check digits. Another wallet and a bank are named. Arabic
  digits, spaces, dashes, and +20 are accepted and cleaned. The number is typed twice.
- **AC-4 (saving)**: `savePayoutDetails` checks the password (`verifyPassword`), then calls
  `api.save_agency_payout_details` with the secret key; `authenticated` has no grant on it, so a session
  alone cannot change where money goes. The same details again write nothing.
- **AC-5 (history and audit)**: `agency_payout_details` is append only; the newest row is in use. Audit
  entries `agency_payout.created` and `agency_payout.changed` name who, the method, and the last 4
  characters, never the full number.
- **AC-6 (who sees it)**: `api.payout_details()`: an agency its own details in use; an admin (aal2) every
  agency's, and one agency's earlier ones. Never public, never logged, masked from session recordings.
- **AC-7 (admin)**: the settlements list shows it under each agency's name, or with one agency
  picked once in a "Pay <agency> here" card; a booking's settlement shows it above its buttons; the agency page shows it with
  earlier details. Missing details say so. Replaced details carry "Changed <date>. Check with the agency
  before you pay." for 14 days (`platform.payoutChangeWarningDays`).
- **AC-8 (notices)**: each save emails the login (staff notice budget, spec 0023 AC-12); a replacement
  also emails the team, without the number.
- **AC-9**: English and Arabic, at 390px without sideways page scroll.

## Decisions

- Settling is not refused while details are missing: an admin may have paid in person.
- An agency has one way to be paid at a time. Admins cannot edit an agency's details.
- Checking that an account belongs to the agency stays manual: compare the name InstaPay or the wallet
  shows before sending.

## Tests

pgTAP `190_agency_payout_details`; unit `src/lib/payouts/*.test.ts`; e2e `e2e/payout.spec.ts`.
