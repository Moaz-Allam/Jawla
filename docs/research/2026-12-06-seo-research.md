# SEO research for position 15 (search visibility)

*2026-12-06, owner request: "make my website visible at least the 5th or the 6th result on search
engines". Research only, nothing built. The next step is a spec (`/architect`), after the owner's
decisions at the end. Brief §34 asked only for the basics and §41 parks "more advanced SEO" in P2;
the owner brought it forward as position 15.*

## 1. The honest target

"5th or 6th" depends on the search. Three kinds of search, three different outlooks:

| Search | Example | Outlook for a new domain |
|---|---|---|
| Brand | "Leal Egypt", "leal.world", "<agency name> Leal" | Page 1 within weeks of being indexed. "Leal" alone is a common word and surname, so aim for "Leal Egypt" |
| Long tail: activity + place, either language | "Dahab Blue Hole snorkeling trip", "Luxor day trip from Hurghada", "رحلة سفاري الغردقة" | Top 5 to 10 is realistic in about 2 to 6 months, with one strong page per trip and per destination |
| Head terms | "Egypt tours", "Hurghada excursions" | Viator, GetYourGuide, Tripadvisor, and Klook hold these. Expect 12+ months and real links; don't plan on it |

General SEO timelines agree: low competition terms in about 2 to 3 months, real results in 4 to 12,
and new sites move slower than established ones. Long tail and city specific searches are where a
new site can win. So position 15 aims at brand and long tail searches in English and Arabic, and
measures positions for a fixed keyword list.

## 2. What is already built (brief §34, positions 02a, 06a, 08a)

- Server rendered pages, each with its own title, description, Open Graph title, description, and
  image.
- Canonical URLs, plus `en`, `ar`, and `x-default` alternates on every public page. This meets Google's
  rules: each version lists itself and the others, with full URLs.
- `sitemap.xml` built from the live, visible trips (home, listing, agencies, destinations, trips,
  legal pages), with alternates.
- `robots.txt` that blocks staff, checkout, booking, account, and API paths.
- `www.leal.world` redirects to `leal.world` (308). Vercel Speed Insights is on.

## 3. Gaps found on the live site (2026-12-06)

1. **`jawla-coral.vercel.app` (the project's Vercel production alias) serves the whole site (200)
   instead of redirecting.** That makes a duplicate host. The canonical tags point at leal.world,
   which limits the harm, but a redirect is cleaner. Owner step: Vercel → Domains → redirect it to
   `leal.world`. *(Corrected 2026-12-06: this line first named `jawla.vercel.app`, which belongs to
   someone else's project, "Jawla Player"; tracker S2.)*
2. **No structured data (JSON-LD) anywhere.**
3. **Not in Google Search Console or Bing Webmaster Tools yet** (tracker S12).
4. **The sitemap lists test trips until the G3 wipe.** Submit it only after the real listings are in.
5. **Thin pages to check in the audit:** destination and agency pages may carry little unique text
   beyond their trip cards.

## 4. Recommendations, in order

### A. Free owner steps after launch (an hour, the biggest win for the effort)

- **Google Search Console:** a Domain property verified by a DNS TXT record. Submit the sitemap after
  the real listings are in. Inspect the home page and the top trips. Keep the site included in
  generative AI features. The Generative AI performance report measures AI Overviews and AI Mode.
- **Bing Webmaster Tools:** import from Search Console in one step and submit the sitemap. ChatGPT's
  search leans on Bing's index, per the AI search sources below.
- **Ahrefs Free** (formerly Ahrefs Webmaster Tools): free for a verified site. Site Audit covers 170+
  technical issues (5,000 pages a month), and Site Explorer shows your backlinks.
- **The `jawla-coral.vercel.app` redirect** (gap 1).
- **Google Business Profile: Leal itself is not eligible.** Google excludes online only businesses
  that neither have a place customers visit nor visit customers. Agencies with real offices should
  keep their own profiles and link them to their Leal pages.

### B. Code (position 15, a small slice)

- **JSON-LD, only types in Google's search gallery** (25 features; none for tours or trips):
  - home: `Organization` (name, logo, social profiles in `sameAs`) and `WebSite`;
  - trip, destination, and agency pages: `BreadcrumbList`;
  - trip pages: `Product` with an `Offer` (EGP price, availability) for the Product snippet. Google
    does not promise tours this rich result. Add the schema.org `TouristTrip` type too: other search
    engines and AI tools can read it, though Google shows no rich result for it;
  - trip videos: `VideoObject`; photos: image metadata;
  - **no ratings or reviews markup until real reviews exist** (rule 2: nothing sold is invented);
  - agencies: `Organization`, or `LocalBusiness` only for an agency with a real address.
  - How, per the Next.js 16 guide in `node_modules/next/dist/docs/01-app/02-guides/json-ld.md`: a
    `<script type="application/ld+json">` in the page, with `JSON.stringify(...).replace(/</g,
    "\\u003c")` (rule 11). Build it on the server from the same anonymous read as the page, so prices
    match (rule 2). `schema-dts` typing is optional (a pinned dev dependency). The CSP does not block
    it: a JSON-LD script is data, not code that runs.
  - Tests: unit tests of the builders, then Google's Rich Results Test on a preview.
- **IndexNow:** a key file, plus a ping when a trip is published, changed, or hidden. It reaches Bing
  and Yandex, not Google. Small.
- **Arabic pages carry Arabic text.** Google detects a page's language from its content, not from
  `lang` or hreflang. An `/ar` page with English trip text competes poorly for Arabic searches.
- **Core Web Vitals:** read the field data (Search Console, Speed Insights) once there is traffic. Fix
  the trip page's largest image first if it is slow.

### C. Content (what actually ranks)

- **Destination guides:** each destination page gets 600 to 1,200 words of useful original text:
  when to go, getting there, and what trips cost, using the live data. Use question style headings
  with a short answer under each; that helps AI answers too. FAQ rich results are no longer in
  Google's gallery.
- **Trip pages:** original descriptions (not copied from the agency's own site or from Viator, which
  is duplicate content), itinerary, what's included, meeting point, duration, and real photos (S17).
- **Hubs:** "Things to do in Hurghada" links to its trips and back.
- **Rule 2 applies to content:** guides describe, they never call a listed agency or trip "best".
- **Keyword research:** Google Keyword Planner (free with an Ads account), the Search Console queries
  report after 2 to 4 weeks, Ahrefs' free keyword tools, or DataForSEO (pay per call) for search
  volumes in Egypt, in English and Arabic.

### D. Links and mentions (authority)

- **Agencies link to their Leal page.** This is a marketplace's natural source of backlinks. A
  "Book us on Leal" or Verified Provider badge for agency websites is a new feature, so it needs the
  owner's go (brief §40).
- A launch story in Egyptian startup and tourism press, travel bloggers, and partners.
- Social profiles listed in `Organization` `sameAs`.
- Genuine mentions only. Paid links break Google's spam policies.

### E. AI search (ChatGPT, Perplexity, Claude, Google AI Overviews)

- **Google:** AI Overviews and AI Mode use the normal ranking systems. Google's guide: "You don't need
  to create new machine readable files, AI text files, markup, or Markdown to appear in Google Search";
  `llms.txt` is "completely fine" for other services, but Google ignores it.
- **ChatGPT and Perplexity** draw on Bing's index and on third party mentions. Their search crawlers
  are allowed today (`User-Agent: *` / `Allow: /`).
- **Owner choice:** allow or block AI training crawlers (`GPTBot`, `Google-Extended`, `ClaudeBot`)
  separately from the search crawlers.
- `llms.txt`: optional and cheap; low value.

### F. Google Things to Do (later, not position 15)

Google shows bookable tours in Search and Maps through **connectivity partners**. Google recommends a
partner for operators and for reservation systems with fewer than 100 operators. One source says Google
no longer admits partners below about 100 activities. Revisit once Leal lists many trips: either join
through a partner or apply to become one.

## 5. Claude Code tooling

**Skills.** This project vendors skills (markdown only, reviewed line by line) and declined plugins
that add hooks, agents, and data sent out (`vercel/vercel-plugin`, 2026-09-27). Checked on their
GitHub pages:

| Pack | Size and trust | What it adds | Fit here |
|---|---|---|---|
| `coreyhaines31/marketingskills` | 64.7k stars, MIT | About 54 skills, incl. `seo-audit`, `schema`, `ai-seo`, `content-strategy` | **Recommended:** vendor just those four `SKILL.md` files after review; skip the `npx skills add` installer |
| `AgriciDaniel/claude-seo` | 34.9k stars, MIT | 29 sub-skills, 20 sub-agents, hooks that run automatically, headless Chromium and a Python env, extensions that write MCP entries to `~/.claude.json` | Too heavy for the project setup, for the same reasons as the Vercel plugin. Its hreflang and schema references are worth reading |
| `saizul/seo-audit-skills` | 0 stars, MIT, 4 commits | 9 skills with offline Python scripts (standard library, no keys): technical audit, schema, hreflang, Core Web Vitals, llms.txt, content brief | Nice design, but almost no outside review; read the scripts before any use |

**MCP servers:**

| Need | Server | Notes |
|---|---|---|
| Our Search Console data | No official Google server. Community: `AminForou/mcp-gsc` (the most used: local, free, your own Google credentials) or `saurabhsharma2u/search-console-mcp` (Search Console + Bing + GA4) | **Recommended** once Search Console has 2 to 4 weeks of data. Read only scope, code reviewed, version pinned, user scope (not committed) |
| Keyword and backlink data | **DataForSEO** (official, open source, pay per call, no subscription); Ahrefs (official remote server, paid plans from Lite, about $129 a month per one source); Semrush (official, uses API units of a paid plan) | **DataForSEO recommended** for a pilot: a few dollars of keyword volumes when the content work starts |
| Traffic, speed, errors | Already connected: PostHog, Vercel, Sentry | No change |

**Free tools:** Google Search Console, Bing Webmaster Tools, Ahrefs Free, PageSpeed Insights and
Lighthouse, Rich Results Test, Schema Markup Validator, Google Keyword Planner, Google Trends.

## 6. Proposed position 15 shape (for the spec)

- **15a, code:** JSON-LD builders (organization and site, breadcrumbs, trip product with offer and
  `TouristTrip`, agency, video), IndexNow pings, tests. Plus the `jawla-coral.vercel.app` redirect if it is
  done in code rather than in Vercel.
- **15b, owner and content:** Search Console, Bing, Ahrefs Free; a keyword list in English and
  Arabic; destination guides and trip texts; asking agencies for links.
- **Measure:** Search Console positions for the keyword list at 4, 8, and 12 weeks.

## 7. Decisions for the owner

1. Skills: vendor four markdown skills from `marketingskills` (recommended), or install the
   `claude-seo` plugin.
2. Paid keyword data: DataForSEO pay per call (recommended), Ahrefs Lite, or none.
3. Who writes the destination guides and trip texts, in English and Arabic (AI drafts reviewed by a
   person are fine; copying is not).
4. The agency badge or backlink feature: it is beyond the brief, so it needs your go.
5. AI training crawlers: allow or block (the search crawlers stay allowed either way).
6. Leal's social profiles to list.

## Sources

- Google: [structured data search gallery](https://developers.google.com/search/docs/appearance/structured-data/search-gallery),
  [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features),
  [localized versions (hreflang)](https://developers.google.com/search/docs/specialty/international/localized-versions),
  [Product structured data](https://developers.google.com/search/docs/advanced/structured-data/product),
  [Business Profile eligibility](https://support.google.com/business/answer/13763036),
  [Things to do on Google](https://support.google.com/google-ads/answer/10723429?hl=en),
  [succeeding in AI search (blog)](https://developers.google.com/search/blog/2025/05/succeeding-in-ai-search)
- Things to Do in practice: [Peek](https://www.peekpro.com/blog/google-things-to-do),
  [FareHarbor](https://marketing.fareharbor.com/blog/want-more-direct-bookings-take-advantage-of-fareharbors-google-things-to-do-integration/),
  [Tourpreneur](https://tourpreneur.com/everything-google-things-to-do-can-do-for-your-tours/),
  [Samba](https://www.sambahq.com/blog/google-things-to-do)
- Timelines: [Search Engine Land](https://searchengineland.com/guide/how-long-does-seo-take-to-work),
  [SE Ranking](https://seranking.com/blog/how-long-does-seo-take/), [seo.com](https://www.seo.com/blog/how-long-does-seo-take)
- AI search: [Superlines](https://www.superlines.io/articles/ai-mode-vs-ai-overviews-vs-chatgpt-how-ai-search-platforms-compare/),
  [Clarity Digital](https://claritydigital.agency/blog/how-to-optimize-for-every-major-ai-search-platform-2026)
- IndexNow: [Bing getting started](https://bing.com/indexnow/getstarted), [indexnow.org FAQ](https://indexnow.org/faq),
  [freeCodeCamp Next.js guide](https://www.freecodecamp.org/news/how-to-index-nextjs-pages-with-indexnow/)
- Ahrefs Free: [ahrefs.com/webmaster-tools](https://ahrefs.com/webmaster-tools/)
- Skills: [claude-seo](https://github.com/AgricIDaniel/claude-seo), [seo-audit-skills](https://github.com/saizul/seo-audit-skills),
  [marketingskills](https://github.com/coreyhaines31/marketingskills),
  [awesome-seo-agent-skills](https://github.com/RankSpotAI/awesome-seo-agent-skills)
- MCP servers: [PopMCP](https://www.popmcp.com/blog/best-seo-mcp-servers/),
  [InstaWP](https://instawp.com/best-seo-mcp-servers/), [Paralect](https://www.paralect.com/mcp/top-marketing-mcp-servers),
  [search-console-mcp](https://github.com/saurabhsharma2u/search-console-mcp)
