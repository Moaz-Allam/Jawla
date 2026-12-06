# Security review: spec 0016 (account menu, Settings, currency window, position 14b)

**Date**: 2026-12-06
**Reviewer**: `security-reviewer` agent (fresh context, read only, Opus), run on the uncommitted working
tree of `pos/14b-account-settings` over `main` 908917d
**Scope**: migration `20261206091325_account_settings.sql` (`delete_my_account`, the widened
`apply_fx_rates`, the `tourist` audit role), `src/lib/tourists/` (account, account actions, paths, the
sign in changes), `src/lib/fx/` (cookie, action, return paths), the `/sign-in` and `/account` pages,
the header's account control and menu, the currency window, `pii.ts`, the privacy page, and pgTAP
`061`, `130`
**Fixes**: the same branch (not yet committed); the migration was edited before its first merge;
pgTAP `130` (24 tests) and `061` (36); unit tests in `src/lib/tourists/account.test.ts`,
`paths.test.ts`, `src/lib/fx/actions.test.ts`, `src/lib/auth/paths.test.ts`

## Verdict

No Critical, High, or Medium vulnerability. One confirmed Low (a banned tourist could delete the
account and start again clean) and two likely Lows are fixed, as are four of the missing guardrails.
The owner declined the fifth (a fresh emailed code before deleting) on 2026-12-06.

These were checked and found sound:
- `delete_my_account` acts only on `auth.uid()`, takes no argument, reads the mark from `auth.users`
  (a forged claim does nothing), is POST only (volatile), and is executable by `authenticated` only;
- the cascade: only `staff_members` references `auth.users`, and staff are refused; bookings,
  payments, and booking tokens have no link to users; the audit row and the delete share one
  transaction;
- the rates: the 31 codes match `platform.displayCurrencies`, the first rate bands are coherent, the
  updates are still all or nothing under the advisory lock, and the grants are kept;
- `next` and `returnTo`: `safeNextPath` was run against `//`, `/\`, `%2F%2F`, `%5C`, `javascript:`,
  TAB, CR/LF, `/a/..//`, `%2e%2e`, and `/en//`; every result is a same-origin path;
- `user_metadata` is never used for access, and only listed values are read from it;
- the Settings actions use the tourist's own session, never the secret key; staff cannot pass the
  tourist check; Next's server action origin check and SameSite=Lax cookies cover CSRF;
- the header: the tourist menu needs the signed `app_metadata` mark, and pages that read cookies are
  dynamic, so the email in the header is never cached for another visitor;
- PII: the menu email is masked in replay, `next` is stripped from what analytics and Sentry record,
  and the audit page shows a tourist by id prefix only;
- rules 4, 10, and 11: no new admin client, secret, or environment variable; all text is escaped.

## Findings and what was done

| # | Severity | Finding | Done |
|---|---|---|---|
| L1 | Low (confirmed) | `delete_my_account` checked only the stored mark and the staff row, not a ban, a missing confirmation, or the pinned email. A tourist banned in the dashboard keeps a working access token for up to an hour: they could delete the account, ask for a new code, and get a fresh, unbanned user. | **Fixed.** The guard is now `private.tourist_email() is null`, the same test My bookings uses. pgTAP: a banned tourist, an unconfirmed tourist, and a token whose user is gone are refused, and nothing changes. The action sends a refused tourist to `/sign-in` (which offers sign out) without an error alert; unit tests cover it. |
| L2 | Low (likely) | Deleting `auth.users` does not reach `auth.audit_log_entries` (no foreign key). Its rows keep the email and network address, so the privacy page's "delete it yourself" would leave sign in records behind. Confirmed locally: Supabase Auth writes every sign in there with the email. | **Fixed.** In the same transaction, the function deletes the account's rows (by `actor_id`, and by `traits.user_id` for the row the secret key wrote when it made the account). Best effort: if the migration role may not delete them on the cloud, the account still goes, the function returns `false`, and the app raises a Sentry warning. pgTAP shows the rows go and others stay. |
| L3 | Low (likely) | If Supabase's local sign out fails with anything but 401/403/404, supabase-js keeps the session, so a deleted user's access token stays in the cookies and the header shows their email for up to an hour. | **Fixed.** On that error the action removes the `sb-*-auth-token*` cookies itself. Unit test. |
| G1 | Guardrail | The header's Sign in `next` copied the whole query, so on `/bookings/sign-in?token=…` the emailed link's token went into the header link. Nothing leaked (analytics strip it, both pages send no referrer). | **Fixed.** `headerSignInNext` drops `token`, `access_token`, `refresh_token`, and `code`, and gives no `next` on either sign in page. Search text (`q`) still travels, so sign in returns to a search. Unit tests. |
| G2 | Guardrail | `isStaffPath` listed `account`, so the tourist Settings page counted as staff: opening it stopped PostHog and Sentry recording for the rest of the visit, and future staff-only logic keyed on it would hit a tourist page. | **Fixed** (also slice review M1). It matches only `account/password` and `account/two-step`. Unit tests. |
| G3 | Guardrail | `/sign-in/` (trailing slash) got past the loop guard. It could not loop forever. | **Fixed.** Paths are compared without a trailing slash, and `/bookings/sign-in` counts as a sign in page too. Unit tests. |
| G4 | Guardrail | pgTAP lacked a banned tourist, an unconfirmed tourist, and a deleted `sub`. | **Fixed** with L1. |
| G5 | Guardrail | No fresh proof before deleting: anyone holding a stolen session (an access token for up to an hour, or a refresh token) can delete the account, and sign out everywhere cannot end a live access token. | **Accepted by the owner** (2026-12-06: no fresh code before deleting). What a thief gains is small: bookings stay, and the booking links still open them. |

## Cloud prerequisites (owner)

None before the merge. The migration goes live with it:
- `fx_rates` takes 31 codes; the new currencies show "temporarily unavailable" until the next hourly
  refresh (minute 25), which now applies them (slice review C1);
- `delete_my_account` relies on the migration role deleting `auth.users` on the cloud, as spec 0012
  AC-0 proved locally. The first 00:41 UTC purge run proves it on the cloud too: check it succeeded.
- If the first real deletion raises the warning "A deleted tourist account's Supabase Auth log entries
  stayed", the cloud does not let the migration role clear that log: tell Claude, and the privacy text
  gets a sentence about it.
