# 0017. Launch: brief scenarios on a real phone, gate G3 cutover, freeze

**Date**: 2026-12-06
**Status**: In Progress (position 13 and gate G3; launch date 2026-12-06, owner 2026-12-05; the
owner answered the open questions 2026-12-06)

## Summary

Every feature the brief asks for is merged, and all 10 brief §43 scenarios already pass as automated
tests (G1 and G2 evidence in `context/progress-tracker.md`). Position 13 turns that into a launch:

1. **Before G3, in XPay test mode:** the owner runs the 10 scenarios on production with a real phone,
   from a written script, and the last code fixes merge.
2. **Gate G3 (the cutover):** production switches from test data and XPay test mode to real data and
   live payments. The current Supabase project stays the one production database (no staging), and
   Vercel stays on Hobby (owner 2026-12-06).
3. **Launch:** one real tourist journey with a real EGP payment (brief §44), monitoring on, and a
   freeze: after launch, only fixes, each through a PR with CI.

Nothing here adds a feature. The code in this position is the console fix (below), the launch
checklist (`docs/launch-checklist.md`), and the one-off G3 scripts (`scripts/g3/`).

## Owner decisions already made

- Launch date 2026-12-06 (2026-12-05).
- ~~Paid plans at G3 (2026-10-07)~~ and ~~a `jawla-staging` project for previews~~: replaced on
  2026-12-06, see below.
- The console fix (Sentry `beforeSendSpan`, Zod `jitless`) ships in this position's PR (2026-12-06).
- **2026-12-06, answers to this spec's questions:**
  - **Wipe:** a full reset of the data that keeps only the admin login and everything that belongs to
    it (staff row, authenticator, sessions, its own log entries); every other user goes, agency logins
    and tourist accounts included. This replaces the 2026-11-30 decision to keep tourist accounts
    (all of them are test accounts). Built as the reviewed scripts `scripts/g3/1-count.sql` and
    `scripts/g3/2-wipe.sql`, because a reset to the migrations would also remove the admin.
  - **Nothing on production is real yet:** everything is wiped.
  - **The real payment:** the owner's own card, refunded right after through an agency cancel.
  - **Launch today regardless:** the site goes live on 2026-12-06 with whatever is done; the rest
    follows.
  - **No staging:** the current Supabase project ("Jawla", `ulfnkgkmlmegqrciciqe`) is production,
    for good. PR previews keep using it, so the checklist says never to book, pay, or sign in as staff
    on a preview.
  - **Vercel stays on Hobby** at launch, though its terms are non-commercial: the owner accepts that
    risk. Supabase Pro (backups, no idle pause) stays the owner's call.

## Acceptance criteria

### Part A: before G3 (XPay test mode, test data)

- **AC-1**: The console fix is merged: no Sentry warning about `beforeSendTransaction`, and no CSP
  `eval` report from Zod, on the live site.
- **AC-2**: `docs/launch-checklist.md` gives the owner the whole launch in order, starting with a
  script for the 10 brief §43 scenarios on production, each with what to do, on which screen, and the expected result. Tests 1 to
  4 use the public site and XPay test cards; test 2 needs two phones (or a phone and a laptop) on a
  departure with one seat; test 3 waits the real 10 minutes; tests 5 and 6 use the agency portal;
  tests 7 and 9 use the admin cancel with XPay test refunds; test 8 needs a booking inside 24 hours,
  which tourists cannot make, so it stays automated evidence only; test 10 compares three trips on the
  phone.
  It replaces `docs/manual-test-guide.md` (positions 00 to 04), which gets a note pointing to it.
- **AC-3**: Optional, since all 10 pass as automated tests on every PR (owner: launch today): the
  owner runs the script on a real phone before the wipe and reports each result. Anything that fails
  is fixed.
- **AC-4**: Owner steps still open are done or consciously deferred: S11 (uptime monitor on the home
  page, alerting the owner's phone), S17 (stand-in photos: replaced, or the template license confirmed
  to cover them), S18 step 7 (first purge run succeeded).

### Part B: gate G3 (the cutover, in this order)

- **AC-5**: `main` is frozen for the cutover: no merges until AC-11.
- **AC-6**: Plans as the owner decided: Vercel Hobby (owner 2026-12-06); Supabase Pro if the owner
  chooses it.
- **AC-7**: ~~Staging~~ dropped (owner 2026-12-06): the current project is production. Previews keep
  the XPay test keys and the checklist warns never to book, pay, or sign in as staff on one.
- **AC-8**: Production holds no pre-launch test data. `scripts/g3/2-wipe.sql`, run once by the owner
  in the SQL editor, in one transaction:
  - keeps every admin (staff row, auth user, authenticator, sessions, identities, and their Supabase
    Auth log rows), destinations, site settings, exchange rates, the database jobs, the Vault secrets,
    the schema, and the audit entries about the admins' own logins, destinations, site settings, and
    earlier wipes;
  - empties every table of listings, bookings, money, verification, contacts, media rows, and rate
    limits (`truncate`, which runs no row triggers), deletes every other auth user (agency logins and
    tourists, with their sessions, identities, and staff rows), every agency, every other audit and
    auth log entry, and pending auth flows;
  - switches off only the triggers it must (staff, agencies, the audit log's append only guard), for
    one statement each, and refuses to commit unless all are on again, every admin, admin auth user,
    and admin authenticator is still there, and every wiped count is 0;
  - treats a log row as "not about an admin" also when a field is missing (`is not true`), and gives
    up after a 5 second lock wait instead of stalling the site;
  - stops with "No admin found" and changes nothing if there is no admin;
  - writes one audit entry, `system.prelaunch_wipe`, with the counts before and after and who ran it.

  `scripts/g3/1-count.sql` (read only) shows the rights the wipe needs (must read 0), each admin
  login kept, and the counts before and after. Files go by hand in the
  dashboard (Supabase refuses SQL deletes on storage): `media/trips/`, `media/agencies/`, and the
  `verification` bucket; `media/destinations/` and `media/site/` stay. The counts go into the tracker.
  Rehearsed locally on data in every wiped table: only the kept rows remain, every trigger is on
  again, two runs in one session pass, and with no admin nothing changes. Security review:
  `docs/reviews/2026-12-06-0017-security-review.md` (one High and the Lows fixed).
- **AC-9**: Production uses live XPay: the live secret key and webhook secret in Production only, the
  live webhook registered with its 7 events, and `npm run xpay:check -- --env <file> --live` passes.
  Preview keeps the test keys.
- **AC-10**: Real agencies, trips, and departures are loaded through the admin and agency screens;
  each trip passes its readiness checklist and each agency's verification is decided.

### Part C: launch

- **AC-11**: Brief §44 with real money: on a real phone, a real trip and departure are booked and paid
  in EGP with a real card (open question 3); the confirmation page and email arrive at once; the
  agency portal and the admin show the booking; then it is refunded through the admin cancel and the
  refund arrives.
- **AC-12**: Monitoring is watched for the first day: Sentry (no new errors), PostHog events, the
  uptime monitor, and the database jobs (`reconcile-payments`, `purge-abandoned-checkouts`,
  `purge-unconfirmed-tourists`, `refresh-fx-rates`) in `cron.job_run_details`.
- **AC-13**: The freeze holds: after launch, `main` takes only fixes, each through a PR with green
  CI; new features wait for the post-launch plan (brief §45: learn from the first bookings first).

## Out of scope

Any feature not in the brief; tourist self-service cancellation (position 10, deferred past launch);
search console (S12, after launch); new automated tests beyond what a fix needs.
