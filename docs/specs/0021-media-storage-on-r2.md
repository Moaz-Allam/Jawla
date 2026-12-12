# 0021. Media storage on Cloudflare R2

**Date**: 2026-12-12
**Status**: Proposed (owner request 2026-12-12; slice 1 built, the rest waits on the owner steps and decisions below)
**Branch**: `claude/practical-darwin-o33jzr` (on top of `claude/modest-volta-g7bkpj`)

## Summary

The owner asked (2026-12-12) to move the public `media` bucket (64 files, 24.7 MB on 2026-12-12)
from Supabase Storage to Cloudflare R2, serve it from a public R2 domain or signed links, and copy
the existing files. The private `verification` bucket (agency documents, rule 3) is out of scope
and stays in Supabase Storage.

## What was found (2026-12-12)

- **Every database reference is a bare object key**, never a URL: `agencies.logo_path` (4),
  `agency_media.storage_path`/`poster_path` (18), `trip_media.storage_path`/`poster_path` (36),
  `destinations.image_path` (6), `site_settings.hero_image_path` (0). 64 references, 64 objects.
  **Decision: R2 keeps the same keys**, so the copy needs no database update and a rollback is a
  redeploy.
- Supabase Storage is more than a file store here. The database itself checks uploads through
  `storage.objects`: the `agency_media` and `trip_media` insert triggers refuse a row whose file is
  missing or has the wrong type or size (`upload_missing`); storage policies limit an agency login to
  4 unused files and to its own folders, and refuse deleting a file still in use
  (`20261205160602_agency_self_media`, `20261205171121_agency_upload_limits`,
  `20261211080000_agency_self_service`). R2 has no such hooks, so these checks must move.
- No Cloudflare connector exists in the session that started this work, and its network could not
  reach Supabase Storage or the Cloudflare API, so the bucket, the token, and the copy are owner
  steps (below).

## Design

1. **Door (rule 4)**: `src/lib/storage/r2.ts` is the one module that reads `R2_ACCOUNT_ID`,
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (lint enforced). It signs AWS SigV4
   presigned URLs with `node:crypto` (no SDK, no new dependency) and offers HEAD, DELETE, LIST.
   **Built in slice 1**, tested against AWS's published signing example.
2. **Reads**: public objects at `NEXT_PUBLIC_MEDIA_BASE_URL/<key>` (a custom domain on the bucket,
   recommended `media.leal.world`; Cloudflare rate limits `r2.dev` and says it is not for
   production). `mediaImagesConfig` and the CSP (`img-src`, `media-src`) take that host instead of
   `<supabase>/storage/v1/object/public/media/`. Long cache headers are set at upload.
3. **Uploads**: the browser asks a server action for an upload; the action checks the caller's role,
   folder, kind, and quota through a new security definer function that records the upload in a
   new `public.media_uploads` ledger (path, agency or trip, kind, byte size, content type,
   created_by, created_at), then returns a presigned PUT (5 minutes) signed with `content-type` and
   `content-length`, so R2 refuses any other type or size. The browser PUTs the file directly.
4. **Registration**: the existing register actions HEAD the object through the door, compare it with
   the ledger, and only then insert the `*_media` row; the insert triggers check the ledger row
   (marked verified by the server) instead of `storage.objects`. The quota of 4 unused files per
   agency login counts ledger rows with no media row.
5. **Deletes and cleanup**: `removeMediaFiles` and the stale upload sweeps use DELETE and LIST
   through the door; the server checks "not in use" (today a storage policy) before deleting.
6. **Scripts**: `scripts/showcase/`, `scripts/g3/` switch to R2 for their files.
7. **Tests and CI**: pgTAP for the ledger, the quota, and the triggers; unit tests for the actions;
   e2e needs an S3 compatible stand in on GitHub Actions (MinIO service container).

## Owner steps (the copy is a no-downtime step: the live site keeps reading Supabase until the code switch merges)

1. Cloudflare dashboard → R2 → Create bucket `leal-media` (location hint: Eastern Europe, near
   Frankfurt).
2. Bucket → Settings → Custom Domains → connect `media.leal.world` (leal.world must be on
   Cloudflare DNS), and CORS: allow `PUT` from `https://leal.world` with header `content-type`.
3. R2 → Manage API tokens → Create token: Object Read & Write, this bucket only. Keep the access key
   id and secret; put them in Vercel (Production and Preview) as `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, with `R2_ACCOUNT_ID`, `R2_BUCKET=leal-media`, and
   `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.leal.world`.
4. Copy the 64 files with the same keys, e.g. with rclone (Supabase dashboard → Storage → S3
   connection gives the Supabase S3 keys):
   `rclone copy supabase:media r2:leal-media --s3-no-check-bucket --checksum --header-upload "Cache-Control: public, max-age=31536000, immutable"`
   then `rclone check supabase:media r2:leal-media` (expect 0 differences, 64 files).
5. After the code switch merges and a week of no Supabase Storage reads: empty the Supabase `media`
   bucket.

## Open decisions (owner)

1. Public domain: `media.leal.world` (recommended) or `r2.dev`.
2. CI stand in for R2: MinIO service container in `ci.yml` (recommended) or e2e without uploads.
3. Review: fresh slice and security reviews before the merge (uploads and quotas are rule 3 work).

## Acceptance criteria

- AC-1 (slice 1, done): one door signs R2 requests; the R2 settings are a lint error anywhere else;
  the signer matches AWS's example.
- AC-2: every public image and video loads from the R2 domain; no page requests
  `/storage/v1/object/public/media/`.
- AC-3: an upload of the wrong type or size, to another agency's folder, or over the quota is
  refused (pgTAP, unit, e2e).
- AC-4: a media row cannot be registered for a file that is not in R2 with the expected size and
  type.
- AC-5: all 64 existing objects are in R2 under the same keys; no database path changed.
