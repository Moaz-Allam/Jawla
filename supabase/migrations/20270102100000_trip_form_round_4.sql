-- Spec 0040 (owner 2027-01-02, notes from Taye3): the trip form's fourth round, for public trips.
--   1. The plan has no places: each day is one stop (`place = 'day'`) with its activities in order, in
--      its `typed` list; one picked from Leal's list keeps its `id`. An activity's name is at most
--      10 words; a short description is optional. An offer for a custom trip keeps its places.
--   2. No question about a shop or the drinks any more.
--   3. A meeting point may be one the agency names itself (`answers.meetingOwn`: city, name, and a
--      Google Maps link if it has one).
--   4. Photos come day by day: a cover, then up to 5 under each day (`slot` 'day_1' to 'day_15'); every
--      day has at least one, and a page still has at least 6. The photo check by Leal stays.
-- Nothing stored changes: trips, drafts, bookings and payments read the same. The add-ons read the
-- stops as before, so a day's activities are sold as a place's were.

-- ============================================================================ a plan of days
-- A plan of days (spec 0040): every stop is a day, as `photoBoxes` reads it; a plan with no stop yet
-- is one too, since only an offer (which has its own photos) still has places.
create function private.is_day_plan(a jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
    where s ->> 'place' is distinct from 'day'
  )
$$;

create or replace function private.trip_answers_missing(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array(
    select q.id from (values
      ('destination', true),
      -- Spec 0035: a public trip's cities, or an offer's (and an older trip's) one city.
      ('city', not (a ? 'cities')), ('cities', not (a ? 'city')),
      ('length', true), ('start', true), ('end', true),
      ('nights', a ->> 'length' = 'overnight'), ('stay', a ->> 'length' = 'overnight'),
      ('stayOther', a ->> 'length' = 'overnight' and a ->> 'stay' = 'other'),
      ('groupMax', true), ('groupMin', true),
      ('languages', true), ('minAge', true), ('effort', true), ('audience', true), ('notSuitable', true),
      -- Spec 0040: a public trip no longer asks about a shop or the drinks.
      ('stops', true), ('join', true),
      -- Spec 0034: a meeting point whenever travelers may come to one; spec 0035: one in each city.
      -- Spec 0040: or a point the agency named itself (`meetingOwn`).
      ('meetingPoint', a ->> 'join' in ('meeting', 'both') and not (a ? 'meetingPoints') and not (a ? 'meetingOwn')),
      ('meetingPoints', a ->> 'join' in ('meeting', 'both') and not (a ? 'meetingPoint') and not (a ? 'meetingOwn')),
      ('vehicle', true), ('ac', a ->> 'vehicle' <> 'none'), ('driveMinutes', a ->> 'vehicle' <> 'none'),
      ('meals', true), ('photography', true),
      ('bring', true), ('notAllowed', true), ('price', true)
    ) as q(id, asked)
    where coalesce(q.asked, false)
      and (a -> q.id is null or a -> q.id in ('null'::jsonb, '""'::jsonb, '[]'::jsonb))
  )
  || case when a ->> 'length' = 'day' and (a ? 'nights' or a ? 'stay') then array['nights'] else '{}'::text[] end
  || case when a ? 'join' and a ->> 'join' not in ('meeting', 'hotel', 'both') then array['join'] else '{}'::text[] end
  || case when a ? 'city' and a ? 'cities' then array['cities'] else '{}'::text[] end;
$$;

-- ============================================================================ photos day by day
alter table public.trip_media drop constraint trip_media_slot_values;
alter table public.trip_media add constraint trip_media_slot_values check (
  slot in ('cover', 'place', 'activity', 'group', 'second_place', 'food', 'vehicle', 'room', 'more')
  or slot ~ '^day_([1-9]|1[0-5])$'
);

create or replace function private.trip_photo_boxes(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Spec 0040: a plan of days asks for a cover and each day's photos.
  select case when private.is_day_plan(a) then
    array['cover'] || array(
      select 'day_' || d from generate_series(1,
        case when a ->> 'length' = 'overnight' and jsonb_typeof(a -> 'nights') = 'number'
          then least((a ->> 'nights')::integer + 1, 15) else 1 end) d)
  else array['cover', 'place', 'activity', 'group']
    || case when jsonb_typeof(a -> 'stops') = 'array'
         and (select count(distinct private.stop_place_key(s)) from jsonb_array_elements(a -> 'stops') s) > 1
       then array['second_place'] else '{}'::text[] end
    || case when jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")') then array['food'] else '{}'::text[] end
    || case when a ->> 'vehicle' <> 'none' then array['vehicle'] else '{}'::text[] end
    || case when a ->> 'length' = 'overnight' then array['room'] else '{}'::text[] end
  end;
$$;

create or replace function private.trip_photo_subject(a jsonb, p_slot text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  with stops as (
    -- Spec 0035: only an offer (the answers with a date) still marks the place it is mainly about; a
    -- public trip's first place leads, even where an older draft still marks another one.
    -- A place the agency named itself stands for its name (`placeKey`).
    select private.stop_place_key(s) as place, s -> 'doing' as doing, s -> 'typed' as typed,
      private.stop_place_key(s) = private.stop_place_key(coalesce(
        case when a ? 'date' then jsonb_path_query_first(a, '$.stops[*] ? (@.main == true)') end,
        a -> 'stops' -> 0)) as main
    from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
    where s ->> 'place' is not null
  )
  select case
    -- Spec 0040: a plan of days: the cover shows its destination, a day's photos that day.
    when p_slot ~ '^day_[0-9]{1,2}$' then case
      when private.is_day_plan(a) and substring(p_slot from 5)::integer <=
        case when a ->> 'length' = 'overnight' and jsonb_typeof(a -> 'nights') = 'number'
          then (a ->> 'nights')::integer + 1 else 1 end
      then array['day:' || substring(p_slot from 5)] else '{}'::text[] end
    when p_slot = 'cover' and private.is_day_plan(a) then
      array_remove(array['destination:' || (a ->> 'destination')], null)
    when p_slot in ('cover', 'place') then array(select distinct 'place:' || place from stops where main)
    when p_slot = 'activity' then array(
      select 'place:' || place from stops where main
      union
      -- A photo stop or free time is not what the activity photo shows.
      select 'do:' || (d ->> 'id') from stops
      cross join lateral jsonb_array_elements(case when jsonb_typeof(doing) = 'array' then doing else '[]' end) d
      where main and d ->> 'id' not in ('photo_stop', 'free_time')
      union
      -- Spec 0035: the activities the agency typed there, by their words.
      select 'typed:' || lower(t ->> 'text') from stops
      cross join lateral jsonb_array_elements(case when jsonb_typeof(typed) = 'array' then typed else '[]' end) t
      where main)
    when p_slot = 'second_place' then array(select distinct 'place:' || place from stops where not main)
    when p_slot = 'vehicle' then
      case when a ->> 'vehicle' <> 'none' then array['vehicle:' || (a ->> 'vehicle')] else '{}'::text[] end
    when p_slot = 'room' then
      case when a ->> 'length' = 'overnight' and a ->> 'stay' is not null then array['stay:' || case
        when a ->> 'stay' = 'other' then 'other:' || lower(coalesce(a ->> 'stayOther', ''))
        else a ->> 'stay' end] else '{}'::text[] end
    when p_slot = 'food' and not coalesce(jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")'), false) then '{}'::text[]
    -- The group, the food, the extra photos, and the videos.
    else array_remove(array['destination:' || (a ->> 'destination')], null)
  end;
$$;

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
      -- Spec 0040: every photo of a day counts, as every extra one does.
      || case when (select count(distinct slot) filter (where slot <> 'more' and slot !~ '^day_')
                    + count(*) filter (where slot = 'more' or slot ~ '^day_')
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
      -- Spec 0035 (owner 2026-12-31): a photo may be upright; it is still at least 1280 pixels wide.
      if new.width < 1280 then
        raise exception using message = 'photo_too_small', detail = 'A trip photo is at least 1280 pixels wide.';
      end if;
      -- Spec 0040: up to 5 photos under each day of the plan.
      if new.slot ~ '^day_[0-9]{1,2}$' and (
        select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = new.slot
      ) >= 5 then
        raise exception using message = 'media_limit', detail = 'A day has at most 5 photos.';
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
        -- Spec 0040: each day's photos after the cover, day by day, in the order they came.
        when 'more' then 10 + (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = 'more')
        else 100 + 10 * substring(new.slot from 5)::integer
          + (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = new.slot)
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

create or replace function private.answers_own_texts(a jsonb)
returns table (text text, max_length integer)
language sql
immutable
set search_path = ''
as $$
  select t ->> 'text', 60
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s,
    jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
  union all
  select t ->> 'about', 200
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s,
    jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
  where t ? 'about'
  union all
  select s ->> 'placeName', 60
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
  where s ? 'placeName'
  union all
  select a ->> 'stayOther', 60 where a ? 'stayOther'
  -- Spec 0040: a meeting point the agency named itself.
  union all
  select m ->> 'name', 60
  from jsonb_array_elements(case when jsonb_typeof(a -> 'meetingOwn') = 'array' then a -> 'meetingOwn' else '[]' end) m
$$;

create or replace function private.guard_trip_own_words()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.answers is null or (tg_op = 'UPDATE' and new.answers is not distinct from old.answers) then
    return new;
  end if;
  if exists (
    select 1 from private.answers_own_texts(new.answers) x
    where x.text is null or char_length(x.text) not between 2 and x.max_length
      or x.text <> btrim(x.text) or x.text ~ '[[:cntrl:]]' or x.text ~ '\s{2}'
  ) then
    raise exception using message = 'invalid_input', detail = 'The agency''s own words are one line of 2 to 60 characters (200 for a description).';
  end if;
  -- Spec 0040: an activity's name is at most 10 words.
  if exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(new.answers -> 'stops') = 'array' then new.answers -> 'stops' else '[]' end) s,
      jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
    where cardinality(regexp_split_to_array(btrim(coalesce(t ->> 'text', '')), '\s+')) > 10
  ) then
    raise exception using message = 'invalid_input', detail = 'An activity''s name is at most 10 words.';
  end if;
  -- Spec 0040: a meeting point's own map link is a Google Maps address, as the trip's own column.
  if exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(new.answers -> 'meetingOwn') = 'array' then new.answers -> 'meetingOwn' else '[]' end) m
    where m ? 'map' and (jsonb_typeof(m -> 'map') <> 'string' or char_length(m ->> 'map') > 500
      or (m ->> 'map') !~ '^https://((www\.)?google\.com(\.eg)?/maps|maps\.google\.com(\.eg)?|maps\.app\.goo\.gl|goo\.gl/maps)([/?#][A-Za-z0-9._~:/?#@!$&''()*+,;=%-]*)?$')
  ) then
    raise exception using message = 'invalid_map_url', detail = 'A meeting point''s map link is a Google Maps address.';
  end if;
  if exists (select 1 from private.answers_own_texts(new.answers) x where private.contact_in_text(x.text)) then
    raise exception using message = 'contact_in_text', detail = 'A trip page holds no phone number, email or link.';
  end if;
  return new;
end;
$$;

-- ============================================================================ grants
revoke all on function private.is_day_plan(jsonb) from public, anon, authenticated, service_role;
