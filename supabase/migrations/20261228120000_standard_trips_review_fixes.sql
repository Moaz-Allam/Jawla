-- Spec 0031, fixes from its security and slice reviews (2026-12-28).
--
--   trip_media.approved_for   what a photo was checked against (its place, activities, vehicle...). It
--                             fills its box only while the plan still has all of that, so an approved
--                             photo never moves to a trip about something else.
--   trip_media.on_page        kept by triggers: the photo belongs to the page as it is live now. One
--                             rule for visitors: approved and on the page. A photo approved for a page
--                             that is still being written stays hidden, on an old trip too.
--   trip_drafts.held_back     why a trip that passed the photo check could not go live, so the form can
--                             say it instead of waiting for ever.
--
-- Also: an agency never chooses a photo's id (it could swap the file an admin was looking at); a date's
-- group check runs after the guard that settles its status, and covers the smallest group and the
-- form's time; a trip that comes off the site leaves the waiting line; the page is written only from
-- the draft the server read; and a few sentences of the lists that said more than we know.
--
-- The code that is live before this one keeps working: the new argument has a default, and an approval
-- without `approved_for` is checked against the draft as it is.
-- New guard codes (P0001): seats_below_group {min}, date_time_fixed {time}, draft_changed.

-- ============================================================================ what a photo shows
-- The parts of the plan a box's photo stands for (mirrored by `photoSubject` in
-- src/lib/trips/standard/photos.ts). Empty: these answers do not ask for the box, or not yet.
create function private.trip_photo_subject(a jsonb, p_slot text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  with stops as (
    select s ->> 'place' as place, s -> 'doing' as doing, s ->> 'place' = coalesce(
        jsonb_path_query_first(a, '$.stops[*] ? (@.main == true).place') #>> '{}', a #>> '{stops,0,place}') as main
    from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
    where s ->> 'place' is not null
  )
  select case
    when p_slot in ('cover', 'place') then array(select distinct 'place:' || place from stops where main)
    when p_slot = 'activity' then array(
      select 'place:' || place from stops where main
      union
      -- A photo stop or free time is not what the activity photo shows.
      select 'do:' || (d ->> 'id') from stops
      cross join lateral jsonb_array_elements(case when jsonb_typeof(doing) = 'array' then doing else '[]' end) d
      where main and d ->> 'id' not in ('photo_stop', 'free_time'))
    when p_slot = 'second_place' then array(select distinct 'place:' || place from stops where not main)
    when p_slot = 'vehicle' then
      case when a ->> 'vehicle' <> 'none' then array['vehicle:' || (a ->> 'vehicle')] else '{}'::text[] end
    when p_slot = 'room' then
      case when a ->> 'length' = 'overnight' and a ->> 'stay' is not null then array['stay:' || (a ->> 'stay')] else '{}'::text[] end
    when p_slot = 'food' and not coalesce(jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")'), false) then '{}'::text[]
    -- The group, the food, the extra photos, and the videos.
    else array_remove(array['destination:' || (a ->> 'destination')], null)
  end;
$$;

-- Whether a photo or video belongs to a page with these answers. An old trip shows what has no box.
create function private.trip_media_fits(p_standard boolean, p_answers jsonb, p_kind text, p_slot text, p_approved_for text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when not p_standard then p_slot is null
    when p_kind = 'photo' and p_slot is null then false
    else cardinality(p_approved_for) > 0
      and p_approved_for <@ private.trip_photo_subject(p_answers, coalesce(p_slot, 'video'))
  end;
$$;

-- What a photo is checked against now: the answers being written, else the live ones.
create function private.trip_photo_subject_now(p_trip_id uuid, p_slot text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select private.trip_photo_subject(
    jsonb_build_object('destination', d.slug) || coalesce(f.answers, t.answers, '{}'::jsonb), coalesce(p_slot, 'video'))
  from public.trips t
  join public.destinations d on d.id = t.destination_id
  left join public.trip_drafts f on f.trip_id = t.id
  where t.id = p_trip_id;
$$;

alter table public.trip_media
  add column approved_for text[] not null default '{}'
    constraint trip_media_approved_for_shape check (
      cardinality(approved_for) <= 40 and array_position(approved_for, null) is null
      and octet_length(array_to_string(approved_for, ',')) <= 4000
    ),
  add column on_page boolean not null default true;

comment on column public.trip_media.approved_for is
  'Spec 0031: what the photo was checked against, such as place:blue_hole. It fills its box while the plan still has all of it.';
comment on column public.trip_media.on_page is
  'Spec 0031: the photo belongs to the live page. Kept by triggers; visitors see approved media on the page.';

grant select (on_page) on public.trip_media to anon;
grant update (approved_for) on public.trip_media to authenticated;

-- As before (standard_trips), with the two new columns among those that may change after upload.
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
  v_mutable text[] := array['position', 'caption', 'review', 'reject_reason', 'reviewed_at', 'reviewed_by', 'approved_for', 'on_page'];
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

-- As before, and: approved photos count only where they fit, and an old page holds no boxed photo.
create or replace function private.trip_photos_missing(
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
      and m.id is distinct from p_without
      and private.trip_media_fits(p_standard, p_answers, m.kind, m.slot, m.approved_for)
  )
  select case
    when p_standard then
      array(select b from unnest(private.trip_photo_boxes(p_answers)) b where b not in (select slot from approved))
      -- One photo for each named box, and every extra one: two in a box still make one picture.
      || case when (select count(distinct slot) filter (where slot <> 'more') + count(*) filter (where slot = 'more')
                    from approved) < 6 then array['min'] else '{}'::text[] end
    when not exists (select 1 from approved) then array['photo']
    else '{}'::text[]
  end;
$$;

create or replace function private.guard_trip_photo_check()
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
  if tg_op <> 'DELETE' then
    select t.* into v_trip from public.trips t where t.id = new.trip_id;
  end if;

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
      -- The photo check names a photo by its id, so an agency never chooses one: with a chosen id it
      -- could put another file behind the photo an admin is looking at.
      new.id := gen_random_uuid();
      -- The page writes its own picture descriptions; an agency never types one.
      new.caption := null;
      new.review := 'pending';
      new.reviewed_at := null;
      new.reviewed_by := null;
      new.approved_for := '{}';
    else
      new.review := 'approved';
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
      new.approved_for := private.trip_photo_subject_now(new.trip_id, new.slot);
    end if;
    new.on_page := private.trip_media_fits(v_trip.standard, v_trip.answers, new.kind, new.slot, new.approved_for);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.slot is not null then
      new.position := old.position;
    end if;
    if v_caller = 'user' and (new.caption is distinct from old.caption
      or new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason
      or new.approved_for is distinct from old.approved_for) then
      raise exception using message = 'forbidden_column', detail = 'Only Leal checks photos and writes captions.';
    end if;
    if new.review <> 'approved' then
      new.approved_for := '{}';
    elsif old.review <> 'approved' and new.approved_for is not distinct from old.approved_for then
      -- The photo check says what the admin saw; without it, the plan as it is now.
      new.approved_for := private.trip_photo_subject_now(new.trip_id, new.slot);
    end if;
    new.on_page := private.trip_media_fits(v_trip.standard, v_trip.answers, new.kind, new.slot, new.approved_for);
    if new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason
      or new.approved_for is distinct from old.approved_for then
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

-- New answers on the page: which photos belong to it now (the trigger above works out each one).
create function private.settle_trip_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.trip_media m set on_page = not m.on_page
  where m.trip_id = new.id
    and m.on_page is distinct from private.trip_media_fits(new.standard, new.answers, m.kind, m.slot, m.approved_for);
  return null;
end;
$$;

create trigger trips_media_on_page
  after update on public.trips
  for each row
  when (new.standard is distinct from old.standard or new.answers is distinct from old.answers)
  execute function private.settle_trip_media();

-- The photos already approved were checked against the plan they are on.
update public.trip_media m
set approved_for = case
  when m.kind = 'photo' and m.slot is null then '{}'::text[]
  else private.trip_photo_subject(
    jsonb_build_object('destination', d.slug) || coalesce(t.answers, f.answers, '{}'::jsonb), coalesce(m.slot, 'video'))
end
from public.trips t
join public.destinations d on d.id = t.destination_id
left join public.trip_drafts f on f.trip_id = t.id
where t.id = m.trip_id and (m.slot is not null or m.kind = 'video' or t.standard) and m.review = 'approved';

drop policy trip_media_select_public on public.trip_media;
create policy trip_media_select_public on public.trip_media
  for select to anon
  using (review = 'approved' and on_page and exists (select 1 from public.trips t where t.id = trip_id));

drop trigger trip_media_review_audit on public.trip_media;
create trigger trip_media_review_audit
  after update on public.trip_media
  for each row
  when (new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason)
  execute function private.audit_row_change('trip_media', 'trip_id,review,reject_reason,approved_for');

-- ============================================================================ the waiting line
alter table public.trip_drafts
  add column held_back jsonb
    constraint trip_drafts_held_back_shape check (
      jsonb_typeof(held_back) = 'object' and jsonb_typeof(held_back -> 'code') = 'string'
      and octet_length(held_back::text) <= 500
    );

comment on column public.trip_drafts.held_back is
  'Spec 0031: why the trip could not go live after its photos passed ({"code", "detail"}). Cleared by a new answer or a new try.';

create or replace function private.guard_trip_drafts()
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
      new.held_back := null;
    end if;
  else
    new.created_at := now();
  end if;
  new.submitted_at := case when new.submitted_at is null then null else now() end;
  new.submitted_by := case when new.submitted_at is null then null else auth.uid() end;
  if new.submitted_at is not null then
    new.held_back := null;
  end if;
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

-- A trip taken off the site, or hidden by an admin, does not come back by itself when a photo passes.
create function private.withdraw_trip_form()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.trip_drafts d set submitted_at = null where d.trip_id = new.id and d.submitted_at is not null;
  return null;
end;
$$;

create trigger trips_withdraw_form
  after update on public.trips
  for each row
  when ((old.status = 'published' and new.status <> 'published') or (new.hidden_by_admin and not old.hidden_by_admin))
  execute function private.withdraw_trip_form();

-- ============================================================================ dates
-- Runs after `departures_guard`, which settles the status of a new date: before it, a date sent as
-- cancelled passed this check and then went on sale. A new date holds at least the smallest group
-- (later its seats may go down: the agency also sells elsewhere) and leaves at the form's time.
create or replace function private.guard_departure_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip record;
  v_time text;
begin
  if tg_op = 'UPDATE' and (new.status <> 'scheduled' or (
    new.allocated_seats is not distinct from old.allocated_seats and new.departs_at is not distinct from old.departs_at)) then
    return new;
  end if;
  -- FOR SHARE, so a smaller group (which locks the trip) and this write cannot pass each other.
  select t.group_max, t.group_min, t.standard, t.answers ->> 'start' as starts into v_trip
  from public.trips t where t.id = new.trip_id for share;
  if not v_trip.standard then
    return new;
  end if;
  if v_trip.group_max is null then
    raise exception using message = 'trip_form_required', detail = 'Finish the form before adding dates.';
  end if;
  if new.allocated_seats > v_trip.group_max then
    raise exception using message = 'seats_above_group', detail = json_build_object('max', v_trip.group_max)::text;
  end if;
  if tg_op = 'INSERT' and new.allocated_seats < v_trip.group_min then
    raise exception using message = 'seats_below_group', detail = json_build_object('min', v_trip.group_min)::text;
  end if;
  v_time := to_char(new.departs_at at time zone 'Africa/Cairo', 'HH24:MI');
  if v_time <> v_trip.starts
    -- A date from before a new start time keeps its own when only its day moves.
    and not (tg_op = 'UPDATE' and v_time = to_char(old.departs_at at time zone 'Africa/Cairo', 'HH24:MI')) then
    raise exception using message = 'date_time_fixed', detail = json_build_object('time', v_trip.starts)::text;
  end if;
  return new;
end;
$$;

drop trigger departures_group_size on public.departures;
create trigger departures_size_of_group
  before insert or update on public.departures
  for each row execute function private.guard_departure_group();

-- ============================================================================ the only way in
-- As before, and: with `p_draft_version` the page is written only while the draft is still the one the
-- server read (its `updated_at`), checked under the trip's lock.
drop function api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean);
create function api.apply_trip_form(
  p_user_id uuid, p_trip_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_publish boolean,
  p_draft_version timestamptz default null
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

  if p_draft_version is not null then
    perform 1 from public.trip_drafts d
    where d.trip_id = p_trip_id and d.updated_at = p_draft_version
    for update;
    if not found then
      raise exception using message = 'draft_changed', detail = 'The answers changed after the server read them.';
    end if;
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
  update public.trip_drafts d set submitted_at = null, held_back = null
  where d.trip_id = p_trip_id and (d.submitted_at is not null or d.held_back is not null);
  perform set_config('leal.audit_actor', '', true);

  return jsonb_build_object('status', v.status, 'slug', v.slug, 'was', v_old.status);
end;
$$;

-- ============================================================================ the lists
-- A meeting point's map link follows the same rule as a trip's (trips_meeting_point_map_url_format), so
-- one that the list takes can always be published. `not valid`: rows from before are left alone.
alter table public.trip_options drop constraint trip_options_details_keys;
alter table public.trip_options add constraint trip_options_details_keys check (
  case kind
    when 'place' then details ?& array['line', 'line_ar', 'see', 'see_ar', 'do'] and jsonb_typeof(details -> 'do') = 'array'
    when 'activity' then details ?& array['verb', 'noun', 'noun_ar']
    else details ? 'map_url' and char_length(details ->> 'map_url') <= 500
      and details ->> 'map_url' ~ '^https://((www\.)?google\.com(\.eg)?/maps|maps\.google\.com(\.eg)?|maps\.app\.goo\.gl|goo\.gl/maps)([/?#][A-Za-z0-9._~:/?#@!$&''()*+,;=%-]*)?$'
  end
) not valid;

-- The mountain is not a sunrise on every trip: the sunrise is an activity of its own, which the form
-- takes only at the hour the sun rises. Text an admin already changed stays as it is.
insert into public.trip_options (kind, code, label, label_ar, details) values
  ('activity', 'sunrise', 'Watch the sunrise', 'مشاهدة الشروق',
    '{"verb": "watch the sunrise", "noun": "sunrise stop", "noun_ar": "مشاهدة الشروق", "headline": "Sunrise", "headline_ar": "الشروق", "free": true, "bring": ["jacket"]}')
on conflict (kind, code) do nothing;
update public.trip_options set details = details || jsonb_build_object(
  'line', 'a 2,285 meter mountain with a camel path and a stepped path to the top',
  'line_ar', 'جبل بارتفاع 2285 مترًا يصعده الزوار من طريق الجمال أو طريق الدرج')
where kind = 'place' and code = 'mount_sinai' and details ->> 'line' = 'the mountain people climb at night to see the sunrise';
update public.trip_options set details = details || jsonb_build_object(
  'see', 'the view from the top of Mount Sinai', 'see_ar', 'المنظر من قمة جبل موسى')
where kind = 'place' and code = 'mount_sinai' and details ->> 'see' = 'the sunrise from Mount Sinai';
update public.trip_options set details = jsonb_set(details, '{do}', (details -> 'do') || '["sunrise"]')
where kind = 'place' and code = 'mount_sinai' and not details -> 'do' ? 'sunrise';

update public.trip_options set details = details || jsonb_build_object(
  'line', 'the terraced temple of a queen, built against the cliffs')
where kind = 'place' and code = 'hatshepsut' and details ->> 'line' = 'the terraced temple of a queen, cut below the cliffs';

-- Reads right on its own and after a preposition ("في تمثالا" does not).
update public.trip_options set label_ar = 'منطقة تمثالي ممنون'
where kind = 'place' and code = 'memnon' and label_ar = 'تمثالا ممنون';

-- Two cities a trip can leave from had no meeting point.
insert into public.trip_options (kind, code, city, label, label_ar, details)
select 'meeting_point', v.code, v.city, v.label, v.label_ar,
  jsonb_build_object('map_url', 'https://www.google.com/maps/search/?api=1&query=' || v.query)
from (values
  ('fayoum_waterwheels', 'fayoum', 'The waterwheels, Fayoum city center', 'السواقي، وسط مدينة الفيوم', 'Fayoum+Waterwheels'),
  ('sharm_old_market', 'sharm_el_sheikh', 'Al Sahaba Mosque, Old Market', 'مسجد الصحابة، السوق القديم', 'Al+Sahaba+Mosque+Sharm+El+Sheikh')
) as v(code, city, label, label_ar, query)
on conflict (kind, code) do nothing;

-- ============================================================================ grants
revoke all on function
  private.trip_photo_subject(jsonb, text), private.trip_media_fits(boolean, jsonb, text, text, text[]),
  private.trip_photo_subject_now(uuid, text), private.settle_trip_media(), private.withdraw_trip_form(),
  api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean, timestamptz) to service_role;
