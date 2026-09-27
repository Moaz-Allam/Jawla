# 0001. Project scaffold on Next.js and Supabase

**Date**: 2026-09-26
**Status**: Accepted (ratified by owner 2026-09-27)

## Summary

The marketplace is built as one Next.js web app on top of Supabase, which gives us a Postgres database,
staff sign in, file storage, and row level security (database rules deciding who may see which rows).
This spec fixes the exact tool versions and the empty project skeleton every later feature builds on,
including the brand colors, a swappable placeholder brand name, and English plus Arabic (right to left)
support. It also puts safety rails in place
from day one: lint rules that keep payment and admin keys in one module each, and a database test that
fails if any table forgets its access rules. No product features are built here.

## Context

The repo is empty and launch is October 7, 2026. Every later position is a full-stack tracer-bullet
slice (migration → RLS → data → logic → action → UI), so the scaffold must make each layer runnable
and testable before the first feature exists. The brief's days 1–2 "foundation" covers stack,
database, core structure, deployment/staging, and design tokens; staff auth is its own position (01).

Forces:
- Rules 1, 3, 5, 7 are enforced in Postgres, so a local database with a test runner is required.
- Rule 4 (one door per risky system) should be enforced mechanically before any door module exists.
- The payment provider is undecided (Q5) and must stay swappable, so the payment door is an adapter.
- Brand name/logo are placeholders that must change in a day (brief §26).
- Strict build order: position 00 ends at gate G0, which a clean clone must pass.

## Requirements

**User stories**:
- As the developer, I want a clean clone to install, run, test, and build with one command each, so
  every later position starts from a known-good baseline.
- As the owner, I want rules 3 and 4 enforced by tooling from the first commit, so no later change can
  quietly bypass them.
- As the owner, I want the brand name in one place, so renaming the product is a one-line change.

**Acceptance criteria**:
- **AC-1**: On a clean clone with Node 24 and npm 11, `npm ci` succeeds.
  `package.json` uses exact versions (no `^`/`~`), `packageManager` and `engines` are set, and
  `package-lock.json` is committed; `.npmrc` has `save-exact=true`.
- **AC-2**: `npm run dev` serves a placeholder home page; `npm run build` succeeds.
- **AC-3**: `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run test` exist and pass;
  `npm run test` runs at least one Vitest test.
- **AC-4**: `npm run db:start` starts local Supabase (Docker); `npm run db:reset` applies
  `supabase/migrations/`; `npm run test:db` runs pgTAP tests in `supabase/tests/`.
- **AC-5**: A pgTAP test asserts every table in the `public` schema has RLS enabled; creating a table
  without RLS makes `npm run test:db` fail (rule 3).
- **AC-6**: Lint fails when `SUPABASE_SERVICE_ROLE_KEY` is referenced outside
  `src/lib/supabase/admin.ts`, and when anything outside `src/lib/payments/` or `src/lib/email/`
  imports those modules' internals (only their public `index.ts` is importable). Each rule is proven by
  a fixture showing the violation is caught (rule 4). Provider SDK packages (Paymob client if any,
  `resend`) are added to the restriction at the position that installs them.
- **AC-7**: `src/lib/supabase/` provides a browser client, a server (cookie-based, user-scoped) client,
  and `admin.ts` (service role) importing `server-only`. Session refresh is wired per `@supabase/ssr`'s
  current guidance for Next.js 16.
- **AC-8**: `npm run db:types` generates `src/lib/supabase/database.types.ts` from the local database.
- **AC-9**: `src/lib/payments/` exposes a typed `PaymentProvider` interface (create payment, verify
  callback, get status, refund) and a `fake` implementation for tests/dev; no real provider yet.
- **AC-10**: Design tokens from `context/ui-tokens.md` exist as Tailwind `@theme` tokens; Inter loads
  via `next/font` with the specified fallback; the placeholder page uses only tokens (no raw hex).
  Spacing/radius/shadow/motion values chosen here are recorded back into `ui-tokens.md`.
- **AC-11**: Brand name and text logo come from one module (`src/config/brand.ts`); changing it changes
  every rendered occurrence. Commission rate lives in config, not a literal (rule 6).
- **AC-12**: `.env.example` lists every env var with placeholders; `.env*` except `.env.example` is
  gitignored; `.claude/settings.json` denies Claude read/edit of `.env` and `.env.*`.
- **AC-13**: Pre-commit hook (Husky + lint-staged) runs Prettier and ESLint on staged files. CI runs
  typecheck, lint, format check, `test`, `test:db`, and `build` on every PR.
- **AC-14**: Claude Code starter hooks in `.claude/settings.json`: format-on-write, and a PreToolUse
  guard blocking destructive commands (`rm -rf`, `git push --force`, `DROP DATABASE`/`DROP SCHEMA`,
  `supabase db reset --linked`).
- **AC-15**: A Vercel staging deployment, connected to a Supabase cloud project, serves the placeholder
  page from `main`; PRs get preview deployments.
- **AC-16**: `AGENTS.md` Commands lists every script above, and nothing that doesn't exist.
- **AC-17**: Bilingual routing with next-intl: English (default, unprefixed) and Arabic (`/ar/...`).
  `<html lang dir>` is `en`/`ltr` or `ar`/`rtl`. User-facing strings come only from
  `messages/en.json` and `messages/ar.json`. The placeholder page renders correctly in both locales at
  390px, verified by Playwright.
- **AC-18**: A CI check fails on physical-direction Tailwind classes (`ml-`, `mr-`, `pl-`, `pr-`,
  `left-`, `right-`, `text-left`, `text-right`, `rounded-l-`, `rounded-r-`, ...) in `src/`; logical
  equivalents (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, ...) are required so RTL
  works by construction.
- **AC-19**: PostHog client analytics: `posthog-js` initializes from `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` and
  `NEXT_PUBLIC_POSTHOG_HOST` (US cloud), sends through a first-party `/ingest` rewrite (so ad
  blockers don't drop events), captures pageviews on App Router navigation, and has session replay
  on with **all inputs masked**. With the key unset (local, tests), PostHog is a no-op, never an error.
- **AC-20**: Server logs: `instrumentation.ts` (stable in Next 16; **no** `experimental.instrumentationHook`
  flag) registers an OpenTelemetry `LoggerProvider` exporting to PostHog's OTLP logs endpoint, only
  when `NEXT_RUNTIME === 'nodejs'` and the key is set. Uses a **batch** processor with an explicit
  flush after each request (`after()`), so logs survive serverless freeze. `service.name` = `jawla-web`,
  plus `deployment.environment`. App code logs only through `src/lib/observability/logger.ts`.
- **AC-21**: A test proves the logger and analytics helpers strip or reject tourist PII (name, email,
  phone, nationality) from log attributes and event properties (rule 3).

## Options considered

The owner chose among four stack presets at bootstrap.

### Option 1: Next.js + Supabase
**Pros**: rules live in the database (RLS, DB functions, triggers) and are testable with pgTAP; auth
and storage included (private bucket for agency documents); one language; local stack via CLI.
**Cons**: vendor coupling to Supabase; RLS is easy to get subtly wrong without tests.

### Option 2: Next.js + Drizzle + self-managed Postgres
**Pros**: no BaaS lock-in. **Cons**: auth, storage, RLS wiring, and Postgres hosting become our work
inside an 11-day window.

### Option 3: FastAPI + React
**Pros**: strong Python backend. **Cons**: two languages, two apps, two deploys.

### Option 4: Expo (mobile-first)
**Pros**: native apps. **Cons**: brief §40 puts native apps out of scope; mobile-first web required.

## Decision

**Chosen option**: Option 1: Next.js + Supabase

Scaffold one Next.js 16 App Router app on Supabase with the exact versions below, a local Supabase
stack for development and DB tests, brand tokens and config, a payment adapter seam, and lint/DB-test
enforcement of rules 3 and 4 from the first commit.

## Rationale

The rules that never bend are about concurrency, trust, and isolation, which Postgres enforces most
reliably. Supabase centers RLS and DB functions, ships storage with policies (needed for private
verification documents), and has a local stack with pgTAP, so every slice can prove its policy layer.
The 11-day window rules out building auth and storage ourselves. Enforcing rule 4 by lint before any
door module exists costs one config block.

TypeScript is pinned to 6.0.3, not the current 7.x, because `typescript-eslint` 8.70.1 declares
`typescript >=4.8.4 <6.1.0`; revisit when it supports 7.

## Proposed stack

Versions checked against the npm registry on 2026-09-26. Payment and email SDKs are pinned at the
position that first needs them.

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js 24 LTS (dev machine: 24.11.1) | Satisfies Next (`>=20.9`) and Vitest 5 (`^22.12 \|\| ^24`) |
| Package manager | npm 11 (dev machine: 11.18.0), `save-exact=true` | Owner 2026-09-27: wizards/Vercel already on npm |
| Language | TypeScript 6.0.3 | Latest supported by typescript-eslint |
| Framework | next 16.3.6, react 19.3.0, react-dom 19.3.0 | App Router, server actions, `next/image`, metadata API for SEO |
| Types | @types/node 26.6.3, @types/react 19.3.0, @types/react-dom 19.3.0 | |
| DB + Auth + Storage | Supabase: @supabase/supabase-js 2.117.2, @supabase/ssr 0.12.7 | RLS enforces the rules |
| Supabase CLI | supabase 2.118.0 (devDependency, `npx supabase`) | Local stack, migrations, `test db`, type gen; pinned per repo |
| Validation | zod 4.6.5 | Every action/handler input parsed |
| Styling | tailwindcss 4.3.3, @tailwindcss/postcss 4.3.3 | Tokens via `@theme` |
| Font | Inter (Latin) + Cairo (Arabic) via `next/font` | Brief §29; Inter has no Arabic glyphs |
| i18n | next-intl 4.14.7 | App Router support, locale routing, `Intl` formatting for EGP and dates |
| Server-only guard | server-only 0.0.1 | Secret-holding modules can't enter client bundles |
| Unit/integration tests | vitest 5.0.2 | |
| DB tests | pgTAP via `supabase test db` | Proves RLS, inventory functions, triggers |
| E2E | @playwright/test 1.63.0 | Journeys at 360/390/430px |
| Lint | eslint 10.11.0, eslint-config-next 16.3.6, typescript-eslint 8.70.1 | Rule 4 enforcement |
| Format | prettier 3.9.9 | |
| Git hooks | husky 9.1.7, lint-staged 17.6.0 | |
| CI | GitHub Actions (owner, 2026-09-26) | |
| Hosting / staging | Vercel + Supabase cloud (owner, 2026-09-26) | Native Next.js host, PR previews |
| Payments | Adapter + fake now; Paymob at position 05; fallback per Q5 | Brief §16: modular, swappable |
| Analytics + replay | posthog-js 1.434.15, posthog-node 5.54.1 (server-side events from position 05) | Brief §38; US cloud per owner |
| Server logs | @opentelemetry/sdk-logs 0.222.0, @opentelemetry/exporter-logs-otlp-http 0.222.0, @opentelemetry/api-logs 0.222.0, @opentelemetry/resources 2.11.0 → PostHog Logs | Owner decision 2026-09-27 |
| Errors | Sentry (EU), wired before G1 | |

**Directory layout**:

```
src/app/[locale]/        Next.js routes (public site, /portal, /admin), locale-aware
src/i18n/                next-intl routing + request config
messages/                en.json, ar.json (all user-facing strings)
src/config/              brand.ts (placeholder name/logo, en + ar), platform config (commission, hold TTL)
src/lib/supabase/        client.ts, server.ts, admin.ts (service role, server-only), database.types.ts
src/lib/payments/        PaymentProvider interface, fake provider; real provider at position 05
src/lib/email/           Email door (position 05)
src/lib/observability/   logger.ts (OTel → PostHog Logs), analytics.ts (typed event helpers, PII-free)
instrumentation.ts       Registers the OTel logger provider (Node runtime only)
supabase/migrations/     SQL migrations (the only way schema changes)
supabase/tests/          pgTAP tests
e2e/                     Playwright tests
```

## Build plan

1. Initialize Next.js 16 with TypeScript, Tailwind, ESLint, `src/` layout (move the wizard-created root `app/` and convert JS configs to TS), npm; exact versions;
   `packageManager`, `engines`. Satisfies **AC-1**, **AC-2**
2. Prettier, typecheck/format scripts, Vitest smoke test. Satisfies **AC-3**
3. Supabase CLI devDependency, `supabase init`, db scripts, pgTAP RLS meta-test. Satisfies **AC-4**,
   **AC-5**
4. `src/lib/supabase/` clients, session refresh, type generation. Satisfies **AC-7**, **AC-8**
5. Payment adapter interface + fake; config module (brand, commission, hold TTL). Satisfies **AC-9**,
   **AC-11**
6. Rule-4 lint rules with fixtures proving they fire. Satisfies **AC-6**
7. Tailwind `@theme` tokens, Inter, placeholder page using tokens and brand config; record chosen
   spacing/radius values in `ui-tokens.md`. Satisfies **AC-10**
8. `.env.example`, `.gitignore`, Claude deny rules, starter hooks. Satisfies **AC-12**, **AC-14**
8a. next-intl routing, `dir`/`lang`, message catalogs, physical-class CI check. Satisfies **AC-17**,
    **AC-18**
8b. PostHog client (proxy, pageviews, masked replay), OTel logs in `instrumentation.ts`, logger and
    analytics helpers with PII tests. Satisfies **AC-19**, **AC-20**, **AC-21**
9. Husky + lint-staged, CI workflow, Playwright smoke test at 390px in both locales. Satisfies **AC-13**
10. Create GitHub repo, Vercel project, Supabase cloud project **only when the owner says so**; wire
    staging and previews. Satisfies **AC-15**
11. Update `AGENTS.md` Commands, `code-standards.md` (layout, error handling, server/client
    boundary); run gate G0 on a clean clone. Satisfies **AC-16**

## Consequences

**Positive**:
- Rules 3 and 4 are mechanically enforced before any feature exists.
- Payment provider can be chosen late without blocking positions 01–04.
- Rebranding is a config change.
- RTL correctness is enforced by construction (logical classes), not by per-page review.

**Negative / tradeoffs**:
- Bilingual UI roughly doubles copy work and adds an Arabic check to every UI slice, inside an 11-day
  window.
- Local development requires Docker for Supabase.
- Coupled to Supabase auth/storage/client libraries.
- TypeScript 6 forgoes TS 7's native compiler speed until typescript-eslint catches up.
- pgTAP adds a second test language (SQL).

**Neutral**:
- Payment and email SDK versions are pinned later.

## Implementation notes (2026-09-27)

Deviations from the plan above, found while building; each is reflected in `AGENTS.md`:
- **ESLint 9.39.5, not 10.11.0**: eslint-config-next 16.3.6 bundles an eslint-plugin-react that calls
  `context.getFilename`, removed in ESLint 10. typescript-eslint comes transitively via eslint-config-next.
- **Supabase keys**: the new key system is used (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SECRET_KEY`); AC-6's lint rule blocks both `SUPABASE_SECRET_KEY` and the legacy
  `SUPABASE_SERVICE_ROLE_KEY` outside `admin.ts`.
- **Session refresh** lives in `src/proxy.ts` (Next 16's replacement for `middleware.ts`), composed
  with next-intl's locale routing; `getClaims()` validates/refreshes.
- **Local Supabase ports 553xx** so jawla runs alongside the owner's other local stack (543xx).
- **Local env**: `npm run db:env` writes the local stack's values to `.env.development.local`, so
  `next dev` never points at production.
- **AC-9 (payments)**: `PaymentProvider` + HMAC-signed fake provider; the fake is refused when
  `VERCEL_ENV=production`.
- **AC-19**: `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` (wizard's name) replaces the planned
  `NEXT_PUBLIC_POSTHOG_KEY`; the host is fixed to US cloud in the `/ingest` rewrites.
- Sentry example page and API route removed after verifying the Sentry setup.
- **AC-12**: Claude Code deny rules list env file names explicitly (root and `**/`) rather than a
  `.env.*` wildcard, because a wildcard would also deny `.env.example`; the guard hook blocks any
  shell command that names a secret env file, including globs.
- **Payments**: the fake provider is refused on preview as well as production deployments (its
  signing secret is public); previews will use the Paymob sandbox.

**Fresh-context review (2026-09-27, slice-reviewer):** no critical findings; 4 major findings fixed
before merge, each with a test that fails on the old behavior:
1. `proxy.ts` refreshed the session after next-intl had copied the request headers, so server
   components saw stale cookies (random logouts). Now refresh → route → copy cookies.
2. Rule-4 lint missed bracket/template/destructured key access, relative and dynamic imports.
3. PII scrubbing missed camelCase keys (`customerName`, `phoneNumber`).
4. AC-21 now tests the logger and analytics helpers, not only the scrub function.

Minor findings fixed in the same pass: callback body validated with Zod, wrong-length signatures,
guard-hook bypasses (globs, other read verbs, recursive grep, `rm` flag variants), matview check in
pgTAP, CSS-variable classes in the RTL check, localized 404 and bilingual global error, PostHog URL
param scrubbing, logger message redaction and single flush, safe `db:types`.

## Follow-up

- [x] Owner ratified this spec, 2026-09-27
- [ ] Owner creates or approves creating: GitHub repo, Vercel project, Supabase cloud project (region)
- [ ] At step 1, check whether Supabase and Next.js ship official agent skills; review before
      installing and record in `AGENTS.md` → Skills (approach §9 step 12)
