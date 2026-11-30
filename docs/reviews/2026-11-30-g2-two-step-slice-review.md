# Gate G2 slice review: admin two step login (spec 0011)

**Reviewer**: project agent `slice-reviewer` (Claude Opus 5.5), fresh context, read only. It did not write the code.

**Scope**: branch `pos/g2-admin-two-step`, the 5 commits `7c62fb2..HEAD` (`2e66f8a`, `d0c80d3`, `839ab2b`, `c3682e8`, `7e277bc`), against `main` (`7c62fb2`, also the merge base). Spec `docs/specs/0011-admin-two-step-login.md`, its acceptance criteria and Build notes, checked against `context/project-overview.md` §4.

**Run**:
- `npm test`: 979 of 979 passed (66 files).
- `npm run test:db`: 1086 of 1089 passed. `110_admin_two_step` passed in full. Three tests failed: `050_payments` #101, `090_agency_verification` #59 (have 9, want 5) and `100_admin_operations` #35. All three count rows across a whole table, and the local database holds rows left from earlier e2e runs: a read-only count found 4 extra objects in the `verification` bucket and 4 `FAILED` payments. In those three files this branch only adds `aal` to claims, so the failures come from the polluted database, not the branch. The builder's 1089 of 1089 needs a fresh database (CI) to confirm.
- e2e not run. Nothing edited apart from this file; the cloud project was not touched.

**Verdict**: fix, then merge. No critical or major findings. `private.is_admin()` requiring `aal2`, the app guards, and the grants are sound, and both build deviations are justified. The minor findings are test fidelity and spec text.

## Critical

None.

## Major

None.

## Minor

1. `docs/specs/0011-admin-two-step-login.md:80-91, 125-132, 149-151, 220, 235`: **the acceptance criteria still describe the plan, not the code.** AC-2 has the old routing order; AC-8 and the design table still name `private.end_user_sessions` / `private.record_two_step_reset` (they are in `api`); AC-10 still says the MFA rate limit is raised. The three deviations are recorded only in Build notes (lines 342-359). Fix: add an "Amended (build)" line under AC-2, AC-8, and AC-10, and correct the schema in the design table.
2. `supabase/tests/database/110_admin_two_step.test.sql:77-80`: **this test cannot fail.** "aal1: admin api functions return nothing" calls `api.admin_trip_departures` with an all-zero uuid, which also returns nothing at `aal2`. There is no `aal1` test for `public.bookings` (lead contacts), `storage.objects` in the `verification` bucket, or `api.admin_cancel_booking`, and `context/code-standards.md:16-17` asks for proof on storage policies for verification documents. Fix: use a real trip with departures (rows at `aal2`, empty at `aal1`). Add `aal1` checks: `bookings` empty, `verification` objects empty, `admin_cancel_booking` refused.
3. `e2e/two-step-platform.spec.ts:120-146`: **"one verified factor per admin" (AC-4 invariant) is not proved, and none of our code enforces it.** AC-0 proves that enrolling a new factor at `aal1` is refused. It does not cover a factor left pending before setup finished (the AC-9 race: two tabs, both pending, cap 2) and verified later. Fix: add that case to the platform spec, or unenroll any remaining unverified factors at `aal2` right after a successful verify (`src/app/[locale]/(staff)/account/two-step/two-step-form.tsx:81-84`).
4. `supabase/migrations/20261129215621_admin_two_step.sql:144-146`: **the reset audit entry records nothing about what was removed.** It writes a fixed `{factors:0, sessions:0}` with `old_value` null; rule 7 asks for the old value. Fix: take the factor and session counts the script removed as arguments and store them as `old_value`.
5. `scripts/admin-reset-two-step.mjs:77-85`: **a failed audit step can become unrecoverable.** If the audit call fails and the admin sets up again before the rerun, `factors_remain` blocks the entry until the factors are deleted again. Fix: in that step's error, print "rerun before the admin signs in again", and note it in the tracker.
6. `scripts/admin-reset-two-step.test.ts:92-101`: **the failure tests skip two steps.** They cover a failure at `deleteFactor` and at `end_user_sessions`, not at `listFactors` or `record_two_step_reset`. Fix: add both to the `failAt` list.
7. `e2e/support/staff.ts:70-73`: **the e2e sign-in lock can be stolen while held.** It counts as stale after 60 s; on a slow host a sign-in that takes longer loses its lock mid-hold, so two verifies can run at once (the 500 the lock exists to prevent). This may explain the varying timeouts. Fix: judge staleness by a heartbeat or the holder's pid, or set the limit well above the 30 s waits plus retries.
8. `e2e/two-step.spec.ts:87-92`: **AC-6 is half covered in the journey.** "`aal2` kept after a refresh" uses `page.reload()`, which does not refresh the token; a real token refresh is proved only in the platform spec (line 108). Fix: say so in AC-10, or force a token refresh in the journey.
9. `context/progress-tracker.md:781` (at HEAD): **the S16 row sits outside the owner steps table.** A blank line between the S15 and S16 rows splits the table. Fix: remove the blank line. (The tracker has uncommitted work from another session; fix it there.)
10. `context/progress-tracker.md:547-559` (at HEAD): **the recorded "pgTAP 1089/1089" does not reproduce on a used local database** (see Run). Fix: note that it needs a fresh `db:reset`, or later scope those three counts to their own test rows.

## Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-0 | Met | `e2e/two-step-platform.spec.ts:123-146`: unenroll and enroll at `aal1` both refused with `insufficient_aal`; the verified factor remains the only one; `aal` survives refresh both ways. Line 117: code reuse recorded as accepted. Lines 104-105: the local secret is plain base32. Spec 60-70. The pending-factor case is not covered (Minor 3). |
| AC-1 | Met | Migration 23-32 (`aal2` required, a missing claim counts as `aal1`). Agency checks unchanged (pgTAP 110:116-131). Own row still readable at `aal1` (110:64-68). Grep confirmed: outside policies, only `caller_kind`, `admin_trip_departures`, `admin_cancel_booking`, and the new function call `is_admin()`. |
| AC-2 | Met as amended in Build notes | `src/lib/auth/session.ts:34` (`aal`), `:45-59` (`hasVerifiedFactor`; a 4xx counts as signed out). `src/lib/auth/access.ts:65-73` (code before password change when a factor exists), `:113-125` (routing), `:114` (agency to `homeFor`). `src/lib/auth/actions.ts:34-37, 75` (the setup exception). `src/lib/actions/guards.test.ts:208-254` (every admin action, missing claim and `aal1`, with and without a factor, no secret key call). The deviation is justified: the spec's order would leave a reissued-password admin who has a factor stuck, and code first is stricter. Spec text not amended (Minor 1). |
| AC-3 | Met | `two-step-form.tsx:46-62` (removes pending factors, enrolls with a unique name), `:129-143` (QR as an `<img>` data source, plus the text key), `src/lib/auth/two-step.ts:52-58`. Replaced setup: `two-step.ts:38`, form 146-150. Audit call, then `/admin`: form 84-86. noindex: `(staff)/layout.tsx:7-9`; no-store and noindex asserted in `e2e/two-step.spec.ts:56-58`. Cap: `supabase/config.toml:303`. |
| AC-4 | Met (invariant not enforced, Minor 3) | Code mode: `page.tsx:29`, form 75-81. Code only on the second sign in: `two-step.spec.ts:94-102`. |
| AC-5 | Met | Six digits checked before any call: form 68-69, `two-step.ts:13-15`. Messages in `en.json` `twoStep.errors`. Rate limit mapped at `two-step.ts:34` (unit tested only). Sign out always offered: `page.tsx:49`. |
| AC-6 | Met | Platform spec 108-110; the journey uses reload only (Minor 8). |
| AC-7 | Met | Migration 39-83 (definer, `search_path = ''`, advisory lock, one row per factor), grants 151-158. `src/lib/auth/two-step-actions.ts:10-14`, `admin/layout.tsx:30`, `src/lib/auth/two-step-audit.ts:14-21` (logs the error code only). pgTAP 110:36-38, 81, 100-114, 131. |
| AC-8 | Met as amended (`api` schema) | `scripts/admin-reset-two-step.mjs:50-89` (order), `:95-96` (host printed before `checkTarget`). Database refusals: migration 88-147, pgTAP 110:138-179. Script tests `admin-reset-two-step.test.ts:61-101`. The move to `api` is justified (`private` is not exposed to the Data API; same as `apply_fx_rates`); the `factors_remain` and `sessions_remain` checks are stricter. |
| AC-9 | Met | `access.ts:124-125`, `src/lib/auth/access.test.ts:179-200`; forced setup in `two-step.spec.ts:50-66`; accepted risk in tracker 606-614. |
| AC-10 | Partial (deviation justified) | Seed key `scripts/db-seed.mjs:30, 93-103, 180, 233`; `e2e/support/totp.ts`; `signIn` with code, `freshAdminLogin`, retry `e2e/support/staff.ts:51-165`; journey `two-step.spec.ts:45-132`. The rate limit was not raised because the CLI has no config key for it (Build notes 357-359); a lock is used instead (Minor 7). |
| AC-11 | Met | Every admin claim now carries `"aal":"aal2"`; each edited line only adds that key, and no assertion was weakened. Claims without `aal` belong to agency logins, anon, or users with no staff row. New missing / `aal1` / `aal2` cases at 110:48-97; one weak assertion (Minor 2). |

## Verification gaps

- No test shows that a pending factor from the setup race is deleted or refused after another factor is verified.
- On the cloud project, `postgres` must be able to `delete from auth.sessions` and read `auth.mfa_factors`, or the definer functions fail there. This is an S16 dry-run owner check, not verified.
- Cloud TOTP switches and the factor cap of 2 are owner steps (S16), not checked.
- No test shows that refresh tokens are gone after a reset (a `refreshSession` call on an old session should fail). Today only "a new sign in starts setup" is asserted (`two-step.spec.ts:128-131`).
- AC-5 rate-limit message: mapped in a unit test, never triggered against Supabase Auth.
- The claim that CLI 2.118 has no MFA rate-limit key was not checked independently.
- e2e not run here; the builder reported 34 of 34 with reruns.
- `en.json` (+27) against `ar.json` (+1) is correct: `staff.errors` is shared by the bilingual staff forms, so `two_step_required` is in both; `twoStep` and `admin.errors` are English only, like the existing `admin` namespace. `messages.test.ts` only checks that the files parse, so nothing guards this split.

## Recommendation

Fix, then merge. Small fixes: amend the AC text (Minor 1), replace the test that cannot fail and add the `aal1` checks for bookings and verification storage (Minor 2), prove or enforce one verified factor per admin (Minor 3), fix the tracker table (Minor 9). Merge on green CI on a fresh database; apply the migration to the cloud project only after the S16 checks.
