-- Destination photo credits (spec 0026, owner 2026-12-22): a short credit line and a link to the
-- photo's source page, so destinations can use openly licensed photos (CC BY, CC BY-SA) that ask
-- for the author and licence to be shown. Admins set them; anyone reads them with the image.
--
-- A credit belongs to one image: the guard clears it when the image changes or goes, unless the
-- same write sets a new credit with the new image.

alter table public.destinations
  add column image_credit text
    constraint destinations_image_credit_text check (
      btrim(image_credit) <> ''
      and char_length(image_credit) <= 160
      and image_credit !~ '[[:cntrl:]]'
    ),
  add column image_credit_url text
    constraint destinations_image_credit_url_format check (
      image_credit_url ~ '^https://[^[:space:][:cntrl:]<>"]+$' and char_length(image_credit_url) <= 500
    ),
  add constraint destinations_image_credit_needs_text check (
    image_credit_url is null or image_credit is not null
  );

comment on column public.destinations.image_credit is
  'Photo credit shown with the destination image (spec 0026), e.g. "Jane Doe, CC BY-SA 4.0". Plain text.';
comment on column public.destinations.image_credit_url is
  'Optional https link to the photo''s source page with its licence (spec 0026).';

grant select (image_credit, image_credit_url) on public.destinations to anon;

-- 0005's guard plus the credit rule. Everything above the credit block is unchanged.
create or replace function private.guard_destinations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change destinations.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Destinations are never deleted.';
  end if;

  if new.image_path is not null
    and (tg_op = 'INSERT' or new.image_path is distinct from old.image_path)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'media' and o.name = new.image_path
        and o.metadata ->> 'mimetype' = 'image/jpeg'
        and (o.metadata ->> 'size')::bigint between 1 and 5242880
    ) then
    raise exception using message = 'upload_missing', detail = 'The image file is missing or has the wrong type or size.';
  end if;

  -- Spec 0026: no image, no credit; a new image drops the old credit unless this write sets one.
  if new.image_path is null then
    new.image_credit := null;
    new.image_credit_url := null;
  elsif tg_op = 'UPDATE' and new.image_path is distinct from old.image_path
    and new.image_credit is not distinct from old.image_credit
    and new.image_credit_url is not distinct from old.image_credit_url then
    new.image_credit := null;
    new.image_credit_url := null;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'A destination''s slug never changes.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Rule 7: a credit change is a destination.updated entry with the old and new values.
drop trigger destinations_audit on public.destinations;
create trigger destinations_audit
  after insert or update or delete on public.destinations
  for each row execute function private.audit_row_change(
    'destination', 'name,slug,image_path,name_ar,image_credit,image_credit_url'
  );
