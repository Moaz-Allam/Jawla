-- Spec 0022 (owner 2026-12-11): customer reviews of trips and agencies.
--   1. The switch: `site_settings.reviews_enabled`, off until the owner turns it on after the G3 wipe
--      (today's bookings are test bookings). While off, nothing is written, read, or emailed.
--   2. `public.reviews`: one per COMPLETED booking, 1 to 5 stars and a comment of 10 to 1000
--      characters of plain text without links, emails, or phone numbers, written until 90 days after
--      departure, editable and deletable for 30 days, published at once, hidden and restored by
--      admins. The name is the lead traveller's first name and last initial, kept on the review.
--   3. `public.review_replies`: one agency reply per review, from the review's agency.
--   4. `public.review_requests`: which bookings got their one "How was your trip?" email, sent by
--      `/api/cron/review-requests` (pg_cron hourly at minute 40, URL derived from `reconcile_url`).
-- No table grants: reads and writes go through `api` functions only. Traveller writers are service
-- role only (the server checked the link or checkout cookie first, or the account writer checks the
-- user's proved email again, as for cancellation requests), so every review passes the server action
-- that alerts the team. Every write is audited in the same transaction, never with the text (rule 7).
-- Rule 9 (owner 2026-12-11): the link, the checkout cookie, and the account may also write, edit, or
-- delete the one review of a completed booking.

-- ============================================================================ the switch
alter table public.site_settings add column reviews_enabled boolean not null default false;

grant select (reviews_enabled) on public.site_settings to anon, authenticated;
-- RLS (`site_settings_update_admin`) and the guard keep this to admins.
grant update (reviews_enabled) on public.site_settings to authenticated;

drop trigger site_settings_audit on public.site_settings;
create trigger site_settings_audit
  after update on public.site_settings
  for each row execute function private.audit_row_change('site_settings', 'hero_image_path,reviews_enabled');

create function private.reviews_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.reviews_enabled from public.site_settings s where s.id), false)
$$;

-- The windows (spec 0022): write until 90 days after departure; edit or delete for 30 days.
create function private.review_write_window()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '90 days' $$;

create function private.review_edit_window()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 days' $$;

-- ============================================================================ text rules
-- Contact details a review or reply may not hold (reviews show at once, rule 3): a link (http, www.,
-- or a domain with a common ending), an email address, or 8 or more digits in a row, Western or
-- Arabic Indic, with spaces, dots, dashes, slashes, and brackets between digits ignored. The digit
-- classes are built with chr() so this file holds only ASCII.
create function private.has_contact_details(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_text ~* '(https?://|www\.)'
    or p_text ~* '\m[a-z0-9-]+\.(com|net|org|info|biz|io|co|me|eg|app|xyz|site|online|link|ly|tv|us|uk|ru|ae|sa|shop|store)\M'
    or p_text ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
    or regexp_replace(
      p_text,
      '([0-9' || chr(1632) || '-' || chr(1641) || chr(1776) || '-' || chr(1785) || '])[[:space:].()/+-]+(?=[0-9' || chr(1632) || '-' || chr(1641) || chr(1776) || '-' || chr(1785) || '])',
      '\1',
      'g'
    ) ~ ('[0-9' || chr(1632) || '-' || chr(1641) || chr(1776) || '-' || chr(1785) || ']{8,}')
$$;

-- "Mona Adel Hassan" -> "Mona H."; one word stays as it is.
create function private.reviewer_name(p_full_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when w is null then null
    when array_length(w, 1) = 1 then w[1]
    else w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.'
  end
  from (select regexp_split_to_array(nullif(btrim(p_full_name), ''), '[[:space:]]+') as w) x
$$;

-- ============================================================================ tables
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete restrict,
  agency_id uuid not null references public.agencies (id) on delete restrict,
  -- The first day of the departure month in Egypt time ("Travelled March 2027").
  trip_month date not null constraint reviews_trip_month_first check (extract(day from trip_month) = 1),
  rating smallint not null constraint reviews_rating_range check (rating between 1 and 5),
  comment text not null constraint reviews_comment_format check (
    char_length(comment) between 10 and 1000 and comment = btrim(comment, E' \n')
    and not private.has_hidden_characters(comment) and not private.has_contact_details(comment)
  ),
  reviewer_name text constraint reviews_reviewer_name_length check (char_length(reviewer_name) between 1 and 120),
  locale text not null constraint reviews_locale check (locale in ('en', 'ar')),
  via text not null constraint reviews_via check (via in ('link', 'browser', 'account')),
  author_user_id uuid references auth.users (id) on delete set null,
  status text not null default 'PUBLISHED' constraint reviews_status check (status in ('PUBLISHED', 'HIDDEN')),
  hidden_reason text constraint reviews_hidden_reason_format check (
    char_length(hidden_reason) between 1 and 300 and hidden_reason = btrim(hidden_reason)
    and not private.has_hidden_characters(hidden_reason)
  ),
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint reviews_hidden_fields check ((status = 'HIDDEN') = (hidden_at is not null and hidden_reason is not null)),
  constraint reviews_account_author check (via = 'account' or author_user_id is null)
);

comment on table public.reviews is
  'A traveller''s review of a completed booking (spec 0022). Public while PUBLISHED and the reviews switch is on. Read and written only through the api review functions.';

create index reviews_trip_idx on public.reviews (trip_id, created_at desc) where status = 'PUBLISHED';
create index reviews_agency_idx on public.reviews (agency_id, created_at desc) where status = 'PUBLISHED';
create index reviews_created_idx on public.reviews (created_at desc);

create table public.review_replies (
  review_id uuid primary key references public.reviews (id) on delete cascade,
  agency_id uuid not null references public.agencies (id) on delete restrict,
  body text not null constraint review_replies_body_format check (
    char_length(body) between 1 and 1000 and body = btrim(body, E' \n')
    and not private.has_hidden_characters(body) and not private.has_contact_details(body)
  ),
  author_user_id uuid references auth.users (id) on delete set null,
  status text not null default 'PUBLISHED' constraint review_replies_status check (status in ('PUBLISHED', 'HIDDEN')),
  hidden_reason text constraint review_replies_hidden_reason_format check (
    char_length(hidden_reason) between 1 and 300 and hidden_reason = btrim(hidden_reason)
    and not private.has_hidden_characters(hidden_reason)
  ),
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint review_replies_hidden_fields check ((status = 'HIDDEN') = (hidden_at is not null and hidden_reason is not null))
);

comment on table public.review_replies is
  'The agency''s one public reply to a review (spec 0022). Read and written only through the api review functions.';

create table public.review_requests (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  sent_at timestamptz not null default now()
);

comment on table public.review_requests is
  'Bookings whose one "How was your trip?" email went out (spec 0022). Written only by api.mark_review_request_sent().';

alter table public.reviews enable row level security;
alter table public.review_replies enable row level security;
alter table public.review_requests enable row level security;
revoke all on public.reviews, public.review_replies, public.review_requests from anon, authenticated, service_role;

-- ============================================================================ traveller writers
-- The one writer of a review: the booking locked, then the switch, the state, the windows, and the
-- text checked in the same transaction as the write and its audit entry (rule 7). A review from
-- anyone who can open the booking page (owner 2026-12-11) edits the same review; it keeps how it was
-- first written. No text in the audit log.
create function private.save_review(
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
      jsonb_build_object('rating', v_review.rating),
      jsonb_build_object('rating', p_rating, 'via', p_via));
    return query select v_review.id, v_booking.id, false;
    return;
  end if;

  if v_booking.departs_at + private.review_write_window() <= now() then
    raise exception using message = 'review_window_closed', detail = 'Reviews are written until 90 days after the trip.';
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

create function private.delete_review(p_booking_id uuid, p_via text, p_author uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.reviews;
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

  delete from public.reviews r where r.id = v_review.id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_author, 'tourist', 'review.deleted', 'review', v_review.id::text,
    jsonb_build_object('booking_id', v_review.booking_id, 'rating', v_review.rating, 'status', v_review.status,
      'via', p_via),
    null);
end;
$$;

-- The account path: the same test as My bookings, again in Postgres for that user (the booking's
-- lead email is their proved email). Anything else reads as no such booking.
create function private.review_booking_of_account(p_user_id uuid, p_reference text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := private.tourist_email_of(p_user_id);
  v_booking_id uuid;
begin
  if p_user_id is null or v_email is null then
    raise exception using message = 'not_allowed', detail = 'Only a signed in tourist reviews from their account.';
  end if;
  select b.id into v_booking_id from public.bookings b
  where b.reference = p_reference
    and b.lead_email = v_email
    and b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED');
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  return v_booking_id;
end;
$$;

-- The email link (`link`: anyone it was forwarded to) or the checkout cookie of the browser that
-- booked (`browser`). The server proved the token (and counted a failed one) first.
create function api.save_review_by_token(p_booking_id uuid, p_via text, p_rating integer, p_comment text)
returns table (review_id uuid, booking_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_via is null or p_via not in ('link', 'browser') then
    raise exception using message = 'invalid_via', detail = 'The email link or the booking browser.';
  end if;
  return query select * from private.save_review(p_booking_id, p_via, null, p_rating, p_comment);
end;
$$;

create function api.save_review_by_account(p_user_id uuid, p_reference text, p_rating integer, p_comment text)
returns table (review_id uuid, booking_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query select * from private.save_review(
    private.review_booking_of_account(p_user_id, p_reference), 'account', p_user_id, p_rating, p_comment);
end;
$$;

create function api.delete_review_by_token(p_booking_id uuid, p_via text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_via is null or p_via not in ('link', 'browser') then
    raise exception using message = 'invalid_via', detail = 'The email link or the booking browser.';
  end if;
  perform private.delete_review(p_booking_id, p_via, null);
end;
$$;

create function api.delete_review_by_account(p_user_id uuid, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.delete_review(private.review_booking_of_account(p_user_id, p_reference), 'account', p_user_id);
end;
$$;

-- ============================================================================ traveller reads
-- The booking page (the server opened it first): the review as the traveller sees it, and what they
-- may do now. Always one row.
create function api.review_for_booking(p_booking_id uuid)
returns table (
  review_id uuid,
  rating smallint,
  comment text,
  reviewer_name text,
  status text,
  hidden_reason text,
  created_at timestamptz,
  edited_at timestamptz,
  can_write boolean,
  can_edit boolean,
  writable_until timestamptz,
  editable_until timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, r.reviewer_name, r.status, r.hidden_reason, r.created_at, r.edited_at,
    coalesce(private.reviews_enabled() and r.id is null and b.status = 'COMPLETED'
      and b.departs_at + private.review_write_window() > now(), false),
    coalesce(private.reviews_enabled() and r.status = 'PUBLISHED'
      and r.created_at + private.review_edit_window() > now(), false),
    b.departs_at + private.review_write_window(),
    r.created_at + private.review_edit_window()
  from public.bookings b
  left join public.reviews r on r.booking_id = b.id
  where b.id = p_booking_id
$$;

-- My bookings: the signed in tourist's completed bookings still waiting for a review.
create function api.my_reviewable_bookings()
returns table (reference text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.reference
  from public.bookings b
  where private.reviews_enabled()
    and b.lead_email = (select private.tourist_email())
    and b.status = 'COMPLETED'
    and b.departs_at + private.review_write_window() > now()
    and not exists (select 1 from public.reviews r where r.booking_id = b.id)
  order by b.departs_at desc
$$;

-- ============================================================================ public reads
-- Published reviews only, and nothing while the switch is off. The average has one decimal.
create function api.trip_ratings(p_trip_ids uuid[])
returns table (trip_id uuid, average numeric, review_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.trip_id, round(avg(r.rating)::numeric, 1), count(*)::integer
  from public.reviews r
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.trip_id = any (p_trip_ids)
  group by r.trip_id
$$;

create function api.ratings_of_agencies(p_agency_ids uuid[])
returns table (agency_id uuid, average numeric, review_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.agency_id, round(avg(r.rating)::numeric, 1), count(*)::integer
  from public.reviews r
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.agency_id = any (p_agency_ids)
  group by r.agency_id
$$;

-- The trip page: newest first, with the agency's published reply. Page size 1 to 50.
create function api.trip_reviews(p_trip_id uuid, p_limit integer, p_offset integer)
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
  left join public.review_replies p on p.review_id = r.id and p.status = 'PUBLISHED'
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.trip_id = p_trip_id
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- The agency page: its reviews across its trips, each with the trip and whether it is public now
-- (a hidden trip's title shows without a link). Nothing for a disabled agency.
create function api.reviews_of_agency(p_agency_id uuid, p_limit integer, p_offset integer)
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
    p.body, p.created_at, p.edited_at, t.title, t.title_ar, t.slug, t.status = 'published'
  from public.reviews r
  join public.agencies a on a.id = r.agency_id and a.disabled_at is null
  join public.trips t on t.id = r.trip_id
  left join public.review_replies p on p.review_id = r.id and p.status = 'PUBLISHED'
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.agency_id = p_agency_id
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 6), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ============================================================================ agency replies
-- The caller's agency (empty for an admin, a temporary password, a disabled agency or user).
create function private.my_reply_agency()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
begin
  if v_agency is null then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only an agency login replies.';
  end if;
  return v_agency;
end;
$$;

create function api.save_review_reply(p_review_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_reply_agency();
  v_body text := private.plain_request_text(p_body);
  v_review public.reviews;
  v_reply public.review_replies;
begin
  if not private.reviews_enabled() then
    raise exception using message = 'reviews_off', detail = 'Reviews are switched off.';
  end if;
  select r.* into v_review from public.reviews r where r.id = p_review_id and r.agency_id = v_agency for update;
  if v_review.id is null then
    raise exception using message = 'not_found', detail = 'No such review.';
  end if;
  if v_review.status <> 'PUBLISHED' then
    raise exception using message = 'review_hidden', detail = 'Leal removed this review.';
  end if;
  if v_body is null or char_length(v_body) not between 1 and 1000 or private.has_hidden_characters(v_body) then
    raise exception using message = 'invalid_reply', detail = 'A reply has 1 to 1000 characters of plain text.';
  end if;
  if private.has_contact_details(v_body) then
    raise exception using message = 'contact_details', detail = 'Links, emails, and phone numbers are left out.';
  end if;

  select p.* into v_reply from public.review_replies p where p.review_id = v_review.id for update;
  if v_reply.review_id is not null and v_reply.status = 'HIDDEN' then
    raise exception using message = 'reply_hidden', detail = 'Leal removed this reply.';
  end if;

  if v_reply.review_id is null then
    insert into public.review_replies (review_id, agency_id, body, author_user_id)
    values (v_review.id, v_agency, v_body, auth.uid());
  else
    update public.review_replies p set body = v_body, author_user_id = auth.uid(), edited_at = now()
    where p.review_id = v_review.id;
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'agency', 'review_reply.saved', 'review_reply', v_review.id::text,
    case when v_reply.review_id is not null then jsonb_build_object('status', v_reply.status) end,
    jsonb_build_object('status', 'PUBLISHED', 'edited', v_reply.review_id is not null));
end;
$$;

create function api.delete_review_reply(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_reply_agency();
  v_reply public.review_replies;
begin
  if not private.reviews_enabled() then
    raise exception using message = 'reviews_off', detail = 'Reviews are switched off.';
  end if;
  select p.* into v_reply from public.review_replies p
  where p.review_id = p_review_id and p.agency_id = v_agency for update;
  if v_reply.review_id is null then
    raise exception using message = 'not_found', detail = 'No such reply.';
  end if;
  if v_reply.status = 'HIDDEN' then
    raise exception using message = 'reply_hidden', detail = 'Leal removed this reply.';
  end if;
  delete from public.review_replies p where p.review_id = v_reply.review_id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'agency', 'review_reply.deleted', 'review_reply', v_reply.review_id::text,
    jsonb_build_object('status', v_reply.status), null);
end;
$$;

-- The portal: the agency's published reviews, newest first (or only those without a reply), with its
-- reply and whether Leal hid it. The same public fields as everyone sees (rule 3).
create function api.my_agency_reviews(
  p_unreplied boolean default false,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  rating smallint,
  comment text,
  reviewer_name text,
  trip_month date,
  locale text,
  created_at timestamptz,
  edited_at timestamptz,
  trip_title text,
  trip_title_ar text,
  reply_body text,
  reply_status text,
  reply_hidden_reason text,
  reply_created_at timestamptz,
  reply_edited_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, r.reviewer_name, r.trip_month, r.locale, r.created_at, r.edited_at,
    t.title, t.title_ar, p.body, p.status, p.hidden_reason, p.created_at, p.edited_at,
    count(*) over ()
  from public.reviews r
  join public.trips t on t.id = r.trip_id
  left join public.review_replies p on p.review_id = r.id
  where private.reviews_enabled()
    and r.agency_id = (select private.my_agency_id())
    and r.status = 'PUBLISHED'
    and (not coalesce(p_unreplied, false) or p.review_id is null)
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

create function api.my_agency_unreplied_review_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.reviews r
  where private.reviews_enabled()
    and r.agency_id = (select private.my_agency_id())
    and r.status = 'PUBLISHED'
    and not exists (select 1 from public.review_replies p where p.review_id = r.id)
$$;

-- ============================================================================ admins
create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins moderate reviews.';
  end if;
end;
$$;

-- Every review, hidden ones included, with what only admins see: the booking, how it was written,
-- and why it was hidden. Filters: all, published, hidden, replied; or one booking's review.
create function api.admin_reviews(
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
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function private.admin_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := private.plain_request_text(p_reason);
begin
  if v_reason is null or char_length(v_reason) not between 1 and 300 or private.has_hidden_characters(v_reason) then
    raise exception using message = 'invalid_reason', detail = 'A reason has 1 to 300 characters of plain text.';
  end if;
  return v_reason;
end;
$$;

create function api.admin_hide_review(p_review_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_review public.reviews;
begin
  perform private.require_admin();
  v_reason := private.admin_reason(p_reason);
  select r.* into v_review from public.reviews r where r.id = p_review_id for update;
  if v_review.id is null then
    raise exception using message = 'not_found', detail = 'No such review.';
  end if;
  if v_review.status <> 'PUBLISHED' then
    raise exception using message = 'invalid_state', detail = 'The review is already hidden.';
  end if;
  update public.reviews r
  set status = 'HIDDEN', hidden_reason = v_reason, hidden_at = now(), hidden_by = auth.uid()
  where r.id = v_review.id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'admin', 'review.hidden', 'review', v_review.id::text,
    jsonb_build_object('status', 'PUBLISHED'),
    jsonb_build_object('status', 'HIDDEN', 'reason', v_reason));
end;
$$;

create function api.admin_restore_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.reviews;
begin
  perform private.require_admin();
  select r.* into v_review from public.reviews r where r.id = p_review_id for update;
  if v_review.id is null then
    raise exception using message = 'not_found', detail = 'No such review.';
  end if;
  if v_review.status <> 'HIDDEN' then
    raise exception using message = 'invalid_state', detail = 'The review is not hidden.';
  end if;
  update public.reviews r
  set status = 'PUBLISHED', hidden_reason = null, hidden_at = null, hidden_by = null
  where r.id = v_review.id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'admin', 'review.restored', 'review', v_review.id::text,
    jsonb_build_object('status', 'HIDDEN', 'reason', v_review.hidden_reason),
    jsonb_build_object('status', 'PUBLISHED'));
end;
$$;

create function api.admin_hide_review_reply(p_review_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_reply public.review_replies;
begin
  perform private.require_admin();
  v_reason := private.admin_reason(p_reason);
  select p.* into v_reply from public.review_replies p where p.review_id = p_review_id for update;
  if v_reply.review_id is null then
    raise exception using message = 'not_found', detail = 'No such reply.';
  end if;
  if v_reply.status <> 'PUBLISHED' then
    raise exception using message = 'invalid_state', detail = 'The reply is already hidden.';
  end if;
  update public.review_replies p
  set status = 'HIDDEN', hidden_reason = v_reason, hidden_at = now(), hidden_by = auth.uid()
  where p.review_id = v_reply.review_id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'admin', 'review_reply.hidden', 'review_reply', v_reply.review_id::text,
    jsonb_build_object('status', 'PUBLISHED'),
    jsonb_build_object('status', 'HIDDEN', 'reason', v_reason));
end;
$$;

create function api.admin_restore_review_reply(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reply public.review_replies;
begin
  perform private.require_admin();
  select p.* into v_reply from public.review_replies p where p.review_id = p_review_id for update;
  if v_reply.review_id is null then
    raise exception using message = 'not_found', detail = 'No such reply.';
  end if;
  if v_reply.status <> 'HIDDEN' then
    raise exception using message = 'invalid_state', detail = 'The reply is not hidden.';
  end if;
  update public.review_replies p
  set status = 'PUBLISHED', hidden_reason = null, hidden_at = null, hidden_by = null
  where p.review_id = v_reply.review_id;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'admin', 'review_reply.restored', 'review_reply', v_reply.review_id::text,
    jsonb_build_object('status', 'HIDDEN', 'reason', v_reply.hidden_reason),
    jsonb_build_object('status', 'PUBLISHED'));
end;
$$;

-- ============================================================================ review requests
-- Completed bookings within the window, with an email, no review, and no request yet, oldest trip
-- first. Page size 1 to 100. Nothing while the switch is off.
create function api.due_review_requests(p_limit integer)
returns table (
  booking_id uuid,
  reference text,
  locale text,
  lead_email text,
  token_version smallint,
  trip_title text,
  trip_title_ar text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.reference, b.locale, b.lead_email, b.token_version, t.title, t.title_ar
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  where private.reviews_enabled()
    and b.status = 'COMPLETED'
    and b.lead_email is not null
    and b.details_erased_at is null
    and b.departs_at + private.review_write_window() > now()
    and not exists (select 1 from public.reviews r where r.booking_id = b.id)
    and not exists (select 1 from public.review_requests q where q.booking_id = b.id)
  order by b.departs_at, b.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
$$;

create function api.mark_review_request_sent(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.review_requests (booking_id) values (p_booking_id) on conflict do nothing;
  return found;
end;
$$;

-- Hourly at minute 40: posts `/api/cron/review-requests` with the payment recheck's bearer. The URL
-- is `reconcile_url` with its path swapped, so no new Vault secret (cloud only; quiet locally).
create function private.review_requests_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.reviews_enabled() then
    return null;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'reconcile_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://[^/]+/api/cron/reconcile-payments$' then
    return null;
  end if;
  return net.http_post(
    url := regexp_replace(v_url, '/api/cron/reconcile-payments$', '/api/cron/review-requests'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;

-- ============================================================================ function privileges
revoke all on function
  private.reviews_enabled(),
  private.review_write_window(),
  private.review_edit_window(),
  private.has_contact_details(text),
  private.reviewer_name(text),
  private.save_review(uuid, text, uuid, integer, text),
  private.delete_review(uuid, text, uuid),
  private.review_booking_of_account(uuid, text),
  private.my_reply_agency(),
  private.require_admin(),
  private.admin_reason(text),
  private.review_requests_tick(),
  api.save_review_by_token(uuid, text, integer, text),
  api.save_review_by_account(uuid, text, integer, text),
  api.delete_review_by_token(uuid, text),
  api.delete_review_by_account(uuid, text),
  api.review_for_booking(uuid),
  api.my_reviewable_bookings(),
  api.trip_ratings(uuid[]),
  api.ratings_of_agencies(uuid[]),
  api.trip_reviews(uuid, integer, integer),
  api.reviews_of_agency(uuid, integer, integer),
  api.save_review_reply(uuid, text),
  api.delete_review_reply(uuid),
  api.my_agency_reviews(boolean, integer, integer),
  api.my_agency_unreplied_review_count(),
  api.admin_reviews(text, uuid, integer, integer),
  api.admin_hide_review(uuid, text),
  api.admin_restore_review(uuid),
  api.admin_hide_review_reply(uuid, text),
  api.admin_restore_review_reply(uuid),
  api.due_review_requests(integer),
  api.mark_review_request_sent(uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  api.save_review_by_token(uuid, text, integer, text),
  api.save_review_by_account(uuid, text, integer, text),
  api.delete_review_by_token(uuid, text),
  api.delete_review_by_account(uuid, text),
  api.review_for_booking(uuid),
  api.due_review_requests(integer),
  api.mark_review_request_sent(uuid)
  to service_role;

grant execute on function
  api.trip_ratings(uuid[]),
  api.ratings_of_agencies(uuid[]),
  api.trip_reviews(uuid, integer, integer),
  api.reviews_of_agency(uuid, integer, integer)
  to anon, authenticated, service_role;

grant execute on function
  api.my_reviewable_bookings(),
  api.save_review_reply(uuid, text),
  api.delete_review_reply(uuid),
  api.my_agency_reviews(boolean, integer, integer),
  api.my_agency_unreplied_review_count(),
  api.admin_reviews(text, uuid, integer, integer),
  api.admin_hide_review(uuid, text),
  api.admin_restore_review(uuid),
  api.admin_hide_review_reply(uuid, text),
  api.admin_restore_review_reply(uuid)
  to authenticated;

-- ============================================================================ schedule
select cron.schedule('send-review-requests', '40 * * * *', 'select private.review_requests_tick()');
