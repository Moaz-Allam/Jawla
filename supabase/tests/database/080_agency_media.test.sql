-- Spec 0006 slice 08a, AC-7, AC-8, AC-9, AC-10 (database half), rules 3, 7, and 11: who can read and
-- write agency media, the media guard (files, paths, limits, fixed columns), its audit entries, and
-- the contact text rule on agency About, title, and photo captions. Column and table privileges are
-- asserted directly, so a later grant that widens anon's access fails here.
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000080a1', 'admin.media@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000080b1', 'agency.media@test.local', 'authenticated', 'authenticated');

-- 801 and 802 active, 803 disabled.
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000801', 'media-agency-one', 'Media Agency One'),
  ('a0000000-0000-4000-8000-000000000802', 'media-agency-two', 'Media Agency Two'),
  ('a0000000-0000-4000-8000-000000000803', 'media-agency-off', 'Media Agency Off');
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000803';

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000080a1', 'admin', null, 'admin.media@test.local', 'Admin Media', false),
  ('00000000-0000-4000-8000-0000000080b1', 'agency', 'a0000000-0000-4000-8000-000000000801', 'agency.media@test.local', 'Agency Media', false);

-- Files "uploaded" to the bucket (the Storage API writes these rows).
-- Agency 801: photos 1 to 26 (size 1000 + n), wrong files, seven videos (b4 without a poster
-- file), a file with a logo name, and a logo.
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')),
    format('{"mimetype": "image/jpeg", "size": %s}', 1000 + n)::jsonb
  from generate_series(1, 26) n
) as f(bucket_id, name, metadata);
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000f1.jpg', '{"mimetype": "image/png", "size": 2000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000f2.jpg', '{"mimetype": "image/jpeg", "size": 6000000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b4.mp4', '{"mimetype": "video/mp4", "size": 900000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000801/logo-e0000000-0000-4000-8000-0000000000c1.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000801/logo-e0000000-0000-4000-8000-000000000001.png', '{"mimetype": "image/png", "size": 50000}')
) as f(bucket_id, name, metadata);
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b%s%s', n, suffix),
    format('{"mimetype": "%s", "size": %s}', mime, size)::jsonb
  from (values (1), (2), (3), (5), (6), (7)) as s(n),
    (values ('.mp4', 'video/mp4', 900000), ('-poster.jpg', 'image/jpeg', 900)) as v(suffix, mime, size)
) as f(bucket_id, name, metadata);
-- One photo each for agencies 802 and 803.
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'agencies/a0000000-0000-4000-8000-000000000802/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000803/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);

-- ---------------------------------------------------------------- privileges (AC-10)
select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'agency_media'
      and has_column_privilege('anon', 'public.agency_media', c.column_name, 'SELECT')
    order by 1
  ),
  array['agency_id', 'byte_size', 'caption', 'created_at', 'height', 'id', 'kind', 'position',
        'poster_path', 'storage_path', 'width'],
  'anon can read exactly the public media columns: never created_by'
);
select is_empty(
  $$ select p from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('anon', 'public.agency_media', p)
        or (p in ('INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('anon', 'public.agency_media', p)) $$,
  'anon holds no write, truncate, or other rights on agency media'
);
select is_empty(
  $$ select r, p from unnest(array['authenticated', 'service_role']) r,
       unnest(array['TRUNCATE', 'TRIGGER', 'REFERENCES']) p
     where has_table_privilege(r, 'public.agency_media', p) $$,
  'signed in users and the secret key cannot truncate agency media'
);
select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'agency_media'
      and has_column_privilege('authenticated', 'public.agency_media', c.column_name, 'UPDATE')
    order by 1
  ),
  array['caption', 'position'],
  'after upload only a media row''s position and caption can be updated'
);
select is_empty(
  $$ select p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
     where has_table_privilege('service_role', 'public.agency_media', p) $$,
  'the secret key holds no right on agency media (no slice earned one)'
);

-- The database copy of the contact rule agrees with the TypeScript one: the same examples as
-- src/lib/agencies/agencies.test.ts ("contact details in public agency text"). Keep both in step.
select is_empty(
  $$ select label from (values
       ('an email address', 'Write to bookings@agency-one.test any time.', true),
       ('a scheme', 'See https://agency.test/trips', true),
       ('www', 'Find us at www.agency-one.test', true),
       ('a bare .com name', 'Book on agency-one.com today.', true),
       ('an Egyptian suffix', 'nile-tours.eg', true),
       ('a social page', 'facebook.com/nile.tours', true),
       ('a phone with spaces', 'Call +20 100 123 4567.', true),
       ('a phone with brackets and dashes', 'Office: (010) 0123-4567', true),
       ('a phone with dots', '0100.123.4567', true),
       ('nine digits in a row', 'Permit 123456789', true),
       ('Arabic digits', 'اتصل ٠١٠٠١٢٣٤٥٦٧', true),
       ('zero width spaces in a phone', U&'Call 0100\200B123\200B4567', true),
       ('a word joiner in a web address', U&'niletours\2060.com', true),
       ('a soft hyphen in a web address', U&'nile\00ADtours.com', true),
       ('a bidi override', U&'\202Emoc.sruotelin\202C', true),
       ('a phone with slashes', '0100/123/4567', true),
       ('a phone with underscores', '0100_123_4567', true),
       ('a phone with en dashes', U&'0100\2013123\20134567', true),
       ('a phone with spaced slashes', '0100 / 123 / 4567', true),
       ('fullwidth digits', U&'\FF10\FF11\FF10\FF10\FF11\FF12\FF13\FF14\FF15\FF16\FF17', true),
       ('a fullwidth dot', U&'niletours\FF0Ecom', true),
       ('a link page', 'linktr.ee/niletours', true),
       ('a social handle', 'Instagram @niletours', true),
       ('a spelled out address', 'bookings [at] niletours [dot] com', true),
       ('a phone split by long space runs', 'Call 0100     123     4567', true),
       ('a phone split by tabs', E'0100\t\t\t\t123\t\t\t\t4567', true),
       ('a phone split by spaced dashes', '0100 - - - 123 - - - 4567', true),
       ('keycap digits', U&'0\FE0F\20E31\FE0F\20E30\FE0F\20E30\FE0F\20E31\FE0F\20E32\FE0F\20E33\FE0F\20E34\FE0F\20E35\FE0F\20E36\FE0F\20E37\FE0F\20E3', true),
       ('variation selectors in a phone', U&'0100\FE0F123\FE0F4567', true),
       ('a direction mark beside the dot', U&'\200Fcom\200F.\200Fniletours', true),
       ('a bracketed dot', 'niletours[.]com', true),
       ('dot com spelled out', 'bookings at niletours dot com', true),
       ('a space before the dot', 'niletours .com', true),
       ('a handle after a colon', 'IG:@niletours', true),
       ('an ideographic full stop', U&'niletours\3002com', true),
       ('a phone with tatweel', '٠١٠٠ـ١٢٣ـ٤٥٦٧', true),
       ('ordinary text with numbers', 'Since 1998: 25 guides, 3 boats, and reef permit 12345678.', false),
       ('years separated by commas', 'Founded 1998, renewed 2005, 2010, and 2015.', false),
       ('prices', 'From 1,500 EGP per person, 2,000 EGP on weekends.', false),
       ('an abbreviation', 'Gear included, e.g. fins and masks.', false),
       ('a missing space before a travel word', 'Two boats.Tours leave at 8.', false),
       ('a company suffix', 'Nile Tours Co. runs desert trips.', false),
       ('an at sign alone', 'Meet us @ the marina', false),
       ('a list of times', 'Departures at 08:00, 09:30, 11:00, and 14:00.', false),
       ('a list of numbers', 'Boats leave at 8, 9, 10, 11, and 12.', false),
       ('Arabic wrapped in an embedding', U&'\202Bرحلات دهب\202C', false),
       ('Arabic in an isolate', U&'Trips in \2068دهب\2069 and Siwa', false),
       ('Arabic with harakat', 'رحلاتٌ إلى دَهَب', false),
       ('a sentence ending before a suffix word', 'We visit Siwa. Info is at the desk.', false),
       ('Arabic text with direction marks', U&'رحلات \200Fدهب \200Eand Siwa', false),
       ('nothing', '', false),
       ('no value', null, false)
     ) as v(label, value, expected)
     where private.contact_in_text(value) is distinct from expected $$,
  'private.contact_in_text agrees with every TypeScript example'
);

-- ---------------------------------------------------------------- admin session
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000080a1', '00000000-0000-4000-8000-0000000080a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000080a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000080a1"}', true);
set local role authenticated;

-- files and paths (AC-8)
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000099.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a media row needs its file in the bucket'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000f1.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a photo file must be JPEG'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000f2.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a photo file is at most 5 MB'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000802/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  '23514', null, 'a media row points only into its own agency''s folder'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/logo-e0000000-0000-4000-8000-0000000000c1.jpg', 512, 512) $$,
  '23514', null, 'a media row never takes a logo file name'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'video', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b4.mp4',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b4-poster.jpg', 1280, 720) $$,
  'P0001', 'upload_missing', 'a video needs its poster in the bucket'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'video', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b1.mp4', 1280, 720) $$,
  '23514', null, 'a video row needs a poster path'
);
select lives_ok(
  $$ insert into public.agency_media (id, agency_id, kind, storage_path, poster_path, width, height, position, byte_size)
     values ('d0000000-0000-4000-8000-000000000801', 'a0000000-0000-4000-8000-000000000801', 'video',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b1.mp4',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720, 7, 1) $$,
  'admin adds a video with its poster'
);
insert into public.agency_media (id, agency_id, kind, storage_path, width, height, caption) values
  ('d0000000-0000-4000-8000-000000000802', 'a0000000-0000-4000-8000-000000000801', 'photo',
   'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200, 'Our office in Dahab');
insert into public.agency_media (id, agency_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000803', 'a0000000-0000-4000-8000-000000000801', 'photo',
   'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000002.jpg', 1600, 1200);
select results_eq(
  $$ select id, position, byte_size, created_by from public.agency_media
     where agency_id = 'a0000000-0000-4000-8000-000000000801' order by position $$,
  $$ values ('d0000000-0000-4000-8000-000000000801'::uuid, 0::smallint, 900000, '00000000-0000-4000-8000-0000000080a1'::uuid),
            ('d0000000-0000-4000-8000-000000000802'::uuid, 1::smallint, 1001, '00000000-0000-4000-8000-0000000080a1'::uuid),
            ('d0000000-0000-4000-8000-000000000803'::uuid, 2::smallint, 1002, '00000000-0000-4000-8000-0000000080a1'::uuid) $$,
  'new media goes to the end of the order; its size and author come from the database, whatever the caller sent'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height, caption)
     values ('a0000000-0000-4000-8000-000000000801', 'video', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b2.mp4',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b2-poster.jpg', 1280, 720, 'Video caption') $$,
  '23514', null, 'only photos carry a caption'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'video', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b2.mp4',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720) $$,
  '23505', null, 'two videos never share a poster file'
);

-- captions (AC-7 text rule)
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height, caption)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000003.jpg', 1600, 1200,
             'Mail us at hello@agency.test') $$,
  'P0001', 'contact_in_text', 'a new caption cannot hold an email address'
);
select throws_ok(
  $$ update public.agency_media set caption = 'See www.agency.test for more' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  'P0001', 'contact_in_text', 'an edited caption cannot hold a web address'
);
select throws_ok(
  $$ update public.agency_media set caption = 'Call 0100 123 4567' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  'P0001', 'contact_in_text', 'an edited caption cannot hold a phone number'
);
select results_eq(
  $$ with changed as (
       update public.agency_media set caption = 'Boat at sunrise', position = 5
       where id = 'd0000000-0000-4000-8000-000000000803' returning 1)
     select count(*)::int from changed $$,
  'values (1)', 'admin changes a media row''s caption and position'
);
select throws_ok(
  $$ update public.agency_media set position = 1001 where id = 'd0000000-0000-4000-8000-000000000803' $$,
  '23514', null, 'positions stay small (at most 1000)'
);

-- limits (AC-8; 25 photos and 5 videos, owner 2026-12-12): fill agency 801 to the limits
insert into public.agency_media (agency_id, kind, storage_path, width, height)
select 'a0000000-0000-4000-8000-000000000801', 'photo',
  format('agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')), 800, 600
from generate_series(3, 25) n;
insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height)
select 'a0000000-0000-4000-8000-000000000801', 'video',
  format('agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b%s.mp4', n),
  format('agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b%s-poster.jpg', n), 1280, 720
from (values (2), (3), (5), (6)) as s(n);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000026.jpg', 800, 600) $$,
  'P0001', 'media_limit', 'an agency holds at most 25 photos'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'video', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b7.mp4',
             'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b7-poster.jpg', 1280, 720) $$,
  'P0001', 'media_limit', 'an agency holds at most 5 videos'
);
select lives_ok(
  $$ insert into public.agency_media (id, agency_id, kind, storage_path, width, height)
     values ('d0000000-0000-4000-8000-000000000804', 'a0000000-0000-4000-8000-000000000802', 'photo',
             'agencies/a0000000-0000-4000-8000-000000000802/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  'another agency''s media never counts against the full one'
);
select lives_ok(
  $$ insert into public.agency_media (id, agency_id, kind, storage_path, width, height)
     values ('d0000000-0000-4000-8000-000000000805', 'a0000000-0000-4000-8000-000000000803', 'photo',
             'agencies/a0000000-0000-4000-8000-000000000803/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  'admin adds media while the agency is disabled'
);

-- columns fixed after upload
select throws_ok(
  $$ update public.agency_media set storage_path = 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000013.jpg'
     where id = 'd0000000-0000-4000-8000-000000000802' $$,
  '42501', null, 'admin cannot point a media row at another file'
);
select throws_ok(
  $$ update public.agency_media set kind = 'video' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  '42501', null, 'admin cannot change a media row''s kind'
);
select throws_ok(
  $$ update public.agency_media set agency_id = 'a0000000-0000-4000-8000-000000000802' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  '42501', null, 'admin cannot move a media row to another agency'
);
reset role;
select throws_ok(
  $$ update public.agency_media set kind = 'video' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  'P0001', 'immutable_column', 'even the database owner changes only position and caption'
);
set local role authenticated;
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000899', 'photo', 'agencies/a0000000-0000-4000-8000-000000000899/e0000000-0000-4000-8000-000000000001.jpg', 800, 600) $$,
  'P0001', 'not_found', 'media for an unknown agency is refused'
);
select results_eq(
  $$ with removed as (
       delete from public.agency_media
       where storage_path = 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000012.jpg' returning 1)
     select count(*)::int from removed $$,
  'values (1)', 'admin deletes a media row'
);

-- audit (rule 7)
select results_eq(
  $$ select action, actor_role, actor_user_id, new_value from public.audit_log
     where entity_type = 'agency_media' and entity_id = 'd0000000-0000-4000-8000-000000000801' $$,
  $$ values ('agency_media.created'::text, 'admin'::text, '00000000-0000-4000-8000-0000000080a1'::uuid,
            jsonb_build_object('agency_id', 'a0000000-0000-4000-8000-000000000801', 'kind', 'video',
              'storage_path', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-0000000000b1.mp4')) $$,
  'adding media writes agency_media.created with the agency, kind, and file'
);
select results_eq(
  $$ select action, old_value ->> 'storage_path' from public.audit_log
     where entity_type = 'agency_media' and action = 'agency_media.deleted'
       and old_value ->> 'storage_path' = 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000012.jpg' $$,
  $$ values ('agency_media.deleted'::text, 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000012.jpg'::text) $$,
  'deleting media writes agency_media.deleted with the file it removed'
);
select is_empty(
  $$ select 1 from public.audit_log
     where entity_type = 'agency_media' and entity_id in ('d0000000-0000-4000-8000-000000000802', 'd0000000-0000-4000-8000-000000000803')
       and action <> 'agency_media.created' $$,
  'caption edits and moves write no audit entry'
);

-- ---------------------------------------------------------------- contact text rule on agencies (AC-7)
select throws_ok(
  $$ update public.agencies set about = 'Write to bookings@agency-one.test any time.' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'About cannot hold an email address'
);
select throws_ok(
  $$ update public.agencies set about = 'Find us at www.agency-one.test' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'About cannot hold a web address'
);
select throws_ok(
  $$ update public.agencies set about = 'Book on agency-one.com today.' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'About cannot hold a bare domain'
);
select throws_ok(
  $$ update public.agencies set about = 'Call +20 100 123 4567.' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'About cannot hold a phone number with spaces'
);
select throws_ok(
  $$ update public.agencies set about = 'Office: (010) 0123-4567' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'About cannot hold a phone number with brackets and dashes'
);
select throws_ok(
  $$ update public.agencies set tagline = 'Call 01001234567' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'the title cannot hold a phone number'
);
-- Q27 (owner, 2026-11-19): the office area and both names too.
select throws_ok(
  $$ update public.agencies set office_area = 'Dahab, WhatsApp 0100 123 4567' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'the office area cannot hold a phone number'
);
select throws_ok(
  $$ update public.agencies set name = 'NileTours.com' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'a renamed agency cannot carry a web address'
);
select throws_ok(
  $$ update public.agencies set name_ar = 'نايل تورز info@niletours.test' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', 'the Arabic name cannot hold an email address'
);
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('call-agency', 'Call 0100 123 4567 Tours') $$,
  'P0001', 'contact_in_text', 'a new agency cannot be created with a phone number in its name'
);
select lives_ok(
  $$ update public.agencies set about = 'Since 1998: 25 guides, 3 boats, and reef permit 12345678.'
     where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'ordinary text with numbers is fine (8 digits in a row are allowed)'
);
select throws_ok(
  $$ update public.agencies set about = 'Permit 123456789' where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'contact_in_text', '9 digits in a row count as a phone number'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000000801'
       and action = 'agency.updated' and new_value ->> 'about' like 'Since 1998:%' $$,
  'values (1)', 'a profile change writes one agency.updated entry with the new text'
);

-- Text stored before this rule is not checked again: an unrelated change still works.
reset role;
set local session_replication_role = replica;
update public.agencies set tagline = 'Call 0100 123 4567' where id = 'a0000000-0000-4000-8000-000000000802';
set local session_replication_role = origin;
set local role authenticated;
select lives_ok(
  $$ update public.agencies set name = 'Media Agency Two Renamed' where id = 'a0000000-0000-4000-8000-000000000802' $$,
  'older text never blocks an unrelated change (only changed text is checked)'
);

-- The logo rule of spec 0003 still holds in the replaced agency guard.
select throws_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000801/logo-e0000000-0000-4000-8000-000000000009.png'
     where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'P0001', 'upload_missing', 'a logo still needs its file in the bucket'
);
select lives_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000801/logo-e0000000-0000-4000-8000-000000000001.png'
     where id = 'a0000000-0000-4000-8000-000000000801' $$,
  'admin sets a logo that is in the bucket'
);

-- ---------------------------------------------------------------- agency user
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000080b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- Spec 0014: an agency now manages its own media (full coverage in 082); these keep the limits.
select is_empty(
  $$ select 1 from public.agency_media where agency_id <> 'a0000000-0000-4000-8000-000000000801' $$,
  'an agency login reads no other agency''s media'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000802', 'photo', 'agencies/a0000000-0000-4000-8000-000000000802/e0000000-0000-4000-8000-000000000013.jpg', 800, 600) $$,
  '42501', null, 'an agency login cannot add media to another agency'
);
select throws_ok(
  $$ update public.agency_media set caption = 'See www.agency.test' where id = 'd0000000-0000-4000-8000-000000000802' $$,
  'P0001', 'contact_in_text', 'an agency login''s captions keep the contact rule'
);
select throws_ok(
  $$ update public.agency_media set width = 10 where id = 'd0000000-0000-4000-8000-000000000802' $$,
  '42501', null, 'an agency login changes only position and caption'
);

-- ---------------------------------------------------------------- anonymous (AC-9, AC-10)
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select results_eq(
  $$ select distinct agency_id from public.agency_media
     where agency_id::text like 'a0000000-0000-4000-8000-0000000008%' order by agency_id $$,
  $$ values ('a0000000-0000-4000-8000-000000000801'::uuid), ('a0000000-0000-4000-8000-000000000802'::uuid) $$,
  'anon reads the media of active agencies only, never a disabled agency''s'
);
select throws_ok('select * from public.agency_media', '42501', null, 'anon cannot select * from agency media');
select throws_ok('select created_by from public.agency_media', '42501', null, 'anon cannot read who uploaded media');
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height)
     values ('a0000000-0000-4000-8000-000000000801', 'photo', 'agencies/a0000000-0000-4000-8000-000000000801/e0000000-0000-4000-8000-000000000013.jpg', 800, 600) $$,
  '42501', null, 'anon cannot add media'
);
select throws_ok('select * from public.agencies', '42501', null, 'anon still cannot select * from agencies');
select throws_ok('select * from public.agency_contacts', '42501', null, 'anon still cannot read agency contacts');

select * from finish();
rollback;
