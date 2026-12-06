# Security review: spec 0012 (tourist accounts, position 14)

**Date**: 2026-12-06
**Reviewer**: `security-reviewer` agent (fresh context, read only, Opus), run on the uncommitted working
tree of `pos/14-tourist-accounts` over `main` 660a0de
**Scope**: migration `20261205192208_tourist_accounts.sql`, `src/lib/tourists/`, `src/lib/auth/`,
`src/lib/bookings/booking-page.ts`, the `/bookings` pages, the email door changes, staff creation
(app and `admin:create`), pgTAP `120`, and the e2e probes
**Fixes**: the same branch (not yet committed), migration edited before its first merge, pgTAP `120`
(97 tests), unit tests in `src/lib/tourists/`, `src/lib/auth/actions.test.ts`, and
`src/lib/observability/pii.test.ts`

## Verdict

The reviewer held the merge on H1 until it was tested and either ruled out or fixed, and asked for M1
and M2 to be fixed or accepted by the owner. H1 is fixed in the database. M1 is fixed in the app, but
it only takes effect once the owner turns on a cloud setting after the merge. M2 is fixed with a global
cap, which the owner asked for on 2026-12-06.

These were checked and found sound:
- row security on all 21 tables;
- the `amr` check in every staff policy and function;
- permissions on the new functions;
- the My bookings match;
- the view-only booking page path;
- the split between tourist and staff sessions;
- the padded answer and the HMAC limit keys;
- escaping in the email door;
- the single doors (rules 4 and 10);
- the purge.

## Findings and what was done

| # | Severity | Finding | Done |
|---|---|---|---|
| H1 | High (Critical if "Confirm email" is off on the cloud) | `private.tourist_email()` trusted whatever email `auth.users` held. A tourist who moved their account to someone else's address with Supabase's `PUT /user` would see that person's bookings and their view links. | **Fixed.** Sign up stores `app_metadata.tourist_email`, which only the secret key can write. The match requires `lower(email)` to still equal it. pgTAP: a moved account gets no email, no rows, and no booking access. A local probe (`tourist-platform.spec.ts`) shows a tourist's own email change stays pending and leaves the email unchanged; the reviewer expected it to apply at once with auto-confirm on. The pin holds either way. **Owner step:** "Confirm email" and "Secure email change" on in the cloud project before the merge. |
| M1 | Medium | AC-17 stopped only the first step. A session from an emailed code could set a password through Supabase (`PUT /user {password}`), sign in with it, and reach the agency portal. Not a regression: `/recover` already allowed this. | **Fixed in the app.** `changeOwnPassword` now sends `current_password`. Supabase Auth's own codes `current_password_invalid` and `current_password_required` (read from the auth server, v2.197) map to the existing wrong-password message. Unit tests cover this. Probed: with the setting off, Supabase accepts and ignores the field, so nothing breaks before the switch. **Owner step after the merge:** turn on "Require current password". Until then the path stays open for agency logins. The spec says so. |
| M2 | Medium | No overall cap on sign-in emails. One address with a Turnstile solver could send about 720 a day, using up the Resend quota or raising the bounce rate. | **Fixed** on the owner's word (2026-12-06), as spec 0012 AC-9b: 20 code requests an hour, then 50 a day, for everyone together (`tsign:global:hour`, `tsign:global:day`), the hour checked first. Over either cap every email gets `busy` and a Sentry error is raised. A Sentry warning comes from the 25th request in a day. Sized so booking emails keep at least half of Resend's free 100 a day. Unit tests cover this. Accepted trade-off: such a bot can keep sign in busy for everyone until the window ends, but booking emails and links still work. |
| L1, L1b | Low | Supabase's public `/otp` endpoint tells anyone whether an address has an account (`signup_disabled` or 200). Its throttle also separates a tourist who just asked for a code from a staff email. | **Accepted, documented.** The spec's invariant now says only our own answer is uniform. Owner option: Auth CAPTCHA (Turnstile) on `/otp`, which the staff login form would also need. |
| L2 | Low | An attacker can block an email from becoming staff by requesting codes for it each day. Each request refreshes the unconfirmed tourist, so the purge never removes it. | **Open: owner decision.** The fix (staff creation deletes an unconfirmed tourist, audited) changes AC-11's behaviour, so it was not built without asking. Workaround: delete that user in the Supabase dashboard. |
| L3 | Low | pgTAP test 91 counted every purge audit row ever written, so it failed on a database where the purge had already run. | **Fixed** (also slice review M1): it counts only this transaction's row. |
| L4 | Low | Supabase's own login links put `access_token` and `refresh_token` after `#`, and the scrubber stripped only the query. | **Fixed.** `stripSensitiveParams` and `hasSensitiveParams` also strip the sensitive keys from a fragment written as parameters. A plain `#section` is kept. Unit tests cover this. |
| L5 | Low | Calling Supabase's `/otp` for a tourist replaces our code each time, so their codes can be kept dead and their inbox flooded. | **Accepted, documented.** Same owner options as L1: Auth CAPTCHA or a Send Email hook. |
| I1 | Info | Login CSRF through the link page: a victim can be signed in as the attacker's tourist account. | **Accepted.** Checkout reads nothing from a tourist session. |
| I2 | Info | If the purge deleted a tourist between our checks and `generateLink`, Supabase made a plain user for the email, blocking it for good. | **Fixed.** A plain user returned by `generateLink` that is unconfirmed, never signed in, and created within a minute is deleted. Older or confirmed users are left alone. Unit tests cover this. |

## Missing guardrails the reviewer listed

- No test covered an email change (H1) or a password set from a code session (M1).
  - H1 now has pgTAP cases and a local probe.
  - M1 has unit tests for what the app sends. No probe yet: the local CLI (2.118) has no
    `config.toml` key for "Require current password", so the refusal can only be seen on the cloud
    project.
- AC-0 was proved locally only. The cloud settings may differ.
- Purge failures are silent: check `cron.job_run_details` after the first 00:41 UTC run.
- PR previews share the production Auth project. Test tourists made from previews need deleting at G3
  (AC-16; `context/build-plan.md` G3).

## Cloud prerequisites (owner)

Before the merge (the migration goes live with it):
1. Email provider on, with "Confirm email" on and "Secure email change" on.
2. Sign up off. Anonymous sign-ins off. No OAuth or SSO providers. No custom access token hook.
3. Email OTP length 8 and expiry 600 seconds. Without this, every code request fails quietly: the
   visitor is told a code was sent, but no email goes out.
4. Token verification limit left at its default. Site URL set to the production origin.
5. Resend: plan quota checked (the M2 cap is sized for the free plan's 100 a day), and click tracking off for the sending domain, because the links
   carry one-time and view tokens.
6. `APP_HMAC_SECRET` and the Turnstile keys set for Production and Preview. No new variables.

After the merge:
7. "Require current password" on (M1).
8. After the first 00:41 UTC run: `cron.job_run_details` shows `purge-unconfirmed-tourists`
   succeeded, and its audit row exists.
