# 0027. Media storage on Cloudflare R2

**Date**: 2026-12-12
**Status**: Accepted (owner request 2026-12-12; owner's R2 settings set and merge asked for
2026-12-22)
**Branch**: `claude/practical-darwin-o33jzr` (on top of `claude/modest-volta-g7bkpj`)

## Summary

The owner asked (2026-12-12) to move the public `media` bucket (64 files, 24.7 MB on 2026-12-12)
from Supabase Storage to Cloudflare R2, serve it from a public R2 address, and copy the existing
files. The private `verification` bucket (agency documents, rule 3) is out of scope and stays in
Supabase Storage. Same day, also asked: indexes for the two unindexed foreign keys on
`public.cancellation_requests` (migration `cancellation_requests_fk_indexes`).

## What was found (2026-12-12)

- **Every database reference is a bare object key**, never a URL: `agencies.logo_path` (4),
  `agency_media.storage_path`/`poster_path` (18), `trip_media.storage_path`/`poster_path` (36),
  `destinations.image_path` (6), `site_settings.hero_image_path` (0). 64 references, 64 objects.
  **Decision: R2 keeps the same keys**, so the copy needed no database update.
- Supabase Storage was more than a file store here. The database checked uploads through
  `storage.objects`: the media and logo guards refused a row whose file was missing or of the wrong
  type or size (`upload_missing`); storage policies limited an agency login to its own folders and 4
  unused files, and refused deleting a file still in use. R2 has no such hooks, so these checks
  moved into the database's own media ledger (below).

## Done on 2026-12-12 (through the Cloudflare API, with the owner's token)

- Bucket `leal-media` (location Eastern Europe) on the owner's account `dc718d72…3b`.
- All 64 files copied under the same keys, each with its content type and
  `Cache-Control: public, max-age=31536000, immutable`; checked: 64 of 64 present, sizes and types
  match, MD5 equals the ETag for every file.
- Public address: `https://pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev` (the token sees no zone:
  `leal.world` is not on Cloudflare DNS, so a custom domain is a later owner step; Cloudflare rate
  limits `r2.dev`, fine at pilot traffic).
- CORS: `PUT` from `https://leal.world` and `https://www.leal.world`, headers `content-type`,
  `cache-control`, and `if-none-match` (added after the security review). Checked with a real
  preflight to R2: the site's origin gets the three headers, any other origin a 403. Previews cannot
  upload (staff never sign in on a preview anyway).

## Design (built)

1. **Doors (rule 4)**: `src/lib/storage/r2-location.ts` alone reads `R2_ACCOUNT_ID`, `R2_BUCKET`,
   `R2_ENDPOINT`, `R2_REGION` (no secret; next.config.ts reads it for the CSP);
   `src/lib/storage/r2.ts` (server only) alone reads `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
   (lint enforced). It signs SigV4 presigned URLs with `node:crypto` (no SDK, no new dependency),
   tested against AWS's published example, and offers a signed upload, HEAD, and DELETE.
2. **Ledger**: `private.media_objects` (name, content type, byte size, reserved by, reserved at,
   confirmed at), no grants, row level security on. The migration backfills it from
   `storage.objects` (confirmed). The guards (`guard_trip_media`, `guard_agency_media`,
   `guard_agencies`, `guard_destinations`, `guard_site_settings`) now read the ledger and accept only
   **confirmed** rows with the right type and size; the nine `media%` storage policies are dropped.
3. **Uploads** (`src/lib/media/server.ts`): the prepare action reserves each key in the caller's own
   session (`api.reserve_media_upload`: folder and ownership, per kind type and size, name not taken
   or in use, an agency login's 4 unused files; advisory lock per agency), then returns a PUT signed
   for 5 minutes with `content-type`, `content-length`, `cache-control`, and `if-none-match: *`, so
   R2 refuses any other type or size and writes only when no object has the key (R2 evaluates it
   atomically, per its S3 compatibility page): the URL can never replace a stored file. A video's
   poster is reserved with it (`posterBytes`) and uploaded first. The browser PUTs straight to R2
   (`src/lib/media/upload.ts`).
4. **Confirmation**: the add or set action HEADs each file in R2 and records the stored type and
   size through the service role (`api.confirm_media_upload`, refused when they differ from the
   reservation); a file R2 stores with a `Content-Encoding` or `Content-Disposition` (headers the
   site never sets, which an uploader could add unsigned) is never confirmed. Each file is checked
   on its own. Only then does the action insert, and the guard checks the confirmed ledger row,
   locked for share until the insert commits.
5. **Deletes**: the database decides (`api.release_media_files`: an agency only in its own folders,
   never a file in use; `api.release_stale_media_uploads`: unused files reserved over 30 minutes ago,
   an agency login in its agency's and its trips' folders and the folders of deleted trips it
   reserved in, an admin in every folder; `api.release_media_folder`: a deleted trip's folder,
   service role, only once the trip row is gone), returns the released keys, and the server deletes
   them in R2. **No release removes a row reserved under 30 minutes ago**
   (`private.media_release_hold`, longer than the URL's 5 minutes plus a slow upload): such a row
   keeps counting toward the 4 unused uploads and goes with a later sweep, so no file can land in R2
   after its record is gone. Each release locks its rows, then re-checks "in use" in a new statement,
   so a release and a registration of the same file never both succeed (checked by hand in two
   sessions, both orders). A failed R2 delete leaves a harmless orphan. A browser that cannot finish
   an upload hands the paths back (`discardUploads`).
6. **Reads**: `mediaUrl` = `NEXT_PUBLIC_MEDIA_BASE_URL/<key>`; `mediaImagesConfig` and the CSP
   (`img-src`, `media-src`) take the media address, and `connect-src` the R2 upload origin. A Vercel
   production build without `NEXT_PUBLIC_MEDIA_BASE_URL` or a valid `R2_ACCOUNT_ID` fails rather
   than point photos at the old bucket or block every upload. Signed R2 addresses never reach Sentry,
   PostHog, or a replay with their signature (`X-Amz-Signature`, `X-Amz-Credential` in
   `SENSITIVE_PARAMS`).
7. **Local, CI, and e2e**: local Supabase Storage's S3 endpoint (`STORAGE_S3_URL`, region `local`,
   bucket `media`) stands in for R2: `db:env` and `scripts/e2e.mjs` write `R2_ENDPOINT`,
   `R2_REGION`, `R2_BUCKET=media`, its local keys, and the bucket's public path as the media address.
   No new CI service. The stand-in accepts `if-none-match` but does not enforce it, and does not
   store `Content-Encoding`; those two checks rest on R2 itself.
8. **Scripts**: `showcase:seed/erase` upload and delete through `scripts/lib/r2.mjs` (its own SigV4
   signer, tested against the same AWS example) and keep the ledger in step; `--production` reads
   the R2 settings from `--env <file>`. G3: `2-wipe.sql` clears the ledger's `trips/` and
   `agencies/` rows; the files go in the Cloudflare dashboard (`docs/launch-checklist.md`).

Security review 2026-12-12 (`docs/reviews/2026-12-12-0027-security-review.md`): one Medium
(a discard released a reservation while its URL still worked, so an agency could place unlimited
files R2 had no record of) and four Lows (a URL could overwrite a confirmed file; unsigned served
headers; a release racing a registration; a backfill that could stop the migration), all fixed as
described above, with pgTAP for each rule. Slice review the same day
(`docs/reviews/2026-12-12-0027-slice-review.md`): its findings are fixed too.

Known limits, accepted: an upload that is still arriving 30 minutes after its URL was signed (a
deliberately slow one) could land after the sweep removed its record. Nothing lists the bucket to
find such orphans yet; the count of stored files is on the Cloudflare dashboard.

## Rebased and merged (2026-12-22)

- Renumbered from 0021 (that number went to the sign in email spec on `main`); the migrations are
  renamed `20261222160000_cancellation_requests_fk_indexes` and `20261222160100_media_on_r2` so they
  run after every migration already live. The media guards are the live bodies with only their
  storage lookups moved to the ledger: they keep `private.media_limit` (migration `media_limits`)
  and the photo credit rule (migration `destination_image_credit`, spec 0026). pgTAP 023, 081, and
  186 now set up files in the ledger.
- A production build on either host needs the R2 settings (`VERCEL_ENV` or `DEPLOY_ENV`).
- `npm run destinations:photos` uploads to R2 and records the ledger (`--env <file>` with
  `--production`).
- 42 files uploaded to Supabase after the first copy were not in R2. Admin → Home page → Photo
  storage → "Copy files to R2" copies every file the site uses from the old public bucket to R2,
  server to server (`src/lib/media/legacy-copy.ts`): it only adds (the signed PUT carries
  `If-None-Match: *`), changes nothing in the database, and copies nothing when run again.
- Owner 2026-12-22: the R2 token (Object Read & Write, `leal-media` only) and the five settings are
  on Hostinger and Vercel (Production).

## Owner steps

1. **Before the merge** (the migration goes live with it): Cloudflare → R2 → Manage API tokens →
   Create token, Object Read & Write, bucket `leal-media` only. In Vercel (Production and Preview):
   `R2_ACCOUNT_ID=dc718d72ff1b2d9783c0995d5a989d3b`, `R2_BUCKET=leal-media`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` (Sensitive), and
   `NEXT_PUBLIC_MEDIA_BASE_URL=https://pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev`. Never paste the
   keys in chat.
2. Right before the merge: copy any file uploaded to Supabase `media` since 2026-12-12 (the
   migration's ledger backfill reads `storage.objects` at merge time; a file missing in R2 would
   show broken). Claude can re-run the incremental copy.
3. After the merge: open a trip page and the portal, upload one photo, check it shows.
4. A week later: empty the Supabase `media` bucket (`scripts/g3/1-count.sql` counts what is left).
5. Later, optional: move `leal.world` DNS to Cloudflare and connect `media.leal.world` to the bucket
   (then change `NEXT_PUBLIC_MEDIA_BASE_URL`; the keys stay).

## Acceptance criteria

- AC-1: one door signs R2 requests; the R2 settings are a lint error anywhere else; the signer
  matches AWS's example. **Done** (unit).
- AC-2: every public image and video loads from the media address; the CSP and image resizing allow
  it. **Done** (unit; e2e on the local stand-in).
- AC-3: an upload of the wrong type or size, to another agency's folder, of a taken or in-use name,
  or over the quota is refused; a release never removes another agency's file or a row within the
  hold. **Done** (pgTAP 020, 082, 083, 175, 177; unit).
- AC-4: a media row cannot be registered for a file that is not confirmed in storage with the
  expected size and type. **Done** (pgTAP 082, 177).
- AC-5: all 64 existing objects are in R2 under the same keys; no database path changed. **Done**
  (checked by size, type, and MD5).
- AC-6: no file in use can be deleted through the release functions, even by an admin: a media
  row's file or poster, a logo, a destination image, the hero image. **Done** (pgTAP 177; the race
  with a registration checked in two sessions).
