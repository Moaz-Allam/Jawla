# Security review: spec 0017 G3 wipe scripts (position 13)

**Date**: 2026-12-06
**Reviewer**: `security-reviewer` agent (fresh context, read only, Opus), run on the uncommitted working
tree of `pos/13-launch` over `main` a31af0f
**Scope**: `scripts/g3/1-count.sql` and `scripts/g3/2-wipe.sql`, which the owner pastes into the SQL
editor of the production project at gate G3; read against the migrations, spec 0017 AC-8, and
`docs/launch-checklist.md` §4
**Fixes**: the same branch (not yet committed); rehearsed again on the local database (below)

## Verdict

One High, fixed: the wipe kept most Supabase Auth log rows of deleted users, and the count script hid
it. No Critical or Medium. The likely Lows and missing guardrails are fixed or turned into checklist
steps, except the note that test emails also sit in Resend, Sentry, and the XPay test dashboard, which
SQL does not reach (left as is: no real person's data is there).

## Findings and what changed

| Severity | Finding | Fix |
|---|---|---|
| High | `where not (a or b)` is null, so kept, when a log row has `actor_id` but no `traits.user_id` (every sign in row). The count script used the same filter, so its after-count read 0 while the rows stayed | Both scripts use `(a or b) is not true`; the wipe's result table and its final check count the filtered rows. Rehearsal: the tourist's sign in row is now counted (3, was 2) and deleted |
| Low | Cloud rights unproven (ownership for `truncate` and `alter table`, `delete` on three auth tables) | `1-count.sql` shows two **rights** rows that must read 0 before the wipe; the checklist says to stop otherwise. A failure changes nothing |
| Low | A second run in the same editor session would fail on an existing `g3_counts` | `drop table if exists pg_temp.g3_counts` first. Rehearsed: two runs in one session pass |
| Low | After an error the editor session stays in a failed transaction | Script header and checklist: run `rollback;`, then `1-count.sql`, send the error |
| Low | No lock timeout: a busy table would stall the site behind the wipe | `set local lock_timeout = '5s'`; checklist: run at hh:07 or hh:37, rerun on a lock timeout |
| Low | The final check only asked for at least one admin | It now refuses to commit unless the admins, their auth users, and their authenticators match the start, and every wiped count is 0 |
| Low | The wipe's audit entry did not say who ran it | `new_value` has `run_by` (`session_user`) and the decision reference |
| Low | The after-check missed other users' sessions, identities, authenticators, tokens, pending flows, media files in other folders, and did not list the admins kept | All added to `1-count.sql`, with one **admin** row per kept login |
| Low | Test data can come back before the real payment (XPay test mode, open sign up, shared previews) | Checklist: run `1-count.sql` again just before the real payment |
| Low | An admin created during the run would be deleted | Checklist: create no staff or agencies while it runs |
| Info | The editor asks to confirm a destructive query; highlighted text runs alone | Checklist: confirm, with nothing highlighted |

## Checked and sound (reviewer)

`truncate` cannot reach a kept table; no truncate triggers on the truncated tables; deleting
`auth.users` cascades only into non-admin staff rows and those users' auth rows; agencies delete
cleanly; switching the triggers off hides only audit rows that the wipe removes anyway; the wipe's
audit row passes the table's checks; cron jobs, Vault, schema, grants, and RLS are untouched; deleted
users' leftover access tokens grant nothing; the storage folders in the manual step cover every path
the database allows.

## Rehearsal after the fixes (local database, same migrations)

Seed data plus a second admin with an authenticator and a session, a tourist with a session and a
pending auth flow, a second agency, and a row in every wiped table:

- after the wipe only kept rows remain (`1-count.sql`), both admins and their authenticators intact,
  every trigger on again, the tourist's sign in log row gone;
- the result table and the audit entry (`run_by=postgres`) show the counts;
- two runs in one session pass; with no admin it stops with "No admin found" and nothing changes.
