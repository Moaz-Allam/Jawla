-- Spec 0031: one standard trip listing (owner 2026-12-28).
--
-- A standard trip is written by answering a closed form. The agency's answers wait in
-- `trip_drafts`; the server checks them, writes the page's sentences in English and Arabic, and puts
-- both on the trip through `api.apply_trip_form` (service role only). So no agency text reaches a
-- page, even through the Data API: for an agency login every content column of a trip is read only.
--
--   trips.standard, answers, page   the form's answers and the finished page ({"en": ..., "ar": ...})
--   trips.group_max, group_min      largest group (the most seats one date can have) and smallest
--   trip_drafts                     answers being written; submitted_at waits for the photo check
--   trip_media.slot, review         the photo's box, and pending, approved, or rejected
--   trip_options                    places, activities, and meeting points, kept by admins
--   trip_option_requests            "not in the list": an agency asks Leal to add one
--
-- Existing trips are untouched: `standard` is false, their photos count as approved, and they stay
-- live. An agency's next edit goes through the form; an admin can still correct an old trip.
--
-- The rules sit in triggers of their own, beside `guard_trips`, `guard_trip_media`, and
-- `guard_departures` (they run after them, in name order).
-- Guard codes (P0001, the code as message): trip_form_required, trip_form_incomplete,
-- trip_photos_needed, group_below_dates, seats_above_group, unlimited_not_offered, photo_box_required,
-- photo_not_landscape, photo_too_small, too_many_option_requests.

-- ============================================================================ trips
alter table public.trips
  add column standard boolean not null default false,
  add column answers jsonb
    constraint trips_answers_shape check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 32768),
  add column page jsonb
    constraint trips_page_shape check (
      jsonb_typeof(page) = 'object' and jsonb_typeof(page -> 'en') = 'object' and jsonb_typeof(page -> 'ar') = 'object'
      and octet_length(page::text) <= 131072
    ),
  add column group_max smallint constraint trips_group_max_range check (group_max between 2 and 60),
  add column group_min smallint constraint trips_group_min_range check (group_min between 1 and 60),
  add constraint trips_standard_content check (
    (answers is null) = (page is null)
    and (answers is null) = (group_max is null)
    and (answers is null) = (group_min is null)
    and (answers is null or standard)
    and (group_min is null or group_min <= group_max)
  );

comment on column public.trips.standard is
  'Spec 0031: the trip is written by the standard form. False for trips made before it, until they move.';
comment on column public.trips.answers is
  'Spec 0031: the form''s answers behind the live page. Written only by api.apply_trip_form.';
comment on column public.trips.page is
  'Spec 0031: the finished page in English and Arabic, written from the answers by the server.';
comment on column public.trips.group_max is
  'Spec 0031: the largest group, which is also the most seats one date can have.';
comment on column public.trips.group_min is
  'Spec 0031: how many travelers the trip needs to run (1: always runs).';

grant select (standard, page, group_max, group_min) on public.trips to anon;

-- ============================================================================ drafts
create table public.trip_drafts (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  answers jsonb not null default '{}'
    constraint trip_drafts_answers_shape check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 32768),
  submitted_at timestamptz,
  submitted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

comment on table public.trip_drafts is
  'Spec 0031: form answers being written, saved one by one. Never public. submitted_at: the agency pressed Publish and the trip waits for the photo check.';

alter table public.trip_drafts enable row level security;
revoke all on public.trip_drafts from anon, authenticated, service_role;
grant select, insert, update on public.trip_drafts to authenticated;

create policy trip_drafts_select on public.trip_drafts
  for select to authenticated
  using ((select private.is_admin()) or private.owns_trip(trip_id));
create policy trip_drafts_insert on public.trip_drafts
  for insert to authenticated
  with check ((select private.is_admin()) or private.owns_trip(trip_id));
create policy trip_drafts_update on public.trip_drafts
  for update to authenticated
  using ((select private.is_admin()) or private.owns_trip(trip_id))
  with check ((select private.is_admin()) or private.owns_trip(trip_id));

create function private.guard_trip_drafts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.trip_id is distinct from old.trip_id or new.created_at is distinct from old.created_at then
      raise exception using message = 'immutable_column', detail = 'A draft never changes trip.';
    end if;
    -- A changed answer takes the trip out of the waiting line: what goes live is what was sent.
    if new.answers is distinct from old.answers then
      new.submitted_at := null;
    end if;
  else
    new.created_at := now();
  end if;
  new.submitted_at := case when new.submitted_at is null then null else now() end;
  new.submitted_by := case when new.submitted_at is null then null else auth.uid() end;
  -- When the answers were saved last. Two windows compare it, so sending a trip does not move it.
  if tg_op = 'INSERT' or new.answers is distinct from old.answers then
    new.updated_at := clock_timestamp();
    new.updated_by := auth.uid();
  else
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  end if;
  return new;
end;
$$;

create trigger trip_drafts_guard
  before insert or update on public.trip_drafts
  for each row execute function private.guard_trip_drafts();

-- ============================================================================ photo boxes and review
alter table public.trip_media
  add column slot text
    constraint trip_media_slot_values check (
      slot in ('cover', 'place', 'activity', 'group', 'second_place', 'food', 'vehicle', 'room', 'more')
    ),
  add column review text not null default 'approved'
    constraint trip_media_review_values check (review in ('pending', 'approved', 'rejected')),
  add column reject_reason text
    constraint trip_media_reject_reason_values check (
      reject_reason in ('text', 'logo', 'not_real', 'no_people', 'unclear', 'wrong_box', 'repeated', 'private')
    ),
  add column reviewed_at timestamptz,
  add column reviewed_by uuid,
  add constraint trip_media_slot_photo check (kind = 'photo' or slot is null),
  add constraint trip_media_reject_reason_with_reject check ((review = 'rejected') = (reject_reason is not null));

comment on column public.trip_media.slot is
  'Spec 0031: the photo box this picture fills; null for videos and for photos of old trips.';
comment on column public.trip_media.review is
  'Spec 0031: only approved photos and videos are public. An agency''s upload is pending until an admin checks it.';

create index trip_media_pending_idx on public.trip_media (created_at) where review = 'pending';

grant select (slot) on public.trip_media to anon;
grant update (review, reject_reason) on public.trip_media to authenticated;

-- Only approved media are public; a standard trip shows only photos that fill a box.
drop policy trip_media_select_public on public.trip_media;
create policy trip_media_select_public on public.trip_media
  for select to anon
  using (
    review = 'approved'
    and exists (
      select 1 from public.trips t
      where t.id = trip_id and (not t.standard or trip_media.slot is not null or trip_media.kind = 'video')
    )
  );
-- The policy reads both columns as the anonymous role.
grant select (review) on public.trip_media to anon;

-- As the live body (media_on_r2), except that the review columns may change after upload
-- (private.guard_trip_photo_check decides who changes them).
create or replace function private.guard_trip_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trip_status text;
  file_size bigint;
  v_trip uuid := case when tg_op = 'INSERT' then new.trip_id else old.trip_id end;
  v_mutable text[] := array['position', 'caption', 'review', 'reject_reason', 'reviewed_at', 'reviewed_by'];
begin
  if private.caller_kind() = 'user' then
    if (tg_op = 'UPDATE' and new.trip_id is distinct from old.trip_id)
      or (exists (select 1 from public.trips t where t.id = v_trip) and not private.owns_trip(v_trip))
      or (tg_op = 'INSERT' and not private.owns_trip(v_trip)) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips'' media.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    select t.status into trip_status from public.trips t where t.id = old.trip_id for update;
    -- No parent row: the trip itself is being deleted (a draft, cascading), so allow it.
    if found and trip_status = 'published' and old.kind = 'photo' and not exists (
      select 1 from public.trip_media m where m.trip_id = old.trip_id and m.kind = 'photo' and m.id <> old.id
    ) then
      raise exception using message = 'last_photo', detail = 'A published trip keeps at least one photo.';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - v_mutable) is distinct from (to_jsonb(old) - v_mutable) then
      raise exception using message = 'immutable_column', detail = 'Only position and caption change after upload.';
    end if;
    if new.caption is distinct from old.caption and private.contact_in_text(new.caption) then
      raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
    end if;
    return new;
  end if;

  -- INSERT
  perform 1 from public.trips t where t.id = new.trip_id for update;
  if not found then
    raise exception using message = 'not_found', detail = 'The trip does not exist.';
  end if;

  -- Photos in the form's boxes have a count of their own, twice as large: a new photo waits beside the
  -- one it replaces, and an old trip keeps its old photos until its new page goes live.
  if (select count(*) from public.trip_media m
      where m.trip_id = new.trip_id and m.kind = new.kind and (m.slot is null) = (new.slot is null))
    >= private.media_limit('trip', new.kind) * (case when new.slot is null then 1 else 2 end) then
    raise exception using message = 'media_limit', detail = format('A trip holds at most %s photos and %s videos.',
      private.media_limit('trip', 'photo'), private.media_limit('trip', 'video'));
  end if;

  if private.contact_in_text(new.caption) then
    raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
  end if;

  select o.byte_size into file_size
  from private.media_objects o
  where o.confirmed_at is not null and o.name = new.storage_path
    and o.content_type = case new.kind when 'photo' then 'image/jpeg' else 'video/mp4' end
    and o.byte_size between 1
      and case new.kind when 'photo' then 5242880 else 26214400 end
  for share;
  if file_size is null then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;

  -- A video without a poster path fails the trip_media_paths check right after this trigger.
  if new.kind = 'video' and new.poster_path is not null and not exists (
    select 1 from private.media_objects o
    where o.confirmed_at is not null and o.name = new.poster_path
      and o.content_type = 'image/jpeg'
      and o.byte_size between 1 and 1048576
    for share
  ) then
    raise exception using message = 'upload_missing', detail = 'The video poster is missing or has the wrong type or size.';
  end if;

  new.position := coalesce(
    (select max(m.position) + 1 from public.trip_media m where m.trip_id = new.trip_id), 0
  );
  new.byte_size := file_size;
  new.created_at := now();
  new.created_by := auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------- what the answers must hold
-- The server checks every answer against the lists before it writes the page. This is the second
-- line: the questions that must be there, with their follow ups (src/lib/trips/standard/questions.ts).
create function private.trip_answers_missing(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array(
    select q.id from (values
      ('destination', true), ('city', true), ('length', true), ('start', true), ('end', true),
      ('nights', a ->> 'length' = 'overnight'), ('stay', a ->> 'length' = 'overnight'),
      ('groupMax', true), ('groupMin', true),
      ('languages', true), ('minAge', true), ('effort', true), ('audience', true), ('notSuitable', true),
      ('stops', true), ('shopping', true), ('join', true), ('meetingPoint', a ->> 'join' = 'meeting'),
      ('vehicle', true), ('ac', a ->> 'vehicle' <> 'none'), ('driveMinutes', a ->> 'vehicle' <> 'none'),
      ('meals', true), ('drinks', true), ('photography', true),
      ('bring', true), ('notAllowed', true), ('price', true)
    ) as q(id, asked)
    where coalesce(q.asked, false)
      and (a -> q.id is null or a -> q.id in ('null'::jsonb, '""'::jsonb, '[]'::jsonb))
  )
  -- A bed is only ever part of an overnight trip.
  || case when a ->> 'length' = 'day' and (a ? 'nights' or a ? 'stay') then array['nights'] else '{}'::text[] end;
$$;

-- The photo boxes these answers ask for.
create function private.trip_photo_boxes(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['cover', 'place', 'activity', 'group']
    || case when jsonb_typeof(a -> 'stops') = 'array'
         and (select count(distinct s ->> 'place') from jsonb_array_elements(a -> 'stops') s) > 1
       then array['second_place'] else '{}'::text[] end
    || case when jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")') then array['food'] else '{}'::text[] end
    || case when a ->> 'vehicle' <> 'none' then array['vehicle'] else '{}'::text[] end
    || case when a ->> 'length' = 'overnight' then array['room'] else '{}'::text[] end;
$$;

-- What the approved photos still lack: the empty boxes, then 'min' under 6 photos. An old trip
-- needs one approved photo ('photo'). `p_without` leaves one photo out (a delete or a rejection).
create function private.trip_photos_missing(
  p_trip_id uuid, p_standard boolean, p_answers jsonb, p_without uuid default null
)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with approved as (
    select m.slot from public.trip_media m
    where m.trip_id = p_trip_id and m.kind = 'photo' and m.review = 'approved'
      and m.id is distinct from p_without and (not p_standard or m.slot is not null)
  )
  select case
    when p_standard then
      array(select b from unnest(private.trip_photo_boxes(p_answers)) b where b not in (select slot from approved))
      || case when (select count(*) from approved) < 6 then array['min'] else '{}'::text[] end
    when not exists (select 1 from approved) then array['photo']
    else '{}'::text[]
  end;
$$;

-- ---------------------------------------------------------------- the photo rules
create function private.guard_trip_photo_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller text := private.caller_kind();
  v_trip public.trips;
  v_missing text[];
begin
  if tg_op = 'INSERT' then
    if new.slot is not null then
      if new.width <= new.height then
        raise exception using message = 'photo_not_landscape', detail = 'A trip photo is wider than it is tall.';
      end if;
      if new.width < 1280 then
        raise exception using message = 'photo_too_small', detail = 'A trip photo is at least 1280 pixels wide.';
      end if;
      -- Eight named boxes and seven extra photos: 15 on a page.
      if new.slot = 'more' and (
        select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = 'more'
      ) >= 7 then
        raise exception using message = 'media_limit', detail = 'A trip has at most 7 extra photos.';
      end if;
      -- The gallery follows the boxes: the cover first, the vehicle after every other photo.
      new.position := case new.slot
        when 'cover' then 0 when 'place' then 1 when 'activity' then 2 when 'group' then 3
        when 'second_place' then 4 when 'food' then 5 when 'room' then 6 when 'vehicle' then 50
        else 10 + (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = 'more')
      end;
    end if;
    new.reject_reason := null;
    if v_caller = 'user' then
      if new.kind = 'photo' and new.slot is null then
        raise exception using message = 'photo_box_required', detail = 'An agency adds photos to the boxes of the form.';
      end if;
      -- The page writes its own picture descriptions; an agency never types one.
      new.caption := null;
      new.review := 'pending';
      new.reviewed_at := null;
      new.reviewed_by := null;
    else
      new.review := 'approved';
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.slot is not null then
      new.position := old.position;
    end if;
    if v_caller = 'user' and (new.caption is distinct from old.caption
      or new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason) then
      raise exception using message = 'forbidden_column', detail = 'Only Leal checks photos and writes captions.';
    end if;
    if new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason then
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
    else
      new.reviewed_at := old.reviewed_at;
      new.reviewed_by := old.reviewed_by;
      return new;
    end if;
  end if;

  -- A live page never loses a picture it needs: a delete, or an approval taken back.
  if old.kind = 'photo' and old.review = 'approved' and (tg_op = 'DELETE' or new.review <> 'approved') then
    select t.* into v_trip from public.trips t where t.id = old.trip_id for update;
    if found and v_trip.status = 'published' then
      v_missing := private.trip_photos_missing(v_trip.id, v_trip.standard, v_trip.answers, old.id);
      -- Only what this picture was holding up: a page that already lacks something can still change.
      if cardinality(v_missing) > cardinality(private.trip_photos_missing(v_trip.id, v_trip.standard, v_trip.answers)) then
        raise exception using message = 'trip_photos_needed', detail = 'This photo is needed on a live page.';
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger trip_media_photo_check
  before insert or update or delete on public.trip_media
  for each row execute function private.guard_trip_photo_check();

-- ============================================================================ trip rules
create function private.guard_standard_trips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller text := private.caller_kind();
  v_missing text[];
  v_date record;
begin
  if tg_op = 'INSERT' then
    if v_caller = 'user' then
      new.standard := true;
      new.unlimited_seats := false;
    end if;
    if v_caller <> 'system' and new.answers is not null then
      raise exception using message = 'forbidden_column', detail = 'The form writes a trip''s answers.';
    end if;
    return new;
  end if;

  if old.standard and not new.standard then
    raise exception using message = 'immutable_column', detail = 'A standard trip stays one.';
  end if;

  if v_caller <> 'system' then
    if (new.standard, new.answers, new.page, new.group_max, new.group_min)
      is distinct from (old.standard, old.answers, old.page, old.group_max, old.group_min) then
      raise exception using message = 'forbidden_column', detail = 'The form writes a trip''s answers.';
    end if;
    -- An agency changes a trip's content only through the form; so does an admin on a standard trip.
    if (v_caller = 'user' or old.standard) and (
      new.title, new.title_ar, new.slug, new.summary, new.summary_ar, new.description, new.description_ar,
      new.destination_id, new.price_per_person_piasters, new.child_price_per_person_piasters, new.child_max_age,
      new.duration_hours, new.duration_days, new.duration_nights,
      new.incl_transport, new.incl_guide, new.incl_meals, new.incl_accommodation, new.incl_equipment,
      new.incl_entry_tickets, new.included_other, new.not_included_other, new.notes, new.itinerary,
      new.extra_costs, new.pickup_area, new.pickup_instructions, new.departure_location,
      new.transport_to_destination, new.transport_at_destination, new.meeting_point_map_url,
      new.audience, new.min_age, new.unlimited_seats
    ) is distinct from (
      old.title, old.title_ar, old.slug, old.summary, old.summary_ar, old.description, old.description_ar,
      old.destination_id, old.price_per_person_piasters, old.child_price_per_person_piasters, old.child_max_age,
      old.duration_hours, old.duration_days, old.duration_nights,
      old.incl_transport, old.incl_guide, old.incl_meals, old.incl_accommodation, old.incl_equipment,
      old.incl_entry_tickets, old.included_other, old.not_included_other, old.notes, old.itinerary,
      old.extra_costs, old.pickup_area, old.pickup_instructions, old.departure_location,
      old.transport_to_destination, old.transport_at_destination, old.meeting_point_map_url,
      old.audience, old.min_age, old.unlimited_seats
    ) then
      raise exception using message = 'trip_form_required', detail = 'A trip''s content changes through the form.';
    end if;
  end if;

  if new.standard and new.unlimited_seats then
    raise exception using message = 'unlimited_not_offered', detail = 'The largest group is the most seats a date can have.';
  end if;

  if new.status = 'published' and (old.status is distinct from 'published' or new.answers is distinct from old.answers) then
    if new.standard then
      if new.answers is null then
        raise exception using message = 'trip_form_required', detail = 'The form is not finished.';
      end if;
      v_missing := private.trip_photos_missing(new.id, true, new.answers);
      if cardinality(v_missing) > 0 then
        raise exception using message = 'trip_photos_needed', detail = array_to_string(v_missing, ', ');
      end if;
    elsif v_caller = 'user' then
      raise exception using message = 'trip_form_required', detail = 'An old trip moves to the form before it is published again.';
    elsif cardinality(private.trip_photos_missing(new.id, false, null)) > 0 then
      raise exception using message = 'trip_photos_needed', detail = 'photo';
    end if;
  end if;

  if new.answers is distinct from old.answers and new.answers is not null then
    v_missing := private.trip_answers_missing(new.answers);
    if cardinality(v_missing) > 0 then
      raise exception using message = 'trip_form_incomplete', detail = array_to_string(v_missing, ', ');
    end if;
  end if;

  -- The largest group never goes below what an upcoming date already offers.
  if new.group_max is distinct from old.group_max and new.group_max is not null then
    select d.departs_at, d.allocated_seats into v_date
    from public.departures d
    where d.trip_id = new.id and d.status = 'scheduled' and d.departs_at > now() and d.allocated_seats > new.group_max
    order by d.departs_at
    limit 1;
    if found then
      raise exception using message = 'group_below_dates', detail = json_build_object(
        'date', to_char(v_date.departs_at at time zone 'Africa/Cairo', 'YYYY-MM-DD'), 'seats', v_date.allocated_seats)::text;
    end if;
  end if;
  return new;
end;
$$;

create trigger trips_standard_form
  before insert or update on public.trips
  for each row execute function private.guard_standard_trips();

-- ---------------------------------------------------------------- the largest group caps a date
create function private.guard_departure_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max smallint;
  v_standard boolean;
begin
  if new.status <> 'scheduled' or (tg_op = 'UPDATE' and new.allocated_seats is not distinct from old.allocated_seats) then
    return new;
  end if;
  -- FOR SHARE, so a smaller group (which locks the trip) and this write cannot pass each other.
  select t.group_max, t.standard into v_max, v_standard from public.trips t where t.id = new.trip_id for share;
  if v_standard and v_max is null then
    raise exception using message = 'trip_form_required', detail = 'Finish the form before adding dates.';
  end if;
  if new.allocated_seats > v_max then
    raise exception using message = 'seats_above_group', detail = json_build_object('max', v_max)::text;
  end if;
  return new;
end;
$$;

create trigger departures_group_size
  before insert or update on public.departures
  for each row execute function private.guard_departure_group();

-- ============================================================================ the lists
create table public.trip_options (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint trip_options_kind check (kind in ('place', 'activity', 'meeting_point')),
  code text not null constraint trip_options_code_format check (code ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and char_length(code) <= 60),
  destination_id uuid references public.destinations (id) on delete restrict,
  city text constraint trip_options_city_format check (city ~ '^[a-z_]{2,30}$'),
  label text not null constraint trip_options_label_length check (btrim(label) <> '' and char_length(label) <= 60),
  label_ar text not null constraint trip_options_label_ar_length check (btrim(label_ar) <> '' and char_length(label_ar) <= 60),
  details jsonb not null default '{}'
    constraint trip_options_details_shape check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 4096),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint trip_options_kind_code_key unique (kind, code),
  constraint trip_options_owner check (
    case kind
      when 'place' then destination_id is not null and city is null
      when 'meeting_point' then destination_id is null and city is not null
      else destination_id is null and city is null
    end
  ),
  -- The sentences the page is written from, in both languages.
  constraint trip_options_details_keys check (
    case kind
      when 'place' then details ?& array['line', 'line_ar', 'see', 'see_ar', 'do'] and jsonb_typeof(details -> 'do') = 'array'
      when 'activity' then details ?& array['verb', 'noun', 'noun_ar']
      else details ->> 'map_url' ~ '^https://(www\.)?google\.com/maps|^https://maps\.app\.goo\.gl/|^https://goo\.gl/maps'
    end
  )
);

comment on table public.trip_options is
  'Spec 0031: the places, activities, and meeting points an agency picks from, with the page''s wording in English and Arabic. Written by admins only; never deleted (switched off).';

create index trip_options_destination_idx on public.trip_options (destination_id) where destination_id is not null;

alter table public.trip_options enable row level security;
revoke all on public.trip_options from anon, authenticated, service_role;
grant select, insert, update on public.trip_options to authenticated;
grant select on public.trip_options to service_role;

create policy trip_options_select on public.trip_options
  for select to authenticated
  using ((select private.is_admin()) or (select private.my_agency_id()) is not null);
create policy trip_options_insert_admin on public.trip_options
  for insert to authenticated
  with check ((select private.is_admin()));
create policy trip_options_update_admin on public.trip_options
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create function private.guard_trip_options()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change the lists.';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  elsif (new.id, new.kind, new.code, new.created_at, new.created_by)
    is distinct from (old.id, old.kind, old.code, old.created_at, old.created_by) then
    raise exception using message = 'immutable_column', detail = 'Trips keep the item''s code.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trip_options_guard
  before insert or update on public.trip_options
  for each row execute function private.guard_trip_options();
-- ---------------------------------------------------------------- "not in the list"
create table public.trip_option_requests (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  trip_id uuid references public.trips (id) on delete set null,
  kind text not null constraint trip_option_requests_kind check (kind in ('place', 'activity', 'meeting_point')),
  name text not null constraint trip_option_requests_name_length check (btrim(name) <> '' and char_length(name) <= 80),
  status text not null default 'open' constraint trip_option_requests_status check (status in ('open', 'added', 'declined')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  handled_at timestamptz,
  handled_by uuid,
  constraint trip_option_requests_handled check ((status = 'open') = (handled_at is null))
);

comment on table public.trip_option_requests is
  'Spec 0031: an agency asks Leal to add a place, activity, or meeting point. Read by admins and that agency; the text never reaches a page.';

create index trip_option_requests_agency_idx on public.trip_option_requests (agency_id);
create index trip_option_requests_trip_idx on public.trip_option_requests (trip_id);
create index trip_option_requests_open_idx on public.trip_option_requests (created_at) where status = 'open';

alter table public.trip_option_requests enable row level security;
revoke all on public.trip_option_requests from anon, authenticated, service_role;
grant select, insert on public.trip_option_requests to authenticated;
grant update (status) on public.trip_option_requests to authenticated;

create policy trip_option_requests_select on public.trip_option_requests
  for select to authenticated
  using ((select private.is_admin()) or agency_id = (select private.my_agency_id()));
create policy trip_option_requests_insert_own on public.trip_option_requests
  for insert to authenticated
  with check (agency_id = (select private.my_agency_id()) and (trip_id is null or private.owns_trip(trip_id)));
create policy trip_option_requests_update_admin on public.trip_option_requests
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create function private.guard_trip_option_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- One count at a time per agency, so requests sent together cannot pass the limit.
    perform pg_advisory_xact_lock(hashtextextended('trip.option_requests:' || new.agency_id::text, 0));
    if (select count(*) from public.trip_option_requests r where r.agency_id = new.agency_id and r.status = 'open') >= 20 then
      raise exception using message = 'too_many_option_requests', detail = 'Leal is still working on 20 requests.';
    end if;
    new.name := btrim(regexp_replace(new.name, '[[:cntrl:][:space:]]+', ' ', 'g'));
    new.status := 'open';
    new.created_at := now();
    new.created_by := auth.uid();
    new.handled_at := null;
    new.handled_by := null;
    return new;
  end if;
  -- A deleted draft lets go of its requests; nothing else changes without an answer.
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status <> 'open' then
    raise exception using message = 'invalid_transition', detail = 'A request is answered once.';
  end if;
  new.handled_at := now();
  new.handled_by := auth.uid();
  return new;
end;
$$;

create trigger trip_option_requests_guard
  before insert or update on public.trip_option_requests
  for each row execute function private.guard_trip_option_requests();

-- ============================================================================ audit (rule 7)
-- The server's own function writes a trip for a signed in person, so the log keeps that person: the
-- name comes from a setting only a database function can write, and never replaces a real session.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  entity text := tg_argv[0];
  audited text[] := string_to_array(tg_argv[1], ',');
  id_column text := coalesce(tg_argv[2], 'id');
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  old_values jsonb := '{}'::jsonb;
  new_values jsonb := '{}'::jsonb;
  col text;
  verb text;
  actor uuid := coalesce((select auth.uid()), nullif(current_setting('leal.audit_actor', true), '')::uuid);
  actor_role text;
begin
  foreach col in array audited loop
    if tg_op = 'INSERT' then
      if new_row -> col <> 'null'::jsonb then
        new_values := new_values || jsonb_build_object(col, new_row -> col);
      end if;
    elsif tg_op = 'DELETE' then
      if old_row -> col <> 'null'::jsonb then
        old_values := old_values || jsonb_build_object(col, old_row -> col);
      end if;
    elsif (old_row -> col) is distinct from (new_row -> col) then
      old_values := old_values || jsonb_build_object(col, old_row -> col);
      new_values := new_values || jsonb_build_object(col, new_row -> col);
    end if;
  end loop;

  if tg_op = 'INSERT' then
    verb := 'created';
  elsif tg_op = 'DELETE' then
    verb := 'deleted';
  elsif new_values = '{}'::jsonb then
    return null;
  elsif new_values ? 'disabled_at' and old_values -> 'disabled_at' = 'null'::jsonb then
    verb := 'disabled';
  elsif new_values ? 'disabled_at' and new_values -> 'disabled_at' = 'null'::jsonb then
    verb := 'enabled';
  elsif new_values ? 'status' and jsonb_typeof(new_values -> 'status') = 'string' then
    verb := lower(new_values ->> 'status');
  elsif new_values ? 'password_issued_at' then
    verb := 'password_issued';
  elsif new_values ?| array['name', 'name_ar'] then
    verb := 'renamed';
  else
    verb := 'updated';
  end if;

  if actor is null then
    actor_role := 'system';
  else
    select s.role into actor_role from public.staff_members s where s.user_id = actor;
    if actor_role is null then
      raise exception using message = 'audit_actor_unknown', detail = 'A signed in user without a staff account changed audited data.';
    end if;
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (
    actor,
    actor_role,
    entity || '.' || verb,
    entity,
    coalesce(new_row, old_row) ->> id_column,
    nullif(old_values, '{}'::jsonb),
    nullif(new_values, '{}'::jsonb)
  );
  return null;
end;
$$;

-- The answers behind a live page, in an entry of their own (`trips_audit` keeps its columns).
create trigger trips_form_audit
  after update on public.trips
  for each row
  when (new.answers is distinct from old.answers)
  execute function private.audit_row_change('trip', 'standard,group_max,group_min,answers');

create trigger trip_media_review_audit
  after update on public.trip_media
  for each row
  when (new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason)
  execute function private.audit_row_change('trip_media', 'trip_id,review,reject_reason');

-- ============================================================================ the only way in
-- Puts checked answers and the page written from them on a trip, for the person who sent them. The
-- server calls it with the secret key after it checked the session, the answers, and the lists;
-- `p_fields` holds the derived columns every other page reads (title, price, duration...).
-- Publishes when `p_publish`; an agency never publishes a trip an admin hid.
create function api.apply_trip_form(
  p_user_id uuid, p_trip_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_publish boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
  v_old public.trips;
  v public.trips;
  v_slug text;
  v_try integer := 1;
begin
  select s.* into v_staff from public.staff_members s
  where s.user_id = p_user_id and s.disabled_at is null and not s.must_change_password;
  select t.* into v_old from public.trips t where t.id = p_trip_id for update;
  if v_staff.user_id is null or v_old.id is null
    or (v_staff.role <> 'admin' and (
      v_old.agency_id is distinct from v_staff.agency_id
      or exists (select 1 from public.agencies a where a.id = v_old.agency_id and a.disabled_at is not null)
    )) then
    raise exception using message = 'not_found', detail = 'No such trip for this login.';
  end if;

  if v_staff.role <> 'admin' and p_publish and v_old.status <> 'published' then
    if v_old.hidden_by_admin then
      raise exception using message = 'trip_hidden_by_admin', detail = 'Leal hid this trip; only an admin can publish it again.';
    end if;
    if not exists (select 1 from public.agency_payout_details d where d.agency_id = v_old.agency_id) then
      raise exception using message = 'payout_details_required', detail = 'Add how Leal pays the agency before selling.';
    end if;
  end if;

  -- Only these keys are read; anything else in p_fields is ignored.
  v := jsonb_populate_record(null::public.trips, p_fields);

  -- The web address is fixed once the trip was published. Before that it follows the title.
  v_slug := v_old.slug;
  if v_old.first_published_at is null and v.slug is not null then
    v_slug := v.slug;
    while exists (select 1 from public.trips t where t.slug = v_slug and t.id <> p_trip_id) loop
      v_try := v_try + 1;
      v_slug := rtrim(left(v.slug, 56), '-') || '-' || v_try;
    end loop;
  end if;

  perform set_config('leal.audit_actor', p_user_id::text, true);
  update public.trips t set
    standard = true, answers = p_answers, page = p_page,
    group_max = (p_answers ->> 'groupMax')::smallint, group_min = (p_answers ->> 'groupMin')::smallint,
    unlimited_seats = false,
    slug = v_slug, destination_id = coalesce(v.destination_id, t.destination_id),
    title = v.title, title_ar = v.title_ar, summary = v.summary, summary_ar = v.summary_ar,
    description = v.description, description_ar = v.description_ar,
    price_per_person_piasters = v.price_per_person_piasters,
    child_price_per_person_piasters = v.child_price_per_person_piasters, child_max_age = v.child_max_age,
    duration_hours = v.duration_hours, duration_days = v.duration_days, duration_nights = v.duration_nights,
    incl_transport = v.incl_transport, incl_guide = v.incl_guide, incl_meals = v.incl_meals,
    incl_accommodation = v.incl_accommodation, incl_equipment = v.incl_equipment,
    incl_entry_tickets = v.incl_entry_tickets,
    included_other = '{}', not_included_other = '{}', notes = '{}',
    itinerary = coalesce(v.itinerary, '[]'::jsonb), extra_costs = coalesce(v.extra_costs, '[]'::jsonb),
    pickup_area = v.pickup_area, pickup_instructions = v.pickup_instructions,
    departure_location = v.departure_location, transport_to_destination = v.transport_to_destination,
    transport_at_destination = null, meeting_point_map_url = v.meeting_point_map_url,
    audience = coalesce(v.audience, '{}'), min_age = v.min_age,
    status = case when p_publish then 'published' else t.status end
  where t.id = p_trip_id
  returning t.* into v;
  update public.trip_drafts d set submitted_at = null where d.trip_id = p_trip_id and d.submitted_at is not null;
  perform set_config('leal.audit_actor', '', true);

  return jsonb_build_object('status', v.status, 'slug', v.slug, 'was', v_old.status);
end;
$$;

-- ============================================================================ the first lists
-- Plain, checkable facts about each place, in both languages; admins correct and extend them in
-- Admin → Trip lists. A place is added only where its destination exists. (Written before the audit
-- trigger, so the log starts with the first change a person makes.)
insert into public.trip_options (kind, code, label, label_ar, details) values
  ('activity', 'walk', 'Guided walk', 'جولة مشي مع المرشد',
    '{"verb": "take a guided walk", "noun": "guided walk", "noun_ar": "جولة مشي مع المرشد"}'),
  ('activity', 'guided_visit', 'Guided visit', 'زيارة مع المرشد',
    '{"verb": "visit with your guide", "noun": "guided visit", "noun_ar": "زيارة مع المرشد"}'),
  ('activity', 'free_time', 'Free time', 'وقت حر',
    '{"verb": "have free time to explore", "noun": "free time to explore", "noun_ar": "وقت حر لاستكشاف المكان", "free": true}'),
  ('activity', 'photo_stop', 'Photo stop', 'وقفة للتصوير',
    '{"verb": "stop for photos", "noun": "photo stop", "noun_ar": "وقفة للتصوير", "free": true}'),
  ('activity', 'sunset', 'Watch the sunset', 'مشاهدة الغروب',
    '{"verb": "watch the sunset", "noun": "sunset stop", "noun_ar": "مشاهدة الغروب", "headline": "Sunset", "headline_ar": "الغروب", "free": true}'),
  ('activity', 'stargazing', 'Stargazing', 'مشاهدة النجوم',
    '{"verb": "watch the stars", "noun": "stargazing", "noun_ar": "مشاهدة النجوم", "headline": "Stargazing", "headline_ar": "مشاهدة النجوم", "free": true, "bring": ["jacket"]}'),
  ('activity', 'waterfalls', 'See the waterfalls', 'مشاهدة الشلالات',
    '{"verb": "see the waterfalls", "noun": "waterfall visit", "noun_ar": "مشاهدة الشلالات", "free": true}'),
  ('activity', 'workshop_visit', 'Pottery workshop visit', 'زيارة ورش الفخار',
    '{"verb": "visit the pottery workshops", "noun": "pottery workshop visit", "noun_ar": "زيارة ورش الفخار"}'),
  ('activity', 'pottery', 'Make your own pottery', 'اصنع قطعة فخار بيدك',
    '{"verb": "make your own piece of pottery", "noun": "pottery making session", "noun_ar": "ورشة لصنع قطعة فخار بيدك"}'),
  ('activity', 'hike', 'Hike', 'صعود الجبل سيرًا على الأقدام',
    '{"verb": "hike up for the view", "noun": "guided hike", "noun_ar": "صعود سيرًا على الأقدام مع المرشد", "headline": "Hiking", "headline_ar": "الهايكنج", "bring": ["closed_shoes", "sunscreen"]}'),
  ('activity', 'sandboard', 'Sandboarding', 'التزلج على الرمال',
    '{"verb": "try sandboarding on the dunes", "noun": "sandboarding session", "noun_ar": "تجربة التزلج على الرمال", "headline": "Sandboarding", "headline_ar": "التزلج على الرمال", "gear": "sandboards", "gear_ar": "ألواح التزلج", "bring": ["closed_shoes", "sunglasses"]}'),
  ('activity', 'campfire', 'Campfire', 'جلسة نار',
    '{"verb": "sit around the campfire with Bedouin tea and marshmallows", "noun": "campfire with Bedouin tea and marshmallows", "noun_ar": "جلسة نار مع شاي بدوي ومارشميلو", "headline": "Campfire", "headline_ar": "جلسة النار", "bring": ["jacket"]}'),
  ('activity', 'games', 'Group games', 'ألعاب جماعية',
    '{"verb": "join group games", "noun": "group games session", "noun_ar": "ألعاب جماعية مع المجموعة"}'),
  ('activity', 'safari', '4x4 desert drive', 'جولة بسيارات الدفع الرباعي',
    '{"verb": "ride a 4x4 over the dunes", "noun": "4x4 desert drive over the dunes", "noun_ar": "جولة بسيارات الدفع الرباعي على الكثبان", "headline": "4x4 desert safari", "headline_ar": "سفاري بسيارات الدفع الرباعي"}'),
  ('activity', 'quad', 'Quad bike ride', 'جولة بيتش باجي',
    '{"verb": "ride a quad bike in the desert", "noun": "quad bike ride in the desert", "noun_ar": "جولة بيتش باجي في الصحراء", "headline": "Quad biking", "headline_ar": "البيتش باجي", "bring": ["closed_shoes", "sunglasses"]}'),
  ('activity', 'camel', 'Camel ride', 'ركوب الجمال',
    '{"verb": "ride a camel", "noun": "short camel ride", "noun_ar": "جولة قصيرة على الجمال", "headline": "Camel ride", "headline_ar": "ركوب الجمال"}'),
  ('activity', 'horse', 'Horse riding', 'ركوب الخيل',
    '{"verb": "ride a horse", "noun": "short horse ride", "noun_ar": "جولة قصيرة على الخيل"}'),
  ('activity', 'swim', 'Swimming', 'السباحة',
    '{"verb": "swim", "noun": "time to swim", "noun_ar": "وقت للسباحة", "free": true, "bring": ["swimwear", "towel"]}'),
  ('activity', 'snorkel', 'Snorkeling', 'السنوركلينج',
    '{"verb": "snorkel over the reef", "noun": "snorkeling with your guide", "noun_ar": "سنوركلينج مع المرشد", "headline": "Snorkeling", "headline_ar": "السنوركلينج", "gear": "masks, snorkels, and fins", "gear_ar": "أقنعة وأنابيب تنفس وزعانف", "bring": ["swimwear", "towel", "sunscreen"]}'),
  ('activity', 'boat', 'Boat trip', 'رحلة بالقارب',
    '{"verb": "go out by boat", "noun": "shared boat trip", "noun_ar": "رحلة جماعية بالقارب", "headline": "Boat trip", "headline_ar": "رحلة بالقارب", "bring": ["sunscreen"]}'),
  ('activity', 'felucca', 'Felucca sail', 'جولة بالفلوكة',
    '{"verb": "sail on a felucca", "noun": "felucca sail on the Nile", "noun_ar": "جولة بالفلوكة في النيل", "headline": "Felucca sail", "headline_ar": "جولة بالفلوكة"}'),
  ('activity', 'balloon', 'Hot air balloon flight', 'رحلة بالمنطاد',
    '{"verb": "fly in a hot air balloon", "noun": "hot air balloon flight", "noun_ar": "رحلة بالمنطاد", "headline": "Hot air balloon", "headline_ar": "رحلة بالمنطاد", "bring": ["jacket"]}'),
  ('activity', 'spring', 'Swim in the spring', 'السباحة في العين',
    '{"verb": "swim in the spring", "noun": "time to swim in the spring", "noun_ar": "وقت للسباحة في عين الماء", "free": true, "bring": ["swimwear", "towel"]}'),
  ('activity', 'home_visit', 'Visit to a local home', 'زيارة بيت من بيوت القرية',
    '{"verb": "visit a local home", "noun": "visit to a local home", "noun_ar": "زيارة بيت من بيوت القرية"}');

insert into public.trip_options (kind, code, destination_id, label, label_ar, details)
select 'place', v.code, d.id, v.label, v.label_ar, jsonb_build_object(
  'line', v.line, 'line_ar', v.line_ar, 'see', v.see, 'see_ar', v.see_ar, 'do', to_jsonb(string_to_array(v.activities, ',')))
from (values
  ('fayoum', 'tunis_village', 'Tunis Village', 'قرية تونس',
    'a lakeside village known for its pottery workshops', 'قرية على ضفاف البحيرة مشهورة بورش الفخار',
    'the potters'' village of Tunis', 'قرية تونس وورش الفخار', 'walk,workshop_visit,pottery,horse,free_time,photo_stop'),
  ('fayoum', 'wadi_el_rayan', 'Wadi El Rayan', 'وادي الريان',
    'a protected desert area with waterfalls between two lakes', 'محمية صحراوية فيها شلالات بين بحيرتين',
    'the Wadi El Rayan waterfalls', 'شلالات وادي الريان', 'waterfalls,walk,safari,horse,photo_stop'),
  ('fayoum', 'mudawara', 'Al Mudawara Mountain', 'جبل المدورة',
    'a rocky viewpoint above the Wadi El Rayan lakes', 'مطل صخري فوق بحيرات وادي الريان',
    'the lakes from Al Mudawara Mountain', 'البحيرات من فوق جبل المدورة', 'hike,safari,photo_stop,sunset'),
  ('fayoum', 'magic_lake', 'Magic Lake', 'البحيرة المسحورة',
    'a lake among sand dunes whose colors change with the light', 'بحيرة بين الكثبان الرملية تتغير ألوانها مع الضوء',
    'Magic Lake among the sand dunes', 'البحيرة المسحورة بين الكثبان', 'sandboard,sunset,campfire,games,safari,quad,horse,camel,swim,stargazing,photo_stop'),
  ('fayoum', 'wadi_al_hitan', 'Wadi Al Hitan', 'وادي الحيتان',
    'a desert site on the UNESCO list with fossil whale skeletons', 'موقع صحراوي على قائمة اليونسكو فيه هياكل حيتان متحجرة',
    'the fossil whales of Wadi Al Hitan', 'حفريات الحيتان في وادي الحيتان', 'guided_visit,walk,hike,campfire,stargazing,photo_stop'),
  ('fayoum', 'lake_qarun', 'Lake Qarun', 'بحيرة قارون',
    'a large natural lake with fishing boats and birdlife', 'بحيرة طبيعية كبيرة فيها قوارب صيد وطيور',
    'Lake Qarun and its fishing boats', 'بحيرة قارون وقوارب الصيد', 'walk,boat,sunset,photo_stop'),
  ('dahab', 'blue_hole', 'Blue Hole', 'البلو هول',
    'a deep round drop in the reef, north of Dahab', 'حفرة بحرية عميقة وسط الشعاب شمال دهب',
    'the reef around the Blue Hole', 'الشعاب حول البلو هول', 'snorkel,swim,free_time,photo_stop'),
  ('dahab', 'three_pools', 'Three Pools', 'الثري بولز',
    'three shallow pools in the reef, south of Dahab', 'ثلاث برك ضحلة وسط الشعاب جنوب دهب',
    'the coral of the Three Pools', 'شعاب الثري بولز', 'snorkel,swim,camel,photo_stop'),
  ('dahab', 'ras_abu_galum', 'Ras Abu Galum', 'رأس أبو جالوم',
    'a protected coast with coral reef and Bedouin huts', 'محمية ساحلية فيها شعاب مرجانية وعشش بدوية',
    'the coast of Ras Abu Galum', 'ساحل رأس أبو جالوم', 'snorkel,swim,hike,camel,boat,free_time,photo_stop'),
  ('dahab', 'blue_lagoon', 'Blue Lagoon', 'البلو لاجون',
    'a shallow turquoise lagoon north of Ras Abu Galum', 'بحيرة ضحلة بلون الفيروز شمال رأس أبو جالوم',
    'the turquoise Blue Lagoon', 'البلو لاجون بمياهها الفيروزية', 'swim,free_time,campfire,stargazing,photo_stop'),
  ('dahab', 'coloured_canyon', 'Coloured Canyon', 'الوادي الملون',
    'a narrow sandstone canyon with bands of color', 'وادٍ ضيق من الحجر الرملي بخطوط ملونة',
    'the colored walls of the Coloured Canyon', 'جدران الوادي الملون', 'hike,walk,photo_stop'),
  ('dahab', 'mount_sinai', 'Mount Sinai', 'جبل موسى',
    'the mountain people climb at night to see the sunrise', 'الجبل الذي يصعده الزوار ليلًا لمشاهدة الشروق',
    'the sunrise from Mount Sinai', 'الشروق من فوق جبل موسى', 'hike,camel,photo_stop'),
  ('dahab', 'st_catherine', 'Saint Catherine''s Monastery', 'دير سانت كاترين',
    'a working monastery from the sixth century on the UNESCO list', 'دير قائم منذ القرن السادس على قائمة اليونسكو',
    'Saint Catherine''s Monastery', 'دير سانت كاترين', 'guided_visit,walk,photo_stop'),
  ('siwa', 'great_sand_sea', 'Great Sand Sea', 'بحر الرمال الأعظم',
    'a wide field of high dunes that starts at the oasis', 'كثبان عالية ممتدة تبدأ من عند الواحة',
    'the dunes of the Great Sand Sea', 'كثبان بحر الرمال الأعظم', 'safari,sandboard,sunset,campfire,camel,stargazing,photo_stop'),
  ('siwa', 'shali', 'Shali Fortress', 'قلعة شالي',
    'the old mud and salt brick town above the oasis', 'المدينة القديمة المبنية بالطين والملح فوق الواحة',
    'the old town of Shali', 'مدينة شالي القديمة', 'walk,guided_visit,free_time,sunset,photo_stop'),
  ('siwa', 'cleopatra_spring', 'Cleopatra''s Spring', 'عين كليوباترا',
    'a round stone pool fed by a natural spring', 'بركة حجرية مستديرة تملؤها عين طبيعية',
    'Cleopatra''s Spring among the palms', 'عين كليوباترا بين النخيل', 'spring,free_time,photo_stop'),
  ('siwa', 'oracle_temple', 'Temple of the Oracle', 'معبد الوحي',
    'the temple where Alexander the Great came to the oracle', 'المعبد الذي زاره الإسكندر الأكبر ليسأل الوحي',
    'the Temple of the Oracle', 'معبد الوحي', 'guided_visit,walk,photo_stop'),
  ('siwa', 'salt_lakes', 'Siwa salt lakes', 'بحيرات الملح في سيوة',
    'clear salt pools where swimmers float', 'برك ملح صافية يطفو فيها السابحون',
    'the salt lakes of Siwa', 'بحيرات الملح في سيوة', 'swim,free_time,photo_stop'),
  ('siwa', 'fatnas', 'Fatnas Island', 'جزيرة فطناس',
    'a palm grove on the lake, known for its sunset', 'بستان نخيل على البحيرة مشهور بمنظر الغروب',
    'the palm grove of Fatnas', 'نخيل جزيرة فطناس', 'sunset,walk,free_time,photo_stop'),
  ('marsa-alam', 'abu_dabbab', 'Abu Dabbab', 'أبو دباب',
    'a sandy bay where sea turtles come to feed', 'خليج رملي تأتي إليه السلاحف البحرية لتأكل',
    'the bay of Abu Dabbab', 'خليج أبو دباب', 'snorkel,swim,free_time,photo_stop'),
  ('marsa-alam', 'sataya', 'Sataya Reef', 'شعاب صطايح',
    'a large offshore reef, also called Dolphin Reef', 'شعاب كبيرة في عرض البحر تُعرف بشعاب الدلافين',
    'the lagoon of Sataya Reef', 'بحيرة شعاب صطايح', 'boat,snorkel,swim,photo_stop'),
  ('marsa-alam', 'samadai', 'Samadai Reef', 'شعاب صمداي',
    'a horseshoe reef with marked areas that protect dolphins', 'شعاب على شكل حدوة حصان فيها مناطق محددة لحماية الدلافين',
    'the horseshoe reef of Samadai', 'شعاب صمداي', 'boat,snorkel,swim,photo_stop'),
  ('marsa-alam', 'sharm_el_luli', 'Sharm El Luli', 'شرم اللولي',
    'a white sand beach inside Wadi El Gemal National Park', 'شاطئ رمال بيضاء داخل محمية وادي الجمال',
    'the beach of Sharm El Luli', 'شاطئ شرم اللولي', 'swim,snorkel,free_time,photo_stop'),
  ('marsa-alam', 'wadi_el_gemal', 'Wadi El Gemal', 'وادي الجمال',
    'a national park of desert valleys, mangroves, and coast', 'محمية تجمع الوديان الصحراوية والمانجروف والساحل',
    'the desert of Wadi El Gemal', 'صحراء وادي الجمال', 'safari,walk,hike,camel,campfire,stargazing,photo_stop'),
  ('hurghada', 'giftun', 'Giftun Island', 'جزيرة الجفتون',
    'a protected island with sandy beaches and coral reef', 'جزيرة محمية فيها شواطئ رملية وشعاب مرجانية',
    'the beaches of Giftun Island', 'شواطئ جزيرة الجفتون', 'boat,snorkel,swim,free_time,photo_stop'),
  ('hurghada', 'eastern_desert', 'Eastern Desert', 'الصحراء الشرقية',
    'the rocky desert between the Red Sea and the Nile', 'الصحراء الصخرية بين البحر الأحمر والنيل',
    'the mountains of the Eastern Desert', 'جبال الصحراء الشرقية', 'quad,safari,camel,campfire,sunset,stargazing,home_visit,photo_stop'),
  ('hurghada', 'hurghada_marina', 'Hurghada Marina', 'مارينا الغردقة',
    'the harbor walk with cafes and boats', 'ممشى الميناء بمقاهيه وقواربه',
    'Hurghada Marina', 'مارينا الغردقة', 'walk,free_time,boat,photo_stop'),
  ('luxor', 'valley_of_the_kings', 'Valley of the Kings', 'وادي الملوك',
    'the desert valley with the painted tombs of the pharaohs', 'الوادي الذي يضم مقابر الفراعنة الملونة',
    'the tombs of the Valley of the Kings', 'مقابر وادي الملوك', 'guided_visit,photo_stop'),
  ('luxor', 'karnak', 'Karnak Temples', 'معابد الكرنك',
    'a vast temple complex with a hall of 134 columns', 'مجموعة معابد ضخمة فيها بهو من 134 عمودًا',
    'the great columns of Karnak', 'أعمدة معابد الكرنك', 'guided_visit,free_time,photo_stop'),
  ('luxor', 'luxor_temple', 'Luxor Temple', 'معبد الأقصر',
    'a temple on the Nile in the middle of the city', 'معبد على النيل في قلب المدينة',
    'Luxor Temple beside the Nile', 'معبد الأقصر على النيل', 'guided_visit,free_time,photo_stop'),
  ('luxor', 'hatshepsut', 'Temple of Hatshepsut', 'معبد حتشبسوت',
    'the terraced temple of a queen, cut below the cliffs', 'معبد ملكة مدرج أسفل الجبل',
    'the terraces of Hatshepsut''s temple', 'مدرجات معبد حتشبسوت', 'guided_visit,photo_stop'),
  ('luxor', 'memnon', 'Colossi of Memnon', 'تمثالا ممنون',
    'two stone statues of Amenhotep III, about 18 meters high', 'تمثالان من الحجر لأمنحتب الثالث بارتفاع نحو 18 مترًا',
    'the Colossi of Memnon', 'تمثالي ممنون', 'photo_stop,guided_visit'),
  ('luxor', 'west_bank', 'West Bank of Luxor', 'البر الغربي',
    'the side of the Nile with the tombs, temples, and fields', 'جانب النيل الذي يضم المقابر والمعابد والحقول',
    'the West Bank of the Nile', 'البر الغربي للنيل', 'balloon,walk,camel,horse,free_time,photo_stop'),
  ('aswan', 'philae', 'Philae Temple', 'معبد فيلة',
    'the island temple of Isis, reached by boat', 'معبد إيزيس على جزيرة تصل إليها بالقارب',
    'the island temple of Philae', 'معبد فيلة على جزيرته', 'boat,guided_visit,photo_stop'),
  ('aswan', 'abu_simbel', 'Abu Simbel', 'أبو سمبل',
    'two temples of Ramses II, moved above Lake Nasser', 'معبدان لرمسيس الثاني نُقلا إلى أعلى بحيرة ناصر',
    'the temples of Abu Simbel', 'معبدي أبو سمبل', 'guided_visit,free_time,photo_stop'),
  ('aswan', 'nubian_village', 'Nubian village', 'القرية النوبية',
    'a village of painted houses on the west bank of the Nile', 'قرية ببيوت ملونة على البر الغربي للنيل',
    'the painted houses of a Nubian village', 'البيوت الملونة في القرية النوبية', 'walk,home_visit,camel,felucca,free_time,photo_stop'),
  ('aswan', 'high_dam', 'Aswan High Dam', 'السد العالي',
    'the dam that holds back Lake Nasser', 'السد الذي يحجز مياه بحيرة ناصر',
    'the view from the High Dam', 'المنظر من فوق السد العالي', 'guided_visit,photo_stop'),
  ('aswan', 'unfinished_obelisk', 'Unfinished Obelisk', 'المسلة الناقصة',
    'an ancient obelisk still lying in its granite quarry', 'مسلة قديمة ما زالت في محجر الجرانيت',
    'the Unfinished Obelisk in its quarry', 'المسلة الناقصة في محجرها', 'guided_visit,photo_stop'),
  ('aswan', 'elephantine', 'Elephantine Island', 'جزيرة إلفنتين',
    'a Nile island with ruins and a Nubian village', 'جزيرة في النيل فيها آثار وقرية نوبية',
    'Elephantine Island from the water', 'جزيرة إلفنتين من النيل', 'felucca,walk,guided_visit,photo_stop')
) as v(destination, code, label, label_ar, line, line_ar, see, see_ar, activities)
join public.destinations d on d.slug = v.destination;

insert into public.trip_options (kind, code, city, label, label_ar, details)
select 'meeting_point', v.code, v.city, v.label, v.label_ar,
  jsonb_build_object('map_url', 'https://www.google.com/maps/search/?api=1&query=' || v.query)
from (values
  ('gobus_tahrir', 'cairo', 'Go Bus station, Tahrir Square', 'محطة جو باص، ميدان التحرير', 'Go+Bus+Tahrir+Cairo'),
  ('ramses_station', 'cairo', 'Ramses Railway Station, main entrance', 'محطة قطار رمسيس، المدخل الرئيسي', 'Ramses+Railway+Station+Cairo'),
  ('giza_metro', 'giza', 'Giza Metro station', 'محطة مترو الجيزة', 'Giza+Metro+Station'),
  ('sidi_gaber', 'alexandria', 'Sidi Gaber Railway Station', 'محطة قطار سيدي جابر', 'Sidi+Gaber+Railway+Station+Alexandria'),
  ('dahab_lighthouse', 'dahab', 'Dahab Lighthouse', 'فنار دهب', 'Dahab+Lighthouse'),
  ('hurghada_marina_gate', 'hurghada', 'Hurghada Marina, main entrance', 'مارينا الغردقة، المدخل الرئيسي', 'Hurghada+Marina'),
  ('port_ghalib_marina', 'marsa_alam', 'Port Ghalib Marina', 'مارينا بورت غالب', 'Port+Ghalib+Marina'),
  ('luxor_temple_gate', 'luxor', 'Luxor Temple, main entrance', 'معبد الأقصر، المدخل الرئيسي', 'Luxor+Temple'),
  ('aswan_station', 'aswan', 'Aswan Railway Station', 'محطة قطار أسوان', 'Aswan+Railway+Station'),
  ('shali_square', 'siwa', 'Shali Fortress, main square', 'ميدان قلعة شالي', 'Shali+Fortress+Siwa')
) as v(code, city, label, label_ar, query);

create trigger trip_options_audit
  after insert or update on public.trip_options
  for each row execute function private.audit_row_change(
    'trip_option', 'kind,code,label,label_ar,destination_id,city,details,is_active'
  );

-- ============================================================================ grants
revoke all on function
  private.guard_trip_drafts(), private.trip_answers_missing(jsonb), private.trip_photo_boxes(jsonb),
  private.trip_photos_missing(uuid, boolean, jsonb, uuid), private.guard_trip_photo_check(),
  private.guard_standard_trips(), private.guard_departure_group(), private.guard_trip_options(),
  private.guard_trip_option_requests(),
  api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean)
  from public, anon, authenticated, service_role;
grant execute on function api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean) to service_role;
