-- Spec 0018 (position 15), AC-10: optional Arabic text for the Arabic pages (owner, 2026-12-06,
-- partly overriding Q20 "content is English only"). Trips gain an Arabic title, summary, and
-- description; destinations gain an Arabic name. Each is null or non blank, within the same limits as
-- its English field. Additive and backward compatible: existing rows get nulls and the live code
-- never reads these columns, so this migration may go to the cloud before the code that uses them.
--
-- Writers: admins only, through the existing policies (`trips_update_admin`,
-- `destinations_update_admin`) and guards (`guard_trips`, `guard_destinations`), which already
-- refuse every other caller. `authenticated` holds table level grants on both tables, so it needs
-- no new grant. Readers: `anon` gets exactly the four new columns (column grants, as the English
-- fields). No contact rule: trip and destination text is written by admins, like the English fields.

alter table public.trips
  add column title_ar text
    constraint trips_title_ar_length check (btrim(title_ar) <> '' and char_length(title_ar) <= 120),
  add column summary_ar text
    constraint trips_summary_ar_length check (btrim(summary_ar) <> '' and char_length(summary_ar) <= 160),
  add column description_ar text
    constraint trips_description_ar_length check (btrim(description_ar) <> '' and char_length(description_ar) <= 5000);

comment on column public.trips.title_ar is
  'Optional Arabic title for /ar pages (spec 0018); the English title is the fallback.';
comment on column public.trips.summary_ar is
  'Optional Arabic summary for /ar pages and their meta description (spec 0018).';
comment on column public.trips.description_ar is
  'Optional Arabic description for /ar trip pages (spec 0018).';

alter table public.destinations
  add column name_ar text
    constraint destinations_name_ar_length check (btrim(name_ar) <> '' and char_length(name_ar) <= 80);

create unique index destinations_name_ar_key on public.destinations (name_ar);

comment on column public.destinations.name_ar is
  'Optional Arabic name for /ar pages (spec 0018); unique when set; the English name is the fallback.';

grant select (title_ar, summary_ar, description_ar) on public.trips to anon;
grant select (name_ar) on public.destinations to anon;

-- Rule 7 by choice, as for the English fields: the Arabic title joins trip.updated (summaries and
-- descriptions stay unaudited, like their English fields), and an Arabic name change is a
-- destination.renamed entry (`audit_row_change` names a change of `name` or `name_ar` a rename).
drop trigger trips_audit on public.trips;
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured,title_ar'
  );

drop trigger destinations_audit on public.destinations;
create trigger destinations_audit
  after insert or update or delete on public.destinations
  for each row execute function private.audit_row_change('destination', 'name,slug,image_path,name_ar');
