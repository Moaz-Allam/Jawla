# Architecture

*v2, 2026-09-26, rewritten from the pilot brief. Sections marked TBD fill in as positions land; each
position's spec updates the relevant section in the same change. Exact versions live in `AGENTS.md`.*

## System shape

One Next.js App Router application (server components, server actions, route handlers) on Supabase
(Postgres, Auth, RLS, Storage). Three surfaces in one app:

| Surface | Who | Auth |
|---|---|---|
| Public site (`/`, `/trips/...`, `/agencies/...`, `/destinations/...`, `/compare`, checkout, booking pages) | Tourists | None; booking identity at checkout |
| Agency portal | Agency users | Supabase Auth login, agency role |
| Admin panel | Internal team | Supabase Auth login, admin role |

Local development runs Supabase in Docker via the Supabase CLI. Hosting: Vercel (staging from `main`,
preview per PR) + Supabase cloud. Timezone for departures: `Africa/Cairo` unless a spec says otherwise
(Q16).

**Locales:** next-intl, English default at unprefixed paths, Arabic at `/ar/...` with `dir="rtl"`. UI
strings in `messages/{en,ar}.json`. Money/dates formatted with `Intl` per locale. Trip/agency content
is stored in English only (Q20, owner 2026-10-07); Arabic pages show it as is. Only `agencies.name_ar`
(spec 0002, optional) is bilingual.

## Trust boundaries

| Boundary | Trusted? | Rule |
|---|---|---|
| Browser | No | Re-validated server-side (Zod). Price, totals, availability from client ignored (rule 2) |
| Server actions / route handlers | Partially | Use the user-scoped Supabase client; RLS still applies |
| Postgres + RLS + DB functions | Yes: the enforcement layer | Rules 1, 3, 5, 7 live here and are proven by pgTAP |
| Service-role client (`src/lib/supabase/admin.ts`) | Bypasses RLS | Server-only; only where a spec justifies it (payment callbacks, hold expiry job) |
| Payment provider callbacks | No until verified | Signature/HMAC verified, idempotent, before any state change |
| Supabase Storage | Per bucket | Public bucket: published trip/agency media only. Private bucket: verification documents, admin-only |
| Agency/admin-entered content | No | Rendered escaped |

## Single doors (rule 4)

| System | Module | Status |
|---|---|---|
| Payment provider (EGP) | `src/lib/payments/` (adapter interface + Paymob impl + fallback) | Paymob (sandbox); fallback undecided (Q5) |
| Supabase service role | `src/lib/supabase/admin.ts` | Position 00 |
| Email provider | `src/lib/email/` | Resend |

**Other services:** Sentry (errors, EU), PostHog (US cloud; analytics events + masked session replay via `posthog-js` through a `/ingest` proxy; server logs via OpenTelemetry from `instrumentation.ts`), Cloudflare
Turnstile (bot check on start-checkout), uptime monitor.

## Core domain (from brief; exact schema decided per position spec)

Entities named by the brief: **agency** (+ verification record, configurable fields), **trip**
(itinerary, inclusions, exclusions, mandatory vs optional extra costs, pickup area/instructions, media),
**departure** (datetime, allocated seats, status), **hold**, **booking** (lead traveler, additional
travelers: name + adult/child), **payment**, **refund**, **settlement**, **audit log**, **internal
booking note**, **platform config** (commission rate, brand).

**Inventory formula (rule 1):** `available = allocated − confirmed − active_holds`, where an active
hold is unexpired and not converted. Hold TTL: 10 minutes.

**State machines (rule 5)** — transitions are decided per position spec:

- Booking: `CHECKOUT_HOLD → PAYMENT_PENDING → CONFIRMED → COMPLETED`; cancellations to
  `CUSTOMER_CANCELLED | AGENCY_CANCELLED | ADMIN_CANCELLED`
- Payment: `CREATED → PENDING → PAID | FAILED`; `PAID → REFUND_PENDING → REFUNDED`
- Settlement: `NOT_ELIGIBLE → ELIGIBLE (24h before departure) → PROCESSING → SETTLED`; `HELD`

**Money:** EGP only, integer piasters. Booking snapshots unit price, traveler count, total, currency,
commission rate at time of booking.

## Subsystems needing care

- **Holds and concurrency** (rule 1): TBD at position 04. Expiry mechanism (lazy on read vs scheduled
  job) decided in that spec.
- **Hold abuse** (fake sell-outs by repeatedly holding seats): Turnstile + rate limit on
  start-checkout, max seats per hold; store for the limiter per Q23. TBD at 04.
- **Hold expiry vs late payment**: payment confirmed after hold expired (Q13). TBD at 05.
- **Payment adapter + fallback**: TBD at 05.
- **Tourist booking access**: TBD at 10 (Q7).
- **Media pipeline** (responsive images, lazy load, video thumbnails, no mobile autoplay): TBD at 02 (Q11).
- **Audit logging** (rule 7): pattern set at 01, applied by every later position.
