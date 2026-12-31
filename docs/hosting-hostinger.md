# Hosting on Hostinger, with Vercel as standby

Owner decision 2026-12-21: leal.world runs on Hostinger (Business plan, Node.js web app) with
Cloudflare's free plan in front. The Vercel project `jawla` keeps deploying from the same `main` and
stays ready as a standby: switching back is one DNS change. The database (Supabase), payments (XPay),
email (Resend), Sentry and PostHog do not move.

## What the code does on each host

| | Vercel (standby) | Hostinger (main) |
|---|---|---|
| Knows it is production from | `VERCEL_ENV` (set by Vercel) | `DEPLOY_ENV=production` |
| Production host from | `VERCEL_PROJECT_PRODUCTION_URL` | `SITE_HOST=leal.world` |
| Vercel Analytics, Speed Insights | on | off (Vercel only serves them) |
| Sentry tag `hosting` | `vercel` | `node` |
| Visitor address | `x-real-ip` | `CF-Connecting-IP` when the connection is from Cloudflare (`src/lib/bookings/client-address.ts`) |

Background jobs do not depend on the host: Supabase pg_cron calls `https://leal.world/api/cron/*`
(Vault `reconcile_url`, `fx_refresh_url`), so they reach whichever host leal.world points at. No
Hostinger cron job is needed. The longest request is 60 seconds (cron routes), under Hostinger's 120.

Hostinger limits (help pages, checked 2026-12-21): one request stops after 120 s; no always running
background workers; no inbound WebSockets; 120 processes shared by every site on the plan; builds stop
after 15 minutes; Node 18, 20, 22, 24. Hostinger applies `output: "standalone"` to Next.js itself.

## Phase 3: Hostinger app (owner)

1. hPanel → Websites → Add Website → "Push your code, we host it" → Connect with GitHub. Give the
   Hostinger GitHub App access to `Moaz-Allam/Jawla` only.
2. Repository `Moaz-Allam/Jawla`, branch `main`. Check the detected settings: framework Next.js,
   Node.js version **24**, package manager npm, build script `build`, output directory `.next`.
3. Use the temporary domain Hostinger offers for now (leal.world moves in Phase 5).
4. Environment variables (copy each value from Vercel → Project jawla → Settings → Environment
   Variables → Production; never paste them in chat):
   - New for Hostinger: `DEPLOY_ENV=production`, `SITE_HOST=leal.world`, `HOSTNAME=0.0.0.0`
   - Build: `NEXT_BUILD_CPUS=2` (static page workers; the builder shows 64 cores). With
     `DEPLOY_ENV` set outside Vercel, `npm run build` (`scripts/build.mjs`) builds with webpack:
     Turbopack stopped at "Creating an optimized production build" until the 15 minute limit
     three times on 2026-12-21, also with `TOKIO_WORKER_THREADS`, `RAYON_NUM_THREADS` and
     `UV_THREADPOOL_SIZE` capped (those three can stay or go). The `[build-info]` line in the
     build log shows the builder's cores, memory and limits
   - Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
   - Payments: `PAYMENT_PROVIDER=xpay`, `XPAY_SECRET_KEY`, `XPAY_WEBHOOK_SECRET`, and `XPAY_API_BASE`
     only if Vercel has it
   - Email: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`, `OPS_EMAIL`
   - Secrets that must equal Vercel's: `APP_HMAC_SECRET` (a new value breaks every booking link sent
     so far), `CRON_SECRET` (must equal Supabase Vault `reconcile_secret`)
   - Trip helper (spec 0038), only when it is tried: `TRIP_HELPER` (`admin`, later `on`), `WORKERS_AI_ACCOUNT_ID`,
     `WORKERS_AI_TOKEN`
   - Turnstile: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`
   - Analytics and errors: `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST`,
     `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`
   - Others: `NEXT_PUBLIC_SUPPORT_WHATSAPP`, `INDEXNOW_KEY`
   - Leave empty or delete (Hostinger copies them from `.env.example`): `LEAL_LOCAL_RUN`,
     `LOCAL_APP_ORIGIN`, `EMAIL_OUTBOX_DIR`, `NEXT_PUBLIC_POSTHOG_DEBUG`
   - A value Vercel shows as Sensitive cannot be read back: take it from its source (Supabase, XPay,
     Resend, Cloudflare Turnstile, Sentry). Only `CRON_SECRET` may be replaced, and then in Vercel,
     Hostinger and Vault together.
   - `HOSTNAME=0.0.0.0` matters: Next's standalone server binds to `HOSTNAME`, and with `127.0.0.1`
     or the machine's own name every English page loops on a redirect (checked locally 2026-12-21).
5. More actions (⋮) → **Turn off pull request previews**. Previews would get the production
   variables above and the production database.
6. Deploy. Builds run on every push to `main`, the same as Vercel.
7. Leave Hostinger's own CDN off for this site: Cloudflare does that job.

Check on the temporary domain: home, trips, destinations, agencies, about, terms, in English and
Arabic. Sign in and Reserve Now will not work there (Turnstile only accepts leal.world), which is
expected.

## Phase 4: Cloudflare in front (owner)

1. Create a free Cloudflare account → Add a domain → `leal.world` → Free plan.
2. Cloudflare scans the current DNS records. Compare them with the current DNS panel line by line
   and add any it missed, above all the email records: Resend's `send` MX and TXT, the
   `resend._domainkey` TXT, `_dmarc` TXT, any MX for a leal.world inbox, and the Google Search
   Console TXT. Mail records always stay "DNS only".
3. Keep the website records (`@` and `www`) pointing at Vercel for now, set to **DNS only** (grey
   cloud). Nothing changes for visitors yet.
4. At the registrar of leal.world, replace the nameservers with the two Cloudflare gives. Wait for
   Cloudflare to say the domain is Active (minutes to a few hours). Send a test email from the site
   (a sign-in code) to check Resend still works.
5. SSL/TLS → Overview → **Full (strict)**. Edge Certificates → Always Use HTTPS on.
6. Security: leave **Bot Fight Mode off**. XPay's webhook and Supabase's job calls are servers, not
   browsers, and Bot Fight Mode can block them on the free plan with no way to exempt a path.
7. Caching → Cache Rules (Free allows 10), in this order:
   1. "Cache public pages": hostname equals `leal.world`, method GET → Eligible for cache; Edge TTL
      "Use cache-control header if present, bypass cache if not"; Browser TTL "Respect origin".
      Only pages Next marks `s-maxage` are kept (home, destination and other cached public pages);
      dynamic pages send `no-store` and pass through.
   2. "Cache resized images": URI path starts with `/_next/image` → Eligible for cache; Edge TTL from
      origin.
   3. "Never cache private paths" (last, so it wins): Bypass cache when the URI path starts with any
      of `/api/`, `/admin`, `/portal`, `/account`, `/login`, `/staff`, `/checkout`, `/bookings`,
      `/sign-in`, `/monitoring`, `/ingest`, or the same under `/ar/`, or the Cookie header contains
      `sb-` (a signed in visitor), or the request has an `RSC` header.
   `/_next/static/*` files are cached by Cloudflare without a rule.

## Phase 5: switch leal.world (owner, with the standby kept)

1. hPanel → the Node.js site → connect the domain `leal.world` (and `www.leal.world`). Hostinger shows
   the IP address to point at, and may ask for a TXT record to prove the domain.
2. Cloudflare DNS: change `@` (A) to Hostinger's IP and `www` to `leal.world`, still **DNS only**.
   Wait until hPanel shows the free SSL certificate as active for leal.world.
3. Turn the cloud orange (**Proxied**) on `@` and `www`.
4. Vercel stays as it is: keep `leal.world` on the Vercel project so switching back needs no change
   there. For testing the standby, add `standby.leal.world` to the Vercel project and a DNS only
   CNAME `standby` → `cname.vercel-dns.com` in Cloudflare.
5. Nothing else changes: the XPay webhook (`https://leal.world/api/webhooks/xpay`), Supabase Auth's
   site and redirect URLs, Vault job URLs, Turnstile hostnames and Resend all use leal.world.

**Switch back to Vercel:** Cloudflare DNS → `@` A `76.76.21.21` and `www` CNAME
`cname.vercel-dns.com`, both DNS only. No data moves, so nothing is lost.

## Phase 6 and 7

Verification (every page EN and AR, sign in, a test booking up to XPay, webhook, jobs, email,
Sentry, uptime) and the head to head comparison with the Vercel standby run after the switch.
