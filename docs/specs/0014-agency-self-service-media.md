# 0014: Agency self service logo, photos, and videos

Status: Accepted (merged 2026-12-05 in PR #29; security review 2026-12-05, fixes in migration
`20261205171121_agency_upload_limits.sql`)

## Why

The agency profile header became a collage of every photo and video the agency shows (spec 0013,
owner 2026-12-05). Until now only admins could add those (spec 0006 slice 08a) and the agency
portal profile was read only (spec 0007 AC-10). Owner, 2026-12-05: agencies upload their own logo,
photos, and videos from the portal, **live at once** (no approval step); admins keep every power.

## Decisions

- **Live at once** (owner, picked in chat). Admins see every add, delete, and logo change in the audit
  log (actor role `agency`) and can still delete anything from the admin media manager.
- Same limits and checks as admin uploads: 12 photos and 2 videos (amended 2026-12-12, owner: at most 15 photos and 3 videos per trip and 25 photos and 5 videos per agency, from `private.media_limit`, migration `media_limits`), file type and size checked by the
  media guard from the stored file, captions under the contact rule, files never replaced.
- Profile text (About, title, office area, founding year, names) stays admin only.
- The portal reuses the admin `MediaManager` and `AgencyLogoField` with the agency's own session; their
  strings gained Arabic (`admin.trips.media`, `admin.agency.media`, `admin.agency.logo*`, a subset of
  `admin.errors`) because the portal is bilingual.

## Acceptance criteria

- **AC-1** An agency login uploads, captions, reorders, and deletes its own photos and videos from
  `/portal/profile`, in English and Arabic; they show on its public page at once.
- **AC-2** An agency login sets, replaces, and removes its own logo there.
- **AC-3** It can never read or change another agency's media or logo, upload outside
  `agencies/<own id>/` or under any name but the prepared ones, replace a stored file, delete a file a
  media row or logo still uses, or change any other column of its agency row.
- **AC-4** A disabled agency's login gains nothing (`private.my_agency_id()` is null for it).
- **AC-5** Every add, delete, and logo change is audited with the agency login as the actor.

## Build

- Migration `20261205160602_agency_self_media.sql`: `private.agency_file_in_use(path)`;
  `guard_agencies` lets an agency user change only its own `logo_path` (to null or a logo name in its
  own folder); `guard_agency_media` lets an agency user act on its own rows only; policies
  `agencies_update_own_logo`, `agency_media_{select,insert,update,delete}_own`; storage policies
  `media_agency_{insert,select,delete}` (no update policy).
- pgTAP `082_agency_self_media.test.sql` (25); `010`, `080`, `090` updated for the new rule.
- Actions (`src/lib/agencies/actions.ts`): `requireMediaEditor` lets an admin act on any agency and an
  agency login on its own; profile text stays `requireAdmin`. Unit tests in `actions.test.ts` and
  `guards.test.ts`.
- Portal: `src/app/[locale]/(staff)/portal/profile/page.tsx` adds the logo and media sections.
- e2e: `e2e/agencies.spec.ts` "an agency uploads its own logo and photo from the portal".

## Security review (2026-12-05)

`docs/reviews/2026-12-05-0014-security-review.md`: no critical or high findings. Fixed in migration
`20261205171121_agency_upload_limits.sql` and pgTAP `083`:

- An agency login holds at most 4 unused files in its folder. The prepare actions remove its unused
  files older than an hour.
- No upload is accepted under a name a media row or logo uses.
- The portal states the media contact rule.

Owner decision 2026-12-05: no admin review list; agency media stays live at once.
