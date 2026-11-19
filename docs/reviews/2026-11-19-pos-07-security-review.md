# Position 07 security review: agency portal (spec 0007)

**Reviewer**: project agent `security-reviewer` (Claude Opus 5.5), fresh context, read only. It did not write the code.

**Scope**: branch `pos/07-agency-portal` (PR #17), commit `2c01474`, against `main` (`03c2966`): migration `supabase/migrations/20261119150715_agency_portal.sql`, `src/lib/portal/`, the portal pages and seat editor, `src/lib/observability/pii.ts`, pgTAP `070`, `071`, and the edits to `005`, `020`, `030`. Compared with the original departures guard, `private.departure_seat_counts`, `api.checkout_create_hold`, `api.checkout_payment_start`, and `api.apply_payment_result`.

**Run**: nothing (no Docker, pgTAP, vitest, or e2e); a code reading.

**Verdict**: no critical, high, or medium findings. Overselling, private data, and access control hold at the database layer. One low likely issue and a few test and guardrail gaps; none block the merge.

## Confirmed vulnerabilities

None at critical, high, or medium.

## Likely issues (needs a test to confirm)

1. **Low: a signed out visitor on `/portal/trips/<uuid>` may get an error page and a Sentry error instead of the login redirect.** `generateMetadata` in `src/app/[locale]/(staff)/portal/trips/[id]/page.tsx` called `ownTrip(id)` → `loadPortalTrips()` without an auth check. For `anon`, `api.agency_trips()` is revoked, so PostgREST answers `42501` and `failed()` throws. Depending on Next 16's metadata streaming order, repeated anonymous requests could burn Sentry quota. No data leaks (the database refuses). Fix: check the session in `generateMetadata` first.

## Missing guardrails

- **Low (confirmed): pgTAP never tests the seat write for a temporary password login or a disabled agency** (AC-11 says both get `not_found`). The code is right (`my_agency_id()` excludes both); the test is missing.
- **Low (confirmed): the guard's whole row comparison is tested only for `departs_at` and `status`.** No case for `cancelled_at`, `created_by`, or `trip_id` moved to another own trip; no guard update on an own cancelled departure; no foreign departure with an out of range seat number (should be `not_found`).
- **Low: `071` covers two of the four paths that add held or confirmed seats.** Not covered: `checkout_payment_start` extending a hold, `apply_payment_result` while the hold is still live (confirms without recounting), two agency saves at once. All take the departure lock (traced), so this is test fidelity, not a hole. Add the live hold payment race at least.
- **Low (accepted in spec): no rate limit on seat writes.** A script on an agency login can toggle 10↔11 and grow `audit_log`. Possible later: a per user row in `rate_limits` inside the function.
- **Info: the guard's `forbidden` maps to "unexpected"** (only if a departure leaves in the microseconds between the two clock reads); harmless.
- **Info: `fail(parsed.error.issues[0]?.message)` passed raw Zod text** for a non object input; give the object an explicit code.
- **Info: `ref` in `SENSITIVE_PARAMS` also pauses Sentry error replay on public addresses with `?ref=`** (privacy safe).
- **Info: reads of tourist contact details are not audited** (spec lists this for G2).

## Checked and sound

- **The five functions**: security definer with `search_path = ''`; all filter on `(select private.my_agency_id())` (empty for admin, temporary password, disabled user or agency) and on trip status published or unpublished; bookings filter on the guard fixed `b.agency_id`; columns named one by one (no `notes`, `lead_email`, `lead_nationality`, hashes, analytics id, payments, other travelers); paging clamped in SQL; `recent` never returns contacts.
- **Privileges**: revoked from PUBLIC, anon, authenticated, service_role; `authenticated` only granted (pgTAP `070`, `005`).
- **The 168 hour window**: SQL with the database clock on the departure's real `departs_at`; only `CONFIRMED` or `COMPLETED`.
- **`api.agency_set_departure_seats`**: volatile; locks the departure with ownership in the same statement (`for update of dp`); foreign, draft, unknown all `not_found`; then cancelled, departed (`clock_timestamp()`), range incl. null, floor under the lock; writes only on a change.
- **Lock order and rule 1**: hold creation, payment start, and confirmation take the departure lock after their own booking and payment locks; the seat function takes only the departure lock, so no cycle. The floor uses the transaction start `now()`, so a hold expiring during a lock wait still counts (stricter, never looser). A live hold confirmed without recounting is always inside the floor. The guard rechecks the floor.
- **`private.guard_departures`**: body identical to 0003 except the agency branch (UPDATE only, own published or unpublished trip, scheduled, before `clock_timestamp()`, whole row equal except `allocated_seats` and `updated_at`). Execute rights stay revoked. Direct agency writes still blocked by admin only RLS. BEFORE guard, AFTER audit with role `agency` (tested).
- **`agency_contacts`**: select admin only; the agency's only way in is `agency_profile()` without `notes`.
- **Server action**: `requireStaff({ role: "agency" })` first, Zod, the RPC on the user's session; unexpected errors alert with only the error code or name.
- **IDOR**: `trip`, `departure`, `ref` parsed, checked against the agency's own functions, and scoped again in SQL; the agency never comes from a URL; each page repeats `requireStaffPage`; redirects built from the checked locale and a normalized query.
- **Observability**: `ref` stripped; contact cells masked; staff paths never record; loader errors carry only the operation and SQL code; RPCs by POST.
- **Rule 11**: no raw HTML; text rendered escaped with `dir` set.
- **Profile**: read only, so the 08a contact rule hardening is not needed for 07.

## Resolution (2026-11-19, author)

- Likely issue 1: fixed. `generateMetadata` returns the plain portal title unless `staffPageRedirect(getStaffSession(), "portal")` is null.
- Seat write for temporary password and disabled logins: pgTAP `070` now asserts `not_found` for both, and the guard's `42501` for both.
- Guard comparison: `070` adds `cancelled_at`, `trip_id` to another own trip, and an own cancelled departure (all `42501`), and a foreign departure with 999 seats (`not_found`).
- `071`: adds a cut racing a payment that confirms a live hold (waits, then `allocation_below_floor`, seats `2/2/0`); the late payment case now asserts `refund_needed`, the booking `ADMIN_CANCELLED`, and a `seats_unavailable` refund.
- Zod: the object itself returns `invalid_seats` (unit tested).
- Rate limit, `forbidden` mapping, Sentry replay on `?ref=`, read audit: accepted as noted.
