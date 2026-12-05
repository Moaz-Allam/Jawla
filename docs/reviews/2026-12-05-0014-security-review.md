# Security review: spec 0014 (agency self service media)

**Date**: 2026-12-05
**Reviewer**: `security-reviewer` agent (fresh context, read only, Opus), run after the merge of PR #29
**Scope**: migration `20261205160602_agency_self_media.sql`, `src/lib/agencies/actions.ts`, the
portal profile page, and pgTAP `082`
**Fixes**: branch `security/0014-review-fixes`, migration `20261205171121_agency_upload_limits.sql`,
pgTAP `083_agency_upload_limits.test.sql` (16 tests)

## Verdict

No critical or high findings. One agency cannot read, write, replace, or delete another agency's
media, logo, or files. It cannot change any column of its agency row except `logo_path`. A disabled
agency, a login with a temporary password, and an admin who has passed only the password step all
gain nothing. Audit (rule 7), captions (rule 11), and the single doors (rule 4) were checked and found
sound.

## Findings and what was done

| # | Severity | Finding | Done |
|---|---|---|---|
| 1 | Medium | Unlimited uploads. The storage insert policy checked only the folder and the name, so an agency login could fill the project's 1 GB of storage (Supabase Free) by uploading straight to Storage. | **Fixed.** An agency login now holds at most 4 files in its folder that no media row or logo uses (`private.agency_unused_file_count`). Files in use are already bounded by the media guard. Each prepare action first removes the agency's own unused files older than an hour (`removeStaleAgencyUploads`), so an abandoned upload holds a place for an hour at most. The worst case is 4 × 25 MiB of unused files per agency login. |
| 2 | Low | Registering a file raced with deleting it. A media row could end up pointing at a deleted file, and different content could then be uploaded under the same name after the guard's checks. | **Fixed.** Uploading under a name that a media row or a logo uses is refused (`not private.agency_file_in_use(name)` in the insert policy). The race can now only break the agency's own row. It cannot get unchecked content into a checked name. |
| 3 | Low | The stored file type is whatever the browser declares (Storage does not inspect the bytes). | **Accepted.** This was already true for admin uploads. Files are served from the Supabase domain with the declared image or video type, so script cannot run on our pages. A check of the leading bytes cannot be enforced in the database, because direct Storage uploads skip the app. |
| 4 | Medium (product) | "Live at once" lets a photo, video, logo, or caption carry a phone number or QR code that nobody checks first. | **Partly done.** The portal now states the rule above the uploads, in English and Arabic: no phone number, email, web address, social media handle, or QR code, and the team removes media that breaks it. Admins see every add in the audit log and can delete from the admin media manager. **Owner decision 2026-12-05:** no review list; media stays live at once. |
| 5 | Note | An ended agency session keeps access until its token expires (`my_agency_id()` does not check `auth.sessions`, unlike `is_admin()` since spec 0011). | Already true for the rest of the portal. Disabling the user or the agency still cuts access on the next request. Not changed. |
| 6 | Nit | An agency can delete a file an admin uploaded into its folder but has not registered yet. | Not changed (the admin's save just fails with `upload_missing`). |
| 7 | Nit | The agency sees `created_by` (an admin's user id) on its own media rows. | Not changed. A column grant would also apply to admins' reads. |

## Test gaps closed (pgTAP `083`)

- The storage delete policy is now tested with a real delete, using Storage's own
  `storage.allow_delete_query` switch: a file in use is kept and an unused own file is deleted.
- A logo file with the wrong declared type, and one over 1 MB, are refused.
- A disabled agency is refused against `agency_media` (read, delete, insert) and the logo update.
- The 4 unused files limit, the place freed by registering a file, and the refused re-upload under a
  name in use.

Still untested: Storage move, copy, and upsert through the Storage API. They are refused because the
agency has no update policy, which is checked in the policy text, but no test calls the API.
