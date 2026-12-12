-- Customer reviews follow ups (spec 0022 security and slice review fixes, 2026-12-11), after the
-- customer_reviews migration went live with PR #45 (2026-12-12):
--   1. The contact rule also catches capital letter domains, more endings (.travel, .tours, .world,
--      ...), "gmail", "hotmail", "icloud", and numbers split by invisible characters; dots and slashes
--      between digits no longer join them, so dates pass.
--   2. A booking writes at most 3 reviews in all (deleted ones count, from the audit log), so a link
--      cannot loop post and delete; the edit audit keeps the status; deleting a review audits its reply.
--   3. Public reads show reviews only for trips the public can see, at most 100 ids a call, and never
--      a hidden trip's web address.
--   4. api.review_booking_reference (service role only) names the booking in the team's reply alert.
--   5. The admin list orders by latest activity.
-- Function bodies replace those of 20261211091334_customer_reviews.sql; grants carry over.

-- private.save_review counts a booking's reviews ever written (deleted ones too) from the audit log.
create index audit_log_review_created_idx on public.audit_log ((new_value ->> 'booking_id'))
  where action = 'review.created';

-- ============================================================================ text rules
-- Contact details a review or reply may not hold (reviews show at once, rule 3): a link (http, www.,
-- or a domain with a common ending, written in lower case or in capitals, so "amazing.Me" after a
-- missing space is not one), an email address, the name of a common email service ("mona at gmail
-- dot com"), or 8 or more digits in a row, Western or Arabic Indic, with spaces, dashes, brackets,
-- and plus signs between digits ignored (not dots or slashes, so dates pass). Invisible format
-- characters (zero width spaces and joiners, the soft hyphen, the byte order mark) are removed
-- first, so they cannot split a number or a domain. A determined writer can still spell a number
-- out: new reviews, edits, and agency replies alert the team (spec 0022 build notes). Character
-- classes are built with chr() so this file holds only ASCII.
create or replace function private.has_contact_details(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with t as (
    select regexp_replace(
      p_text,
      '[' || chr(173) || chr(6158) || chr(8203) || '-' || chr(8207) || chr(8288) || '-' || chr(8292)
        || chr(65279) || ']',
      '',
      'g'
    ) as v,
    '[0-9' || chr(1632) || '-' || chr(1641) || chr(1776) || '-' || chr(1785) || ']' as digit
  )
  select t.v ~* '(https?://|www\.)'
    or t.v ~ '\m[A-Za-z0-9-]+\.(com|net|org|info|biz|io|co|me|eg|app|xyz|site|online|link|ly|tv|us|uk|ru|ae|sa|shop|store|travel|tours|tour|dev|ai|world)\M'
    or t.v ~ '\m[A-Za-z0-9-]+\.(COM|NET|ORG|INFO|BIZ|IO|CO|ME|EG|APP|XYZ|SITE|ONLINE|LINK|LY|TV|US|UK|RU|AE|SA|SHOP|STORE|TRAVEL|TOURS|TOUR|DEV|AI|WORLD)\M'
    or t.v ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
    or t.v ~* '\m(gmail|hotmail|icloud)\M'
    or regexp_replace(t.v, '(' || t.digit || ')[[:space:]()+-]+(?=' || t.digit || ')', '\1', 'g')
      ~ (t.digit || '{8,}')
  from t
$$;

-- ============================================================================ traveller writers
-- The one writer of a review: the booking locked, then the switch, the state, the windows, and the
-- text checked in the same transaction as the write and its audit entry (rule 7). A review from
-- anyone who can open the booking page (owner 2026-12-11) edits the same review; it keeps how it was
-- first written. No text in the audit log.
create or replace function private.save_review(
  p_booking_id uuid,
  p_via text,
  p_author uuid,
  p_rating integer,
  p_comment text
)
returns table (review_id uuid, booking_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_comment text := private.plain_request_text(p_comment);
  v_booking public.bookings;
  v_review public.reviews;
  v_name text;
  v_id uuid;
begin
  if not private.reviews_enabled() then
    raise exception using message = 'reviews_off', detail = 'Reviews are switched off.';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception using message = 'invalid_rating', detail = 'A review has 1 to 5 stars.';
  end if;
  if v_comment is null or char_length(v_comment) not between 10 and 1000
    or private.has_hidden_characters(v_comment) then
    raise exception using message = 'invalid_comment', detail = 'A comment has 10 to 1000 characters of plain text.';
  end if;
  if private.has_contact_details(v_comment) then
    raise exception using message = 'contact_details', detail = 'Links, emails, and phone numbers are left out.';
  end if;

  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status <> 'COMPLETED' then
    raise exception using message = 'booking_not_reviewable', detail = 'Only a completed booking is reviewed.';
  end if;

  select r.* into v_review from public.reviews r where r.booking_id = v_booking.id for update;
  if v_review.id is not null then
    if v_review.status = 'HIDDEN' then
      raise exception using message = 'review_hidden', detail = 'Leal removed this review.';
    end if;
    if v_review.created_at + private.review_edit_window() <= now() then
      raise exception using message = 'review_final', detail = 'A review is final 30 days after it was written.';
    end if;
    update public.reviews r set rating = p_rating, comment = v_comment, edited_at = now()
    where r.id = v_review.id;
    insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
    values (p_author, 'tourist', 'review.edited', 'review', v_review.id::text,
      jsonb_build_object('rating', v_review.rating, 'status', v_review.status),
      jsonb_build_object('rating', p_rating, 'status', v_review.status, 'via', p_via));
    return query select v_review.id, v_booking.id, false;
    return;
  end if;

  if v_booking.departs_at + private.review_write_window() <= now() then
    raise exception using message = 'review_window_closed', detail = 'Reviews are written until 90 days after the trip.';
  end if;
  -- A deleted review can be written again, at most 3 reviews per booking in all: each new review
  -- alerts the team, so a link cannot loop post and delete (security review 2026-12-11). Counted
  -- from the append only audit log (index below), which outlives the deleted rows.
  if (select count(*) from public.audit_log l
      where l.action = 'review.created' and l.new_value ->> 'booking_id' = v_booking.id::text) >= 3 then
    raise exception using message = 'review_limit', detail = 'A booking has at most 3 reviews in all.';
  end if;
  select private.reviewer_name(t.full_name) into v_name
  from public.booking_travelers t where t.booking_id = v_booking.id order by t.position limit 1;

  insert into public.reviews (booking_id, trip_id, agency_id, trip_month, rating, comment, reviewer_name,
    locale, via, author_user_id)
  values (v_booking.id, v_booking.trip_id, v_booking.agency_id,
    date_trunc('month', v_booking.departs_at at time zone 'Africa/Cairo')::date,
    p_rating, v_comment, v_name, v_booking.locale, p_via, case when p_via = 'account' then p_author end)
  returning id into v_id;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_author, 'tourist', 'review.created', 'review', v_id::text, null,
    jsonb_build_object('booking_id', v_booking.id, 'rating', p_rating, 'via', p_via, 'status', 'PUBLISHED'));

  return query select v_id, v_booking.id, true;
end;
$$;

create or replace function private.delete_review(p_booking_id uuid, p_via text, p_author uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.reviews;
  v_reply public.review_replies;
begin
  if not private.reviews_enabled() then
    raise exception using message = 'reviews_off', detail = 'Reviews are switched off.';
  end if;
  perform 1 from public.bookings b where b.id = p_booking_id for update;
  select r.* into v_review from public.reviews r where r.booking_id = p_booking_id for update;
  if v_review.id is null then
    raise exception using message = 'not_found', detail = 'This booking has no review.';
  end if;
  if v_review.status = 'HIDDEN' then
    raise exception using message = 'review_hidden', detail = 'Leal removed this review.';
  end if;
  if v_review.created_at + private.review_edit_window() <= now() then
    raise exception using message = 'review_final', detail = 'A review is final 30 days after it was written.';
  end if;

  -- The agency's reply goes with the review (on delete cascade); it is audited too, hidden or not.
  select p.* into v_reply from public.review_replies p where p.review_id = v_review.id for update;
  delete from public.reviews r where r.id = v_review.id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_author, 'tourist', 'review.deleted', 'review', v_review.id::text,
    jsonb_build_object('booking_id', v_review.booking_id, 'rating', v_review.rating, 'status', v_review.status,
      'via', p_via),
    null);
  if v_reply.review_id is not null then
    insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
    values (p_author, 'tourist', 'review_reply.deleted', 'review_reply', v_reply.review_id::text,
      jsonb_build_object('status', v_reply.status, 'with_review', true), null);
  end if;
end;
$$;

-- ============================================================================ public reads
-- Published reviews only, and nothing while the switch is off. The average has one decimal. Trips
-- as the public sees them (published, agency not disabled); at most 100 ids a call (the pages ask in
-- batches of 100).
create or replace function api.trip_ratings(p_trip_ids uuid[])
returns table (trip_id uuid, average numeric, review_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.trip_id, round(avg(r.rating)::numeric, 1), count(*)::integer
  from public.reviews r
  join public.trips t on t.id = r.trip_id and t.status = 'published'
  join public.agencies a on a.id = t.agency_id and a.disabled_at is null
  where private.reviews_enabled() and cardinality(p_trip_ids) <= 100
    and r.status = 'PUBLISHED' and r.trip_id = any (p_trip_ids)
  group by r.trip_id
$$;

create or replace function api.ratings_of_agencies(p_agency_ids uuid[])
returns table (agency_id uuid, average numeric, review_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.agency_id, round(avg(r.rating)::numeric, 1), count(*)::integer
  from public.reviews r
  join public.agencies a on a.id = r.agency_id and a.disabled_at is null
  where private.reviews_enabled() and cardinality(p_agency_ids) <= 100
    and r.status = 'PUBLISHED' and r.agency_id = any (p_agency_ids)
  group by r.agency_id
$$;

-- The trip page: newest first, with the agency's published reply. Page size 1 to 50. Nothing for a
-- trip the public cannot see.
create or replace function api.trip_reviews(p_trip_id uuid, p_limit integer, p_offset integer)
returns table (
  id uuid,
  rating smallint,
  comment text,
  reviewer_name text,
  trip_month date,
  locale text,
  created_at timestamptz,
  edited_at timestamptz,
  reply_body text,
  reply_created_at timestamptz,
  reply_edited_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, r.reviewer_name, r.trip_month, r.locale, r.created_at, r.edited_at,
    p.body, p.created_at, p.edited_at
  from public.reviews r
  join public.trips t on t.id = r.trip_id and t.status = 'published'
  join public.agencies a on a.id = t.agency_id and a.disabled_at is null
  left join public.review_replies p on p.review_id = r.id and p.status = 'PUBLISHED'
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.trip_id = p_trip_id
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- The agency page: its reviews across its trips, each with the trip and whether it is public now
-- (a hidden trip's title shows without a link, and its web address is never sent). Nothing for a
-- disabled agency.
create or replace function api.reviews_of_agency(p_agency_id uuid, p_limit integer, p_offset integer)
returns table (
  id uuid,
  rating smallint,
  comment text,
  reviewer_name text,
  trip_month date,
  locale text,
  created_at timestamptz,
  edited_at timestamptz,
  reply_body text,
  reply_created_at timestamptz,
  reply_edited_at timestamptz,
  trip_title text,
  trip_title_ar text,
  trip_slug text,
  trip_public boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, r.reviewer_name, r.trip_month, r.locale, r.created_at, r.edited_at,
    p.body, p.created_at, p.edited_at, t.title, t.title_ar,
    case when t.status = 'published' then t.slug end, t.status = 'published'
  from public.reviews r
  join public.agencies a on a.id = r.agency_id and a.disabled_at is null
  join public.trips t on t.id = r.trip_id
  left join public.review_replies p on p.review_id = r.id and p.status = 'PUBLISHED'
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.agency_id = p_agency_id
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 6), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- The team's alert for an agency reply names the review's booking. Service role only: an agency never
-- learns which of its bookings wrote a review.
create function api.review_booking_reference(p_review_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select b.reference from public.reviews r join public.bookings b on b.id = r.booking_id
  where r.id = p_review_id
$$;

-- Every review, hidden ones included, with what only admins see: the booking, how it was written,
-- and why it was hidden. Filters: all, published, hidden, replied; or one booking's review.
create or replace function api.admin_reviews(
  p_filter text default 'all',
  p_booking_id uuid default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  booking_id uuid,
  reference text,
  trip_title text,
  agency_name text,
  rating smallint,
  comment text,
  reviewer_name text,
  trip_month date,
  locale text,
  via text,
  status text,
  hidden_reason text,
  hidden_at timestamptz,
  created_at timestamptz,
  edited_at timestamptz,
  reply_body text,
  reply_status text,
  reply_hidden_reason text,
  reply_created_at timestamptz,
  reply_edited_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select r.id, r.booking_id, b.reference, t.title, a.name, r.rating, r.comment, r.reviewer_name,
    r.trip_month, r.locale, r.via, r.status, r.hidden_reason, r.hidden_at, r.created_at, r.edited_at,
    p.body, p.status, p.hidden_reason, p.created_at, p.edited_at,
    count(*) over ()
  from public.reviews r
  join public.bookings b on b.id = r.booking_id
  join public.trips t on t.id = r.trip_id
  join public.agencies a on a.id = r.agency_id
  left join public.review_replies p on p.review_id = r.id
  where (p_booking_id is null or r.booking_id = p_booking_id)
    and case coalesce(p_filter, 'all')
      when 'published' then r.status = 'PUBLISHED'
      when 'hidden' then r.status = 'HIDDEN'
      when 'replied' then p.review_id is not null
      else true
    end
  -- Latest activity first: a new review, an edit, or the agency's reply or its edit brings it back up.
  order by greatest(r.created_at, r.edited_at, p.created_at, p.edited_at) desc, r.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke all on function api.review_booking_reference(uuid) from public, anon, authenticated, service_role;
grant execute on function api.review_booking_reference(uuid) to service_role;
