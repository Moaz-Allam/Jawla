# 0003. Trips, media, and the public trip page: rationale

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: position 02 grew during design. Beyond trips and media, the owner added agency public profile fields, private agency contacts with a portal card, an AI summary button on a new vendor (OpenRouter), JSON-LD with a sitemap, and a full screen photo viewer. With 13 positions in 14 days, one large slice risks blocking position 03 (departures, P0). The spec therefore splits the work into 02a (everything needed to sell a trip) and 02b (the additions), with one migration in 02a so 02b is pure application work that can slip or be cut without touching the schema.

Position 02 is the first public, sales facing page (brief §6 calls the trip details page "the most important sales page"). It needs real photos and, when available, real videos (brief §6), on phones first, with responsive images, lazy loading, compression, video thumbnails instead of autoloading video, and no autoplay on mobile (brief §33). Open question Q11 (where media lives, how it is optimized, how video is hosted) blocked the spec.

Forces:
- **Stack and plans**: Next.js on Vercel Hobby and Supabase Free until gate G3 (owner decision). Supabase Free: 1 GB storage, 50 MB per file, no image transformations (Pro only). Vercel functions reject request bodies over 4.5 MB, so files cannot pass through server actions.
- **Rules**: rule 2 (nothing sold is invented; mandatory costs never hidden), rule 3 (agency contacts never public; RLS is the gate), rule 4 (one door per risky system), rule 7 (publish and unpublish audited).
- **Onboarding**: our team creates every listing (brief §25), from phone photos and clips agencies send, often HEIC photos and HEVC videos from iPhones.
- **Later positions** depend on this data: departures (03) attach to trips; filters (06) need destination, price, duration; comparison (09) needs transport, meals, accommodation, inclusions, and pickup as facts; the agency page (08) needs profile fields.
- **Schedule**: launch October 21, 2026; P1 cut order 09, then 08.

## Options considered

### Option 1: Supabase Storage plus Next.js image resizing, MP4 video in the same bucket

One public bucket for photos and videos; Next.js `<Image>` on Vercel serves resized WebP or AVIF; videos are MP4 files with a poster image that load only when tapped.

**Pros**: no new vendor, secret, or door; storage policies sit next to the RLS the team already tests; works on the free plans today.
**Cons**: no adaptive video streaming; video plays count against Supabase egress; Vercel's resize quota on Hobby is finite.

### Option 2: Supabase Storage for photos, YouTube links for video

Photos as in option 1; admins paste unlisted YouTube links, shown as a thumbnail that loads the privacy enhanced player on tap.

**Pros**: zero video bandwidth for us; adaptive quality on slow networks.
**Cons**: someone must run a YouTube channel; YouTube branding and suggestions; Google sees viewers after the tap; admin "upload video" (brief §24) becomes "paste a link".

### Option 3: Cloudinary for photos and video

A media CDN handles upload, format, resizing, and adaptive video.

**Pros**: the strongest media pipeline; one tool for both kinds.
**Cons**: new vendor, account, API secret, and a new rule 4 door; another policy surface outside RLS; setup time on a tight schedule.

### Option 4: Supabase Storage for photos, a streaming service for video

Photos as in option 1; video through Mux, Cloudflare Stream, or Bunny Stream.

**Pros**: adaptive streaming, the best experience on Egyptian mobile networks.
**Cons**: paid, a new vendor and secret, webhook or polling for processing status, more build time for a feature the brief marks "if available".

Variants rejected inside option 1: Supabase's own image transformations (Pro only, unusable before G3), and making fixed sizes at upload with sharp (more code, and uploads still bypass the server because of the 4.5 MB limit).

## Rationale

Option 1 wins on the forces that matter now: it adds nothing to operate, works on the free plans, and keeps every access rule in Postgres where rules 3 and 7 are already proven by pgTAP. The weaknesses are about volume (egress, resize quota, no adaptive streaming), and the pilot has little volume; gate G3 moves to paid plans and is the natural point to revisit. Browser side shrinking (2400 pixels, JPEG) cuts the stored size of a phone photo by roughly ten times, which protects the 1 GB free storage and the resize quota, and strips location metadata as a side effect. YouTube (option 2) was the strongest alternative for video, but it moves viewers to a third party and changes the admin flow the brief describes.

The owner's additions were weighed against the brief. The AI summary is outside the brief (§40 "anything not explicitly included"); the owner asked for it in chat, so it is in scope, but rule 2 shapes it: a model can state facts the agency never gave ("lunch included"), so the AI only suggests text into an editable field, a human saves it, and a summary stays required to publish whether or not the AI works. Making the AI a rule 4 door keeps the secret and the outbound call in one lint enforced place, and keeps the model id in configuration because free models come and go. Indexing before launch was the owner's choice against the recommendation; the cost is that test trips may appear in search results until G3 wipes them.

### Calls made without asking (pick, why, runner up)

- **Upload path**: browser uploads straight to the bucket with the admin's session, after a server action hands out the path and before another records the row. Why: the 4.5 MB request limit, and RLS style storage policies already cover admins. Runner up: signed upload URLs (one more round trip, same result).
- **Photo shrinking in the browser**: max 2400 pixels, JPEG around quality 0.85, no new dependency (canvas). Why: storage and quota, and EXIF stripping. Runner up: upload originals and rely on resizing (fills 1 GB fast, keeps GPS data in public files).
- **Video poster**: captured from the video in the admin's browser at upload. Why: no server video tooling, and it doubles as a check that the file is readable. Runner up: admin uploads a poster by hand.
- **Public reads**: a cookie free client, so public pages always run as `anon`; anon gets column level grants and plain RLS policies (the trips policy checks the agency through a subquery that runs under anon's own RLS). Why: what renders is exactly what the public may see, with no elevated functions. Runner up: a view owned by a privileged role (bypasses RLS, flagged by Supabase's advisor).
- **Media row only for a real file**: the guard checks `storage.objects` for path, type, and size. Why: no row can point at a missing or oversized file. Runner up: trust the browser (a crafted call could reference anything).
- **Lists as JSON on the trip row** (owner confirmed): itinerary, extra costs, and other inclusions. Zod checks shapes; Postgres checks arrays, lengths, and that mandatory costs have amounts.
- **Status verb in the generic audit trigger**: a `status` change writes `<entity>.<new status>`. Why: rule 7 needs `trip.published` and `trip.unpublished`, and bookings and payments will reuse it. Runner up: a trips only trigger function.
- **Contacts audit without values**: the trigger lists only `updated_at`. Why: 0002 keeps personal data out of the audit log; the entry still says who changed contacts and when. Runner up: audit phone and email values (useful, but puts employee data in a permanent log).
- **Render on every request**: no caching of trip pages. Why: unpublish and edits show at once, position 03 adds live seats anyway, and traffic is small. Runner up: incremental static pages revalidated on save.
- **Image cache**: `minimumCacheTTL` 31 days and one year `cacheControl` on uploads, because paths are never reused. Why: fewer resizes on the Hobby quota.
- **Reordering**: the action rewrites positions one row at a time. Why: simple; a partial failure only leaves a tie that `created_at` breaks. Runner up: a database function swapping two rows atomically.
- **Orphan files**: logged, not swept. Why: rare, harmless, public bucket. Runner up: a cleanup job (cron) for a problem not yet seen.
- **AI call**: `POST` to OpenRouter's chat completions endpoint with a short English system prompt (only facts present in the input, no prices, max 155 characters), low temperature, 15 second timeout, at least 80 characters of description. Output trimmed and cut at a word boundary within 160 characters. Why: short, factual, cheap on free quotas.
- **Absolute URLs**: `VERCEL_PROJECT_PRODUCTION_URL`, which Vercel sets on every deployment, so no new variable; canonical URLs always point at production (previews are not indexed by Vercel).
- **Text limits, price range, duration rules**: chosen to fit real Egyptian trips (2.5 hour snorkel to 30 day tours) and the comparison table.
- **Split into 02a and 02b**: see the premise note.

### Cross check (2026-10-08)

A fresh context read of the draft (same model) found 13 decision gaps and 12 soundness issues; the owner had all recommended fixes applied. The load bearing ones: Supabase's default grants on new tables would have voided the column grants (now `revoke all` first, asserted in pgTAP); the trips guard let an API call clear the publish timestamps (unlocking slug and delete) and let edits empty a published trip (now pinned and checked on every update while published); `trip_media` rows could be moved between trips or change kind (now only `position` and `caption` are updatable); the audit action format would have rejected uppercase states in later positions (verb now lowercased); trip pages could have been cached so an unpublish would not 404 at once (now `await connection()`). Owner picks from the same pass: extra costs are paid on site and carry a unit (per person or per booking); Arabic pages use Western digits; videos are capped at 25 MB to keep single uploads reliable on mobile data.

### Model check (2026-10-08)

The owner ran a throwaway script against `dots-studio/dots-3-note-preview:free` with the planned prompt. It answered in 2.5 to 3.5 seconds at zero cost, but it is a reasoning model: with `max_tokens` 120 and 1000 the whole budget went to reasoning and `content` came back empty (`finish_reason` `length`); on a second description it finished with a good 115 character summary that stated only facts from the input (no invented meals, no contact placeholders repeated). Consequences: the action raises `max_tokens`, asks for low reasoning effort, and treats an empty answer as `ai_unavailable`; a free model without a reasoning phase would be more reliable. This affects only slice 02b.

### Discovery search (2026-10-08)

A read only web search for OpenRouter Agent Skills and MCP servers found one community skill (Composio "OpenRouter Automation", markdown only, requires Rube MCP and a Composio account, source repository and license not shown; declined by the owner after review) and one community MCP server (`@th3nolo/openrouter-mcp`, an executable Node package; the owner will connect it themselves if wanted). The same search reported OpenRouter's free model limits (20 requests a minute; 50 a day, or 1000 a day after a 10 USD credit purchase), a separate privacy setting that must allow free model routing, and the endpoint `POST https://openrouter.ai/api/v1/chat/completions` with a bearer key. Verify these against OpenRouter's documentation before task 12.
