# Project overview

*v2, 2026-09-26, rewritten from the owner's pilot brief (`docs/brief/pilot-features.md`). Read first,
every session. Section refs like "brief §12" point into that file.*

## 1. What we are building

A **pilot marketplace connecting tourists with Egyptian tourism agencies**. We sell seats on trips;
agencies deliver the trips. We never operate trips ourselves.

**Launch: November 28, 2026** (owner, 2026-11-20; Q26 in `progress-tracker.md`). October 21, 2026 (moved from October 7 by the owner on 2026-10-07) passed; positions 11, 12, gate G2, and 13 come first, and XPay test mode must be verified end to end. Priority is *working transactions > perfect design > advanced features*.
A feature is in scope only if it directly helps sell a trip, manage availability, confirm a booking,
operate the booking, or learn from real customers (brief, Project goal).

**Pilot business rules** (brief §1, §16, §19):
- Currency **EGP only** for everything charged. Since position 06b (2026-11-10), visitors may also see
  an estimate in USD, EUR, or GBP (spec 0005, owner decision 2026-10-12). Tourist pays agency's listed
  price × number of travelers.
- Platform commission **0% in the pilot, but configurable**, never hard-coded.
- Tourist cancels > 24h before departure → 100% refund; within 24h → 0%. Agency cancels → 100%.
- Agency settlement becomes eligible 24h before departure; payout is **manual** (admin marks it).
- Brand name **Leal** (owner 2026-10-10, domain `leal.world`), the same Latin name on Arabic pages; the
  logo is still a placeholder. Both live in one config so they can change in a day. Tool and account
  names (Vercel `jawla`, Supabase "Jawla", Sentry `jawla-i1`, GitHub `Moaz-Allam/Jawla`) keep the old name.
- **Bilingual: English (default) and Arabic (RTL)** on every public page (owner decision; beyond brief
  §40's "only if trivial"). Trip and agency *content* is English only in the pilot; only the UI
  chrome is bilingual (owner, Q20, 2026-10-07). Exception: the agency name keeps the optional Arabic
  form from spec 0002.

## 2. Actors

| Actor | Account? | Can do |
|---|---|---|
| **Tourist** | No. Minimal booking identity (email/phone) created at checkout | Browse, search, filter, view trips and agencies, compare (max 3), see live availability, hold seats, pay, get confirmation, manage/cancel booking, contact support (WhatsApp) |
| **Agency** | Yes, credentials issued by our team | Minimal portal: see own profile, trips, departures, inventory; increase seats / decrease unsold seats; see own bookings (minimum customer data) |
| **Admin** (internal team) | Yes | Everything: agencies (create/approve/suspend/disable, verification records), trips, media, departures, inventory, all bookings, payments, refunds, settlement, internal booking notes, basic site content |

No tourist-to-agency communication; all support goes through our WhatsApp Business (brief §22).
Agencies are onboarded manually by our team; no signup wizard (brief §25).

## 3. The core flow (brief §3)

Home → search/browse → results → trip page (→ agency profile / compare) → choose departure → see live
seats → choose travelers → start checkout → **seats held 10 min** → customer info → **pay in EGP** →
instant confirmation → inventory updated → booking visible to admin and agency.

The whole flow must work comfortably one-handed on a phone (360/390/430px first).

## 4. Rules that never bend

Correctness requirements, not style. A change that breaks one is a bug even if every test passes.
Enforce each at the lowest layer that can (DB constraint/function/RLS > server code > review).
Refer to them by number everywhere else.

1. **Never oversell.** `available = allocated − confirmed − active_holds`, computed in Postgres.
   Creating a hold, confirming a hold, and reducing allocation are each one atomic DB operation
   (DB function with row locking or conditional update), never check-then-write in app code.
   Allocation can never drop below `confirmed + active_holds`. The number shown in the UI is never
   trusted. Exception (owner, 2026-12-11): an old trip (made before spec 0031) with unlimited seats has no cap on its departures
   (`available` is reported as 100000 and pages say "Unlimited"); seats sold are still counted, and
   switching it off is refused while any upcoming departure holds more than its allocation. *Why:* brief §10–13; two buyers of the last seat must not both succeed.
2. **Nothing sold is invented.** Price, availability, and totals are computed server-side from DB data
   (`listed price × travelers`, EGP) and snapshotted onto the booking; client-sent values are ignored.
   Availability messages ("Only 3 seats left") come only from real numbers; no artificial urgency.
   Mandatory extra costs are never hidden. Comparison shows factual fields only, never a "best" pick
   or ranking. *Why:* brief §6, §9, §16; trust is the product.
3. **Private data stays private, enforced by RLS and private storage.** RLS on every table in an
   exposed schema, default deny. Never public: agency phone, WhatsApp, email, website, employee info,
   and verification/legal documents (private storage bucket, admin-only). Tourist PII is visible to
   admins and to the owning agency only as much as the portal needs. An agency sees only its own
   trips, departures, and bookings. *Why:* brief §7, §8, §23, §35; bypass and leak risk.
4. **One door per risky system.** Payment provider → `src/lib/payments/` (provider behind an adapter
   interface); Supabase service-role key → `src/lib/supabase/admin.ts` (server-only); email provider
   → `src/lib/email/`; media storage keys (Cloudflare R2, spec 0027) → `src/lib/storage/r2.ts`
   (server-only); AI model → `src/lib/ai/` (spec 0038). No second import path; enforced by lint. *Why:* the payment/legal structure is
   still being validated (brief §16), so the provider must be swappable.
5. **Booking, payment, refund, and settlement are separate records with separate states.** Only the
   state sets in the brief exist; adding a state needs a spec. *Why:* brief §16–20.
   - Booking: `CHECKOUT_HOLD, PAYMENT_PENDING, CONFIRMED, COMPLETED, CUSTOMER_CANCELLED, AGENCY_CANCELLED, ADMIN_CANCELLED`
   - Payment: `CREATED, PENDING, PAID, FAILED, REFUND_PENDING, REFUNDED`
   - Settlement: `NOT_ELIGIBLE, ELIGIBLE, PROCESSING, SETTLED, HELD`
6. **No automatic money movement to agencies; commission is configuration.** Settlement is marked
   complete manually by an admin until management approves automation. Commission rate is read from
   config/DB, never a literal `0`. *Why:* brief §1, §18.
7. **Consequential operations are audit-logged in the same transaction.** Inventory changed, trip
   published/unpublished, booking cancelled, payment status changed, refund status changed, agency
   disabled, settlement marked complete → who, when, old value, new value. Prefer DB triggers.
   *Why:* brief §36; the pilot exists to debug real operations.

Rules 8 to 11 were candidates until the owner approved them on 2026-10-09 (Q2, spec 0004):

8. **Only verified payments confirm.** A booking reaches `CONFIRMED` (and a payment `PAID`) only
   from a server verified provider result: a signed webhook (idempotent by event id and by state) or
   a server to server lookup with our secret key that shows the paid amount. Never from the
   browser's return redirect. *Why:* brief §16; a URL proves nothing.
9. **Tourist booking access needs an unguessable token.** An HMAC token (checkout cookie to act, link
   token to view), or a signed in tourist account whose confirmed email is the booking's email
   (decided in Postgres; spec 0012, owner 2026-11-30), or later a booking reference **plus** the
   booking's email or phone; never a reference alone. The link token and the account only view, ask
   to cancel (a request an admin confirms or declines, which changes nothing on the booking by
   itself; spec 0019, owner 2026-12-10), and write, edit, or delete the one review of a completed
   booking (spec 0022, owner 2026-12-11; the checkout cookie too). A signed in account may also start a checkout
   for an offer on its own custom trip request (spec 0033, owner 2026-12-30). Failed checks are rate limited.
   *Why:* brief §21, Q7; references are short.
10. **Secrets never reach the client.** Only publishable values use `NEXT_PUBLIC_`; provider keys are
    read only inside their door (rule 4, lint enforced). *Why:* one leaked key is everyone's data.
11. **Content is rendered escaped.** Agency, admin, and tourist written text is never raw HTML,
    including in emails. *Why:* stored XSS on a payments site.

## 5. When to stop and ask

- **Anything not in the brief.** Brief §40: if unsure whether to build something, ask first.
- A task would break or bend a rule in §4.
- Two documents disagree and the precedence order below does not settle it.
- A position needs a decision no spec records (write or request a spec first; `/architect`).
- A value the feature must produce or display has no named source (price, timezone, refund amount...).
- Anything touching money, auth, PII, or agency documents where the spec is silent.

Never pick silently.

## 6. Document map

**Read order each session:** `AGENTS.md` (auto-loaded) → this file → `progress-tracker.md` → the spec
for the current position → only the context doc(s) that task needs. Do not read every doc.

| Doc | Job |
|---|---|
| `context/project-overview.md` | This file: model, actors, flow, rules that never bend, when to stop |
| `context/progress-tracker.md` | Current state, decision log, open questions. Read at start, update at end |
| `context/build-plan.md` | Build order (positions), how to work, gates |
| `context/architecture.md` | Trust boundaries, single doors, data model, state machines, subsystems |
| `context/code-standards.md` | How code is written and tested; tests-first paths |
| `context/ui-tokens.md` | Raw design values only (colors, type, spacing). Read before any visual work |
| `context/ui-rules.md` | How tokens compose into surfaces; mobile-first rules |
| `context/ui-registry.md` | Components already built. Check before creating, update after |
| `docs/specs/NNNN-*.md` | One decision each, with reasoning and status |
| `docs/brief/pilot-features.md` | Owner's product brief. Read the relevant section when speccing a position |
| `docs/engineering-approach.md` | General methodology this project follows |
| `context/library-docs.md` | *(created when the first real dependency gotcha appears)* |

**Precedence when documents conflict** (highest first):

1. §4 of this file, rules that never bend
2. `progress-tracker.md` decision log (a recorded owner decision beats a general rule)
3. The spec being built, for its own feature (building it includes updating lower docs in the same change)
4. `docs/brief/pilot-features.md` (product requirements)
5. `architecture.md`
6. `code-standards.md`, `ui-tokens.md`, `ui-rules.md`
7. `build-plan.md` task wording
8. `docs/engineering-approach.md`

A context doc that contradicts the brief with no decision-log entry explaining why is a bug in the
context doc. Not settled by this order → stop and ask.
