# Leal launch checklist (position 13 and gate G3)

*Written 2026-12-06 for spec 0017. Do the steps in order and tick them. Send Claude the result of each
step marked **Send**. It replaces `docs/manual-test-guide.md`, which covered positions 00 to 04.*

Owner decisions (2026-12-06): launch today; wipe everything except the admin login and its
authenticator; one real payment with your card, refunded right after.

## 1. Merge position 13

- [ ] PR for position 13 merged with green CI (console fix, this checklist, the wipe scripts).

## 2. Optional: the 10 brief scenarios on your phone (before the wipe, XPay test mode)

All 10 already pass as automated tests on every PR (evidence: `context/progress-tracker.md`, gates G1
and G2). This run shows them on the real site and a real phone. Use test data only, XPay test cards,
and the admin and agency logins you already have.

| # | What to do | What you should see |
|---|---|---|
| 1 | Admin: add a departure with 10 seats. Phone: book 2 adults on it and pay with the XPay test card that succeeds. | Confirmation page and email; the trip page shows 8 left. |
| 2 | Admin: a departure with 1 seat. Two devices on that trip page, same date, press Reserve Now at the same moment. | One device reaches checkout; the other is told the seats are no longer available. |
| 3 | Reserve 3 seats, then close the checkout without paying. Wait 10 minutes. | The trip page shows those 3 seats again. |
| 4 | Reserve, then pay with the XPay test card that is declined. | "Payment was not completed"; no booking confirmed; after the hold ends the seats are back. |
| 5 | Agency portal: on a departure with bookings or holds, set seats below booked plus held. | Refused, with the lowest number allowed. |
| 6 | Agency portal: add 5 seats to a departure. | The public trip page shows 5 more on the next load. |
| 7 | Admin: cancel a paid booking more than 24 hours before departure, as a customer cancel. | Full refund requested, then confirmed by XPay; booking page and email say so. |
| 8 | Needs a booking inside 24 hours, which tourists cannot book (the sales cutoff). Automated evidence only: `e2e/brief-cancellations.spec.ts`. | No refund. |
| 9 | Admin: cancel a paid booking as an agency cancel. | Full refund, whenever it happens. |
| 10 | Phone: add three trips to Compare and open it. | The table is readable, scrolls sideways inside itself, the row labels stay in place. |

- [ ] **Send**: which numbers you ran and anything that did not match.

## 3. Plans

- Vercel stays on **Hobby** for now (owner 2026-12-06). Its terms are for non-commercial sites, so
  move to Pro when you can.
- Supabase stays on **Free** (owner 2026-12-12: always Free). Free has no daily backups and pauses a
  project after a week with no activity, so keep the site in use. The current project is production;
  there is no staging copy.

## 4. Wipe the test data (gate G3)

Everything goes except your admin login (staff row, authenticator, sessions), destinations, site
settings, exchange rates, the database jobs, and the Vault secrets. All agency logins and tourist
accounts are deleted too. This cannot be undone.

Don't create staff or agencies while it runs.

1. [ ] Supabase dashboard → the **Jawla** project (`ulfnkgkmlmegqrciciqe`) → SQL editor. Paste
   `scripts/g3/1-count.sql`, run it. It changes nothing. Check that both **rights** rows read 0 (if
   not, stop and send it: the wipe would fail) and that every **admin** row is a login of yours.
   **Send** the result.
2. [ ] At a quiet minute such as hh:07 or hh:37 (the database jobs run at :00, :10, :15, :25...):
   new query, paste `scripts/g3/2-wipe.sql`, read it, make sure no text is highlighted, run it, and
   confirm the "destructive query" prompt. It is one transaction: if anything fails, nothing changes.
   - Success: a table of before and after counts. **Send** it.
   - An error: run `rollback;` on its own, then `1-count.sql` to see nothing changed, and **send**
     the error. A "lock timeout" only means a table was busy: run it again a minute later.
3. [ ] Cloudflare dashboard → R2 → bucket `leal-media` (spec 0027): delete the folders `trips` and
   `agencies`. Keep `destinations` and `site`. (2-wipe.sql already removed their records from the
   media ledger.) If the old Supabase Storage bucket `media` still holds files, empty it too.
4. [ ] Storage → bucket `verification`: select everything and delete it.
5. [ ] SQL editor: run `scripts/g3/1-count.sql` again. Every "wiped" and "files" row should be 0.
   **Send** it. The media rows count the database's records, which step 2 already cleared, so they
   read 0 either way: in the Cloudflare dashboard, check that bucket `leal-media` shows no `trips` or
   `agencies` folder any more (spec 0027 slice review). Run it once more just before step 7: until then the site is still in XPay test mode
   and anyone can sign up, so any new row is test data to remove.
6. [ ] Open https://leal.world and sign in to `/login` as admin (with your authenticator): the site
   shows no trips, the admin works.

## 5. Live payments

0. [ ] The showcase listings are gone (owner decision 2026-12-08: two sample agencies, Coral & Dune
   Expeditions and Nile Lantern Travel, with 12 bookable trips, for demos while XPay is in test
   mode). Step 4 removes them if it ran after 2026-12-08. Otherwise ask Claude, or run
   `npm run showcase:erase -- --production --env <file>` (the file holds `R2_ACCOUNT_ID`, `R2_BUCKET`,
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`: the photos are in Cloudflare R2, spec 0027; add
   `--with-destinations` to clear the destination photos too). It also removes any test bookings on
   those trips. Then https://leal.world/agencies
   shows neither agency. **Never take live payments while they are listed.**
1. [ ] XPay dashboard (live mode): register the webhook `https://leal.world/api/webhooks/xpay` with
   these 7 events: `checkout.session.completed`, `checkout.session.expired`,
   `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
   `charge.refunded`, `refund.created`, `refund.failed`.
2. [ ] Vercel → `jawla` → Settings → Environment Variables, **Production only**: `XPAY_SECRET_KEY` =
   the live secret key, `XPAY_WEBHOOK_SECRET` = the live webhook's signing secret. Leave Preview on
   the test keys.
3. [ ] Redeploy production (Deployments → latest production → Redeploy), so the new values load.
4. [ ] On your computer, put the live values in your XPay env file and run
   `npm run xpay:check -- --env <your file> --live`. **Send** the output (it never prints a key).

## 6. Real listings

- [ ] Create each real agency and its login (Admin → Agencies); decide its verification.
- [ ] Each agency signs in, uploads its logo, photos, and videos, and checks its details.
- [ ] Create the real trips (Admin → Trips), pass each readiness checklist, publish, add departures.

## 7. The real payment (brief §44)

1. [ ] On your phone: open leal.world, find a real trip, compare it, pick a real departure, reserve,
   pay in EGP with your own card.
2. [ ] The confirmation page and email arrive at once; the agency portal and Admin → Bookings show it.
3. [ ] Admin: cancel it as an **agency cancel** (full refund). The refund shows as confirmed and the
   money returns to your card.
4. [ ] **Send**: the booking reference and what you saw at each step.
5. [ ] Admin → Reviews → **Turn reviews on** (spec 0022). Only now: after the wipe, with live keys and
   the showcase gone, so no test booking can ever write a public review. From then on each completed
   booking gets one "How was your trip?" email (hourly at minute 40) and can review from its booking
   page.

## 8. Watch the first day

- [ ] Uptime monitor on `https://leal.world` alerting your phone (S11), if not set up yet.
- [ ] Sentry (`jawla-i1`/`jawla`): no new errors. PostHog: events arriving.
- [ ] After 00:41 UTC: SQL editor, `select jobname, status, start_time from cron.job_run_details join
  cron.job using (jobid) order by start_time desc limit 20;`: the jobs succeed.
- [ ] Stand-in photos (S17): replaced with Leal's own, or the template's license confirmed.

## 9. The freeze

- From launch, `main` takes only fixes, each through a PR with green CI.
- **A PR preview uses the production database** (no staging, owner 2026-12-06), which now holds real
  bookings: never book, pay, or sign in as staff on a preview. Previews keep the XPay test keys.
