# Code standards

*v2, 2026-09-26. Only rules decided so far; add a rule when a real decision makes it, delete it when
it stops being true.*

## Testing

| Layer | Tool | Location |
|---|---|---|
| Migrations, RLS, DB functions, triggers, constraints | pgTAP via `supabase test db` | `supabase/tests/` |
| Data layer, business logic, server actions | Vitest | next to the code (`*.test.ts`) |
| End-to-end journeys, mobile viewports | Playwright | `e2e/` |

**Tests-first (failing test before code) on these paths:**

- Every RLS policy: prove who can and cannot read/write, including anonymous, another agency, and
  agency vs admin (rule 3). Includes storage bucket policies for verification documents.
- Inventory DB functions: hold, confirm, release/expire, allocation change. Concurrency test: two
  sessions racing for the last seat, exactly one wins (rule 1).
- Price/total computation and the booking snapshot (rule 2).
- State transitions for booking, payment, refund, settlement; illegal transitions rejected (rule 5).
- Refund eligibility at the 24h boundary, by initiator (brief §19).
- Payment callback: bad signature rejected, replay idempotent, late payment after hold expiry.
- Audit-log triggers write who/when/old/new (rule 7).
- Anything inside a single door (rule 4) and tourist booking access.

**The brief's 10 launch scenarios (brief §43) each become an automated test** in the position that
builds the behavior; the table in `build-plan.md` names which.

Everything else: tests land with the code, in the same change.

## Money and time

- Amounts: integer piasters + currency code `EGP`. Never floats. Format for display at the edge only.
- Commission: read from config, never a literal (rule 6).
- Timestamps: `timestamptz`. Departure-relative rules (24h cancellation, settlement eligibility) are
  computed against the departure's instant in the DB, not the browser clock.

## i18n

- No hardcoded user-facing strings in components; every string lives in `messages/en.json` and
  `messages/ar.json`, added to both in the same change.
- Logical CSS/Tailwind classes only (physical-direction classes fail CI).
- Format money and dates with `Intl` for the active locale.

## Logging and analytics

- Server code logs only through `src/lib/observability/logger.ts` (OpenTelemetry → PostHog Logs).
- Analytics events only through typed helpers in `src/lib/observability/analytics.ts`.
- **Never send tourist PII** (name, email, phone, nationality) or secrets to logs, events, or replay.
  Use booking reference / internal IDs instead. Session replay masks all inputs; wrap any element
  that displays PII with PostHog's no-capture marker.

## Validation and errors

- Every server action and route handler parses input with Zod before use.
- Customer-facing errors are plain and actionable, never raw codes (brief §37), e.g. "Something went
  wrong. Your card was not charged. Please try again." / "Your seat reservation expired. Please check
  availability again." Log the technical detail server-side.

## Naming and layout

_TBD at position 00 (spec 0001 proposes the directory layout)._

## Server / client boundary

_TBD at position 00._ Modules holding secrets import `server-only`.
