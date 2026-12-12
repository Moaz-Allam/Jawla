# Security review: spec 0021 (media on Cloudflare R2)

**Date**: 2026-12-12
**Reviewer**: `security-reviewer` agent (fresh context, adversarial, read only, Opus), run on
`claude/practical-darwin-o33jzr` at 053195c over e9f2c57
**Read**: `AGENTS.md`, `context/project-overview.md` §4, spec 0021, the migrations
`20261212100000_cancellation_requests_fk_indexes.sql` and `20261212110000_media_on_r2.sql`, pgTAP
`005`, `020`, `082`, `083`, `177`, `src/lib/storage/`, `src/lib/media/`, the media, agency, content,
and trip actions, the three upload components, `next.config.ts`, `src/lib/security/headers.ts`,
`eslint.config.mjs`, the showcase and G3 scripts
**Fixes**: the same branch, the commit after 053195c (all items below marked fixed)

## Confirmed

**Medium: an agency login could get past the 4 unused upload limit and keep unlimited public files
the database never sees.**

- **Attack:**
  1. The agency prepares 4 uploads and gets 4 PUT URLs, each valid for 10 minutes.
  2. It calls `discardUploads` on those paths. `release_media_files` deleted the unconfirmed rows
     (their age was never checked), and the R2 DELETE of an object not yet there counts as done.
  3. It sends each PUT with curl (CORS does not apply outside a browser). Each object is now in R2
     with no ledger row, so the count reads 0.
  4. It repeats. Nothing limited the prepare actions.
- **Result:** unlimited files up to 25 MiB served from `pub-….r2.dev`, out of sight of every admin
  view, sweep, and the G3 wipe. Abuse could get the bucket suspended, which takes every image down.
  The old design checked the limit when the file was stored, so this was a regression.
- **Fixed:** no release removes a row reserved under 30 minutes ago (`private.media_release_hold`):
  not `release_media_files`, not `release_media_folder`, and the sweep only takes older rows. A row
  kept back still counts toward the 4 and goes with a later sweep. The URL now lives 5 minutes. The
  trip count also covers the folders of deleted trips the login reserved in, and that login's sweep
  takes them; an admin's sweep covers every folder. pgTAP `020`, `083`, `177`.

## Likely issues (fixed)

**Low: a signed URL could still overwrite the file after confirmation.** For the URL's lifetime the
uploader could replace the bytes with any file of the same type and size. **Fixed:** the URL also
signs `If-None-Match: *`; R2 evaluates it atomically and writes only when no object has the key
(R2's S3 compatibility page, read from `cloudflare/cloudflare-docs`). The bucket's CORS rule now
allows `if-none-match`; a real preflight from `https://leal.world` returns the three headers, another
origin a 403. The local stand-in accepts the header but does not enforce it.

**Low: unsigned served headers could be stored.** Only `content-type`, `cache-control`,
`content-length`, and `host` are signed, so through curl an uploader could add `Content-Encoding:
gzip` (a decompression bomb labelled as a photo) or `Content-Disposition`, which R2 stores and serves.
**Fixed:** `headR2Object` returns both headers and `confirmUploads` never confirms a file that has
either; an unconfirmed file can never be registered and goes with the sweep. Unit tested.

**Low: a release and a registration could race.** The release's "not in use" check used a snapshot
that could not see an uncommitted media row, and the guards read the ledger row without a lock.
**Fixed:** the guards read the row `for share`; the releases lock their rows `for update`, then
re-check "in use" in a new statement. Checked by hand in two database sessions, both orders: a
registration first makes the release wait and release nothing; a release first makes the
registration wait and fail with `upload_missing`.

**Low: the backfill could stop the migration.** A placeholder object, a name outside the folder
pattern, or missing metadata would have failed a table check at merge. **Fixed:** the backfill
records only objects that pass the checks and warns with the count of any left out (none today).

## Missing guardrails

- **Rate limit on the prepare actions:** not added. The reservation count is now the bound (at most
  4 unused uploads per agency, each held 30 minutes), which the bypass above defeated.
- **Signed URLs in Sentry and PostHog:** **fixed.** `X-Amz-Signature` and `X-Amz-Credential` are in
  `SENSITIVE_PARAMS`, which Sentry's span filter, its breadcrumb and event scrubbers (server, edge,
  browser), and PostHog's event and replay scrubbers all read.
- **Nothing lists R2 to find orphans:** open. Recorded as a known limit in spec 0021.
- **`--env` with no value fell back to the shell's settings in the showcase script:** **fixed**, it
  now refuses.

## Checked and sound

Cross-tenant reserve, signing, release, and registration; `confirm_media_upload` service role only;
`release_media_folder` only once the trip is gone; function hygiene (`search_path=''`, revokes,
exact grants); the per-agency advisory lock on the count; the five guards differ from their previous
versions only in where they look; SigV4 signing and key checks; rules 3, 4, and 10; the CSP and image
configuration; the nine dropped storage policies; the scripts never print a key.
