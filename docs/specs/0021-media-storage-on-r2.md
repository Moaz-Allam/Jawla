# 0021. Media storage on Cloudflare R2

**Date**: 2026-12-12
**Status**: In Progress (owner request 2026-12-12; built on the branch, waiting on the owner's Vercel
settings, fresh reviews, and the merge)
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
- CORS: `PUT` from `https://leal.world` and `https://www.leal.world`, headers `content-type` and
  `cache-control`. Previews cannot upload (staff never sign in on a preview anyway).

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
   for 10 minutes with `content-type`, `content-length`, and `cache-control`, so R2 refuses any other
   type or size. A video's poster is reserved with it (`posterBytes`). The browser PUTs straight to
   R2 (`src/lib/media/upload.ts`).
4. **Confirmation**: the add or set action HEADs each file in R2 and records the stored type and
   size through the service role (`api.confirm_media_upload`, refused when they differ from the
   reservation); only then does it insert, and the guard checks the confirmed ledger row.
5. **Deletes**: the database decides (`api.release_media_files`: an agency only in its own folders,
   never a file in use; `api.release_stale_media_uploads`: an agency's unused files over an hour old;
   `api.release_media_folder`: a deleted trip's folder, service role, only once the trip row is gone),
   returns the released keys, and the server deletes them in R2. A failed R2 delete leaves a harmless
   orphan. A browser that cannot finish an upload hands the paths back (`discardUploads`).
6. **Reads**: `mediaUrl` = `NEXT_PUBLIC_MEDIA_BASE_URL/<key>`; `mediaImagesConfig` and the CSP
   (`img-src`, `media-src`) take the media address, and `connect-src` the R2 upload origin. A Vercel
   production build without `NEXT_PUBLIC_MEDIA_BASE_URL` fails rather than point photos at the old
   bucket.
7. **Local, CI, and e2e**: local Supabase Storage's S3 endpoint (`STORAGE_S3_URL`, region `local`,
   bucket `media`) stands in for R2: `db:env` and `scripts/e2e.mjs` write `R2_ENDPOINT`,
   `R2_REGION`, `R2_BUCKET=media`, its local keys, and the bucket's public path as the media address.
   No new CI service.
8. **Scripts**: `showcase:seed/erase` upload and delete through `scripts/lib/r2.mjs` (its own SigV4
   signer, tested against the same AWS example) and keep the ledger in step; `--production` reads
   the R2 settings from `--env <file>`. G3: `2-wipe.sql` clears the ledger's `trips/` and
   `agencies/` rows; the files go in the Cloudflare dashboard (`docs/launch-checklist.md`).

Known limits, accepted: within its 10 minutes a signed upload can be repeated by its own uploader
with a file of the same type and size (their own file); a PUT repeated after the file was released
leaves an orphan in R2. An admin's abandoned reservations are not swept (agencies' are).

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
  or over the quota is refused. **Done** (pgTAP 020, 082, 083, 175, 177; unit).
- AC-4: a media row cannot be registered for a file that is not confirmed in storage with the
  expected size and type. **Done** (pgTAP 082, 177).
- AC-5: all 64 existing objects are in R2 under the same keys; no database path changed. **Done**
  (checked by size, type, and MD5).
- AC-6: no file in use can be deleted through the release functions, even by an admin. **Done**
  (pgTAP 177).
