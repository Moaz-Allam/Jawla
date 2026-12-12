-- Media limits (owner 2026-12-12, migration `media_limits`): an agency holds at most 25 photos and 5
-- videos, a trip 15 photos and 3 videos, whichever storage holds the files. The numbers live only in
-- private.media_limit(); both guards must call it, so a migration that replaces a guard with its own
-- numbers fails here. The app holds the same numbers in src/config/platform.ts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select is(private.media_limit('agency', 'photo'), 25, 'an agency holds at most 25 photos');
select is(private.media_limit('agency', 'video'), 5, 'an agency holds at most 5 videos');
select is(private.media_limit('trip', 'photo'), 15, 'a trip holds at most 15 photos');
select is(private.media_limit('trip', 'video'), 3, 'a trip holds at most 3 videos');
select is(private.media_limit('trip', 'logo'), null, 'an unknown kind has no limit (the kind check refuses it first)');

select ok(
  (select prosrc from pg_proc where oid = 'private.guard_agency_media()'::regprocedure) like '%private.media_limit(''agency'', new.kind)%',
  'the agency media guard reads its limit from private.media_limit'
);
select ok(
  (select prosrc from pg_proc where oid = 'private.guard_trip_media()'::regprocedure) like '%private.media_limit(''trip'', new.kind)%',
  'the trip media guard reads its limit from private.media_limit'
);
-- The count check compares with private.media_limit, never with a number of its own (the older form
-- was `>= (case new.kind when 'photo' then 12 else 2 end)`). File size checks keep their numbers.
select ok(
  (select prosrc !~* '>=\s*\(?\s*(case\s+new\.kind\s+when\s+''photo''\s+then\s+)?[0-9]+'
   from pg_proc where oid = 'private.guard_agency_media()'::regprocedure)
  and (select prosrc !~* '>=\s*\(?\s*(case\s+new\.kind\s+when\s+''photo''\s+then\s+)?[0-9]+'
   from pg_proc where oid = 'private.guard_trip_media()'::regprocedure),
  'neither guard holds its own numbers'
);

-- Signed in users have USAGE on schema private, so this checks the function's own revoke.
select ok(
  not has_function_privilege('anon', 'private.media_limit(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.media_limit(text, text)', 'execute')
  and not has_function_privilege('service_role', 'private.media_limit(text, text)', 'execute'),
  'no API role can execute the limit function'
);
set local role authenticated;
select throws_ok(
  $$ select private.media_limit('trip', 'photo') $$,
  '42501', null, 'a signed in user cannot call the limit function'
);
reset role;

select * from finish();
rollback;
