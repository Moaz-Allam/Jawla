-- Position 08a review fix (owner, Q27, 2026-11-19): the "no contact details in public agency text"
-- rule also covers the office area and both names, which every agency card, profile, and trip page
-- agency block shows. Spec 0006 AC-7 amended. `agency_media` (the previous migration) is already on
-- the cloud project, so this replaces the agency guard again instead of editing that file.
--
-- Same body as `agency_media`'s guard_agencies (0002's rules, 0003's logo rule, About and the title),
-- with office_area, name, and name_ar added to the changed-value check.
create or replace function private.guard_agencies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller text := private.caller_kind();
begin
  if caller = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change agencies.';
  end if;

  if new.logo_path is not null
    and (tg_op = 'INSERT' or new.logo_path is distinct from old.logo_path)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'media' and o.name = new.logo_path
        and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
        and (o.metadata ->> 'size')::bigint between 1 and 1048576
    ) then
    raise exception using message = 'upload_missing', detail = 'The logo file is missing or has the wrong type or size.';
  end if;

  -- Only a changed value is checked, so text saved before the rule never blocks a disable.
  if ((tg_op = 'INSERT' or new.about is distinct from old.about) and private.contact_in_text(new.about))
    or ((tg_op = 'INSERT' or new.tagline is distinct from old.tagline) and private.contact_in_text(new.tagline))
    or ((tg_op = 'INSERT' or new.office_area is distinct from old.office_area) and private.contact_in_text(new.office_area))
    or ((tg_op = 'INSERT' or new.name is distinct from old.name) and private.contact_in_text(new.name))
    or ((tg_op = 'INSERT' or new.name_ar is distinct from old.name_ar) and private.contact_in_text(new.name_ar)) then
    raise exception using message = 'contact_in_text', detail = 'Public agency text cannot hold an email address, a web address, or a phone number.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'An agency''s slug never changes.';
  end if;

  if old.disabled_at is not null and new.disabled_at is not null
    and new.disabled_at is distinct from old.disabled_at then
    raise exception using message = 'already_disabled', detail = 'This agency is already disabled.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;
