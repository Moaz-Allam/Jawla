-- Spec 0007 AC-8 (amended 2026-11-19, owner): a booking reference search looks at every booking the
-- agency can see, upcoming and past, whatever the trip filter, like the departure filter. Same function
-- and signature as migration `agency_portal`, so its grants (authenticated only) stay; one change in the
-- WHERE clause: a reference set means no time and no trip filter.
create or replace function api.agency_bookings(
  p_view text default 'upcoming',
  p_trip_id uuid default null,
  p_departure_id uuid default null,
  p_reference text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  reference text, trip_id uuid, trip_title text, departure_id uuid, departs_at timestamptz,
  adults smallint, children smallint, status text, confirmed_at timestamptz, cancelled_at timestamptz,
  lead_name text, lead_phone text, total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_view is null or p_view not in ('upcoming', 'past', 'recent') then
    raise exception using message = 'invalid_view', detail = 'The view is upcoming, past, or recent.';
  end if;

  return query
  select b.reference, b.trip_id, t.title, b.departure_id, dp.departs_at, b.adults, b.children, b.status,
    b.confirmed_at, b.cancelled_at,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then (select bt.full_name from public.booking_travelers bt where bt.booking_id = b.id and bt.position = 1)
    end,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then b.lead_phone
    end,
    count(*) over ()
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  join public.departures dp on dp.id = b.departure_id
  where b.agency_id = (select private.my_agency_id())
    and t.status in ('published', 'unpublished')
    and b.confirmed_at is not null
    and (p_reference is null or b.reference = p_reference)
    and case
      when p_departure_id is not null then b.departure_id = p_departure_id
      -- A reference is unique: found whether its departure is upcoming or past, on any trip.
      when p_reference is not null then true
      when p_view = 'recent' then p_trip_id is null or b.trip_id = p_trip_id
      else (p_trip_id is null or b.trip_id = p_trip_id)
        and case when p_view = 'upcoming' then dp.departs_at > now() else dp.departs_at <= now() end
    end
  order by
    case when p_view = 'recent' then b.confirmed_at end desc,
    case when p_view = 'past' then dp.departs_at end desc,
    case when p_view = 'upcoming' then dp.departs_at end asc,
    b.reference
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
