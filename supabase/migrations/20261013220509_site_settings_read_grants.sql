-- Position 06a review (docs/reviews/2026-10-14-pos-06a-discovery.md, minor): the table level select
-- that migration `discovery` granted to `authenticated` also covered `updated_by`, so any signed in
-- user (an agency login included) could read the id of the admin who last changed the hero image.
-- Readers need the hero path only; who changed it is the audit log's job (admins only). Narrow the
-- grant to the two columns the app reads and keep everything else as it was.

revoke select on public.site_settings from authenticated;
grant select (id, hero_image_path) on public.site_settings to authenticated;
