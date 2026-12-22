# SEO plan (position 15, spec 0018)

The target: top 5 to 6 on Google for **brand searches** ("Leal Egypt", an agency's name plus Leal) and
for **long tail searches** that name an activity and a place, in English and Arabic. Head terms
("Egypt tours") are not the target. Research and sources: `docs/research/2026-12-06-seo-research.md`.

`leal.world` is the only host. Every URL in markup, sitemaps, and pings uses it.

## 1. Owner checklist

| # | Step | When | Done |
|---|---|---|---|
| 1 | **Google Search Console:** add a **Domain** property for `leal.world`, verified by a DNS TXT record at the registrar | Now | ✅ 2026-12-07 (the TXT record was added by Claude on Vercel DNS, which serves `leal.world`; owner verified) |
| 2 | **Submit the sitemap** (`https://leal.world/sitemap.xml`) in Search Console | Only after the G3 wipe and the first real listings: the sitemap lists whatever is published | ✅ 2026-12-07 (submitted before the first listings; Google reads it again on its own, so new trips appear without resubmitting) |
| 3 | In Search Console, inspect the home page and the top trip pages and request indexing | After step 2 | Home and `/ar` requested 2026-12-07; trip pages once real listings exist |
| 4 | **Bing Webmaster Tools:** import the site from Search Console (one step) and submit the sitemap. ChatGPT search leans on Bing's index | After step 2 | ☐ |
| 5 | **Ahrefs Free** (formerly Ahrefs Webmaster Tools): verify the site (import from Search Console), run Site Audit, watch backlinks | After step 1 | ✅ 2026-12-07 (Site Audit health 100, 0 errors; its warnings fixed in PR #38: share image, longer titles and descriptions) |
| 6 | **Vercel redirect:** Project `jawla` → Settings → Domains → `jawla-coral.vercel.app` → redirect to `leal.world` (308). Then tell Claude, who runs the curl check (AC-17). If Vercel refuses, spec 0018 has a code fallback | Now | ✅ 2026-12-06 (set by Claude with the Vercel CLI; curl check passed) |
| 7 | **`INDEXNOW_KEY`:** generate 32 hex characters (`openssl rand -hex 16`), add it in Vercel → Environment Variables → **Production only**, redeploy, then open `https://leal.world/indexnow-key.txt`: it shows the key | Now | ✅ 2026-12-06 (set by Claude with the Vercel CLI; live from the next production deploy) |
| 8 | **Arabic text:** in Admin → Trips, fill "Arabic (optional)" for each real trip; in Admin → Destinations, the Arabic name. Empty fields show the English text | With the real listings | ☐ |
| 9 | **DataForSEO** (pay per call): create the account when the content work starts; the key stays in your user scope, never in the repo | Before the guides | ☐ |
| 10 | Ask each agency with a website to link to its Leal page (genuine links only; never buy links) | Ongoing | ☐ |

Not possible: a Google Business Profile for Leal itself (Google excludes online only businesses).
Agencies with real offices keep their own profiles and can link them to their Leal pages.

## 2. Starter keyword list

**Every volume is unverified** until DataForSEO (or the Search Console queries report) gives real
numbers. Track a long tail keyword only once Leal lists a trip that matches it: a page cannot rank for
a trip it does not have.

### Brand

| English | Arabic | Note |
|---|---|---|
| Leal Egypt | Leal مصر | "Leal" alone is a common word and surname; aim for "Leal Egypt" |
| leal.world | — | |
| Leal Egypt trips | رحلات Leal | |
| \<agency name\> Leal | \<اسم الوكالة\> Leal | One per listed agency |
| \<agency name\> \<destination\> | \<اسم الوكالة\> \<الوجهة\> | One per listed agency |

### Activity plus place (the six destinations)

| Destination | English | Arabic |
|---|---|---|
| Dahab (`/destinations/dahab`) | Dahab day trips; Blue Hole snorkeling trip Dahab; Colored Canyon trip from Dahab; Dahab desert safari | رحلات دهب؛ رحلة البلو هول دهب؛ رحلة الكانيون الملون من دهب؛ سفاري دهب |
| Siwa (`/destinations/siwa`) | Siwa Oasis tour; Siwa trip from Cairo; Great Sand Sea safari Siwa | رحلة سيوة؛ رحلات واحة سيوة؛ سفاري بحر الرمال الأعظم سيوة |
| Marsa Alam (`/destinations/marsa-alam`) | Marsa Alam snorkeling trip; Dolphin House trip Marsa Alam; Abu Dabbab snorkeling | رحلات مرسى علم؛ رحلة بيت الدلافين مرسى علم؛ سنوركل أبو دباب |
| Hurghada (`/destinations/hurghada`) | Hurghada desert safari; Giftun Island trip; Hurghada snorkeling trip; Luxor day trip from Hurghada | رحلات الغردقة؛ سفاري الغردقة؛ رحلة جزيرة الجفتون؛ رحلة الأقصر من الغردقة |
| Luxor (`/destinations/luxor`) | Luxor day tour; Valley of the Kings tour; Luxor hot air balloon | رحلات الأقصر؛ رحلة وادي الملوك؛ رحلة البالون الطائر الأقصر |
| Aswan (`/destinations/aswan`) | Aswan day tour; Abu Simbel trip from Aswan; Philae Temple tour; Nubian village trip Aswan | رحلات أسوان؛ رحلة أبو سمبل من أسوان؛ زيارة معبد فيلة؛ رحلة القرية النوبية أسوان |

When the volumes come in, keep per destination the 3 to 5 keywords with real volume and a matching
trip, and record the numbers here with the date and the source.

## 3. Destination guide plan

Original text that makes each destination page worth ranking. Built in a **later slice** with its own
spec (storage, admin editing, both languages); nothing here is built yet.

- **Where it lives:** on the destination page itself (`/destinations/<slug>`), under the trips. No
  `/blog`, no new URL structure (brief §40).
- **Length and shape:** 600 to 1,200 words per language. Question style headings with a short direct
  answer under each (it helps AI answers too): when to go, how to get there, what the trips are, what
  to bring, how long trips take. No FAQ markup for Google (retired from its gallery).
- **Both languages:** an English and an Arabic version, each written for its readers, not a word for
  word translation.
- **Rule 2 limits:** describe, never rank. No "best", "top", or "number one" for a listed agency or
  trip; no invented statistics, quotes, or customer claims; no urgency ("selling fast").
- **Live facts stay live:** prices, seats, dates, and trip counts are never pasted into the text. The
  page shows them from the database; the guide links to the trips instead.
- **Approval:** Claude drafts in both languages (owner decision 3); the owner reads, edits, and
  approves each guide before it is published. Nothing is copied from agency sites, Viator, or other
  marketplaces.
- **Trip texts:** the same rules for AI drafted trip descriptions; the owner approves them before an
  admin saves them.

## 4. Measurement plan

Positions come from the Search Console **Performance** report (Search results, filter by query, last 28
days, average position), recorded **4, 8, and 12 weeks after the sitemap is submitted** (owner step 2).
Bing Webmaster Tools gives a second view. AI answers (ChatGPT, Perplexity, Google AI Overviews) are
checked by hand for the brand queries at the same dates.

Sitemap submitted on: ____

| Keyword | Language | Target page | Week 4 | Week 8 | Week 12 |
|---|---|---|---|---|---|
| Leal Egypt | en | `/` | | | |
| Leal مصر | ar | `/ar` | | | |
| \<agency name\> Leal | en | `/agencies/<slug>` | | | |
| Dahab day trips | en | `/destinations/dahab` | | | |
| رحلات دهب | ar | `/ar/destinations/dahab` | | | |
| Hurghada desert safari | en | `/destinations/hurghada` | | | |
| سفاري الغردقة | ar | `/ar/destinations/hurghada` | | | |
| Luxor day tour | en | `/destinations/luxor` | | | |
| رحلات الأقصر | ar | `/ar/destinations/luxor` | | | |

Add a row per keyword kept in section 2. At week 12, a keyword outside the top 10 with a matching trip
points at the page's text (the guide) or at links, not at the markup.

## 5. What position 15 built (spec 0018)

- Structured data (JSON-LD) on the home, trip, destination, and agency pages, from the same read as
  the page. Since spec 0022, a trip page with an offer carries `aggregateRating` from its published
  reviews (the page's numbers, only while reviews are on); never `review` nodes or agency ratings.
- Optional Arabic trip title, summary, description, and destination name, shown on `/ar` pages.
- IndexNow pings (Bing, Yandex) when a trip is published, edited, or hidden, or an agency is disabled
  or enabled; production only, with `INDEXNOW_KEY`.
- AI crawlers stay allowed (owner decision 5); no `llms.txt` (Google ignores it).

## 6. SEO and GEO plan, code part (owner 2026-12-22)

The owner's SEO and GEO plan (a Claude Doc, "Jawla SEO and GEO plan and workflow", §10) listed code
work; built on 2026-12-22:

- **IndexNow on every public change:** a date added, edited, or cancelled (and its price), a trip
  photo or video added, captioned, moved, or removed, and an agency's names, title, profile, logo, or
  media (`src/lib/seo/indexnow-pages.ts`). Only a published trip of an active agency, or an active
  agency, is announced; production only (`VERCEL_ENV` or `DEPLOY_ENV`, with `INDEXNOW_KEY`).
- **Accurate sitemap dates:** a trip's last changed date is the newest of its own edit, a date's
  change, and its newest photo (`api.trip_last_changes`, migration `trip_last_changes`); its
  destination, agency, and the lists follow it. A removed photo is not seen; the trip edit still is.
- **Offer dates:** `priceValidUntil` (the last open date with a seat, Cairo calendar day) on the
  trip's offer, and `offerCount` on a price range.

Not built, each needs the owner first: a facts block redesign of the trip page (the first screen
already shows duration, pickup, audience, and minimum age as chips beside the booking card, and the
page lists what is included and the cancellation terms), redirecting a replaced trip to its successor
(needs a field for the successor and an admin control), destination guides (own spec), a sitemap index
(only near 20,000 trips), and the Google Things to do feed (own spec). Owner steps of the plan stay in
§1 and in the Doc's §12.

