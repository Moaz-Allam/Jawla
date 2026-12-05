-- Spec 0014 security review fixes (docs/reviews/2026-12-05-0014-security-review.md).
--
-- 1. Medium: an agency login could upload without limit (the storage insert policy checked only the
--    folder and the name), filling the project's storage. Now an agency login may hold at most
--    AGENCY_UNUSED_FILE_LIMIT (4) files in its folder that no media row or logo uses: enough for a
--    video and its poster, a logo, and a photo in flight. Files in use are bounded by the media guard
--    (12 photos, 2 videos, posters, one logo). The app removes the agency's own unused files older
--    than an hour each time it prepares an upload, so an abandoned upload never blocks for long.
-- 2. Low: registering a file raced with deleting it, so a row could point at a deleted file and the
--    agency could then upload different content under the same name, after the guard's checks. Now
--    nobody in the agency role can upload under a name a media row or a logo already uses.
--
-- Storage metadata (type, size) is not known when the insert policy runs, so the limit is a file
-- count; the bucket's own size limit (25 MiB) bounds each file.

-- ============================================================================ helper
-- Unused files in one agency's folder. Security definer so it counts every file and every reference,
-- not only the rows the caller can read.
create function private.agency_unused_file_count(p_agency_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from storage.objects o
  where o.bucket_id = 'media'
    and o.name like 'agencies/' || p_agency_id::text || '/%'
    and not private.agency_file_in_use(o.name)
$$;

comment on function private.agency_unused_file_count(uuid) is
  'Spec 0014 review: files in an agency''s folder that no media row or logo uses.';

revoke all on function private.agency_unused_file_count(uuid) from public, anon, authenticated, service_role;
grant execute on function private.agency_unused_file_count(uuid) to authenticated;

-- ============================================================================ storage insert policy
drop policy media_agency_insert on storage.objects;
create policy media_agency_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and name ~ '^agencies/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.jpg|\.mp4|-poster\.jpg)|logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp))$'
    and split_part(name, '/', 2) = (select private.my_agency_id())::text
    and not private.agency_file_in_use(name)
    and private.agency_unused_file_count((select private.my_agency_id())) < 4
  );
