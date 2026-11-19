-- Contact rule hardening (security review 08a, finding 2; decision log 2026-11-19): the copy of
-- `containsContact` (src/lib/agencies/contact.ts) that the agency and agency media guards call. Keep
-- the two in step, character for character; pgTAP 080 and vitest share one case list.
--
-- - Bidi overrides and isolates (U+202A to U+202E, U+2066 to U+2069) are refused outright.
-- - Before matching only, invisible characters are removed (soft hyphen, combining grapheme joiner,
--   Arabic letter mark, Mongolian vowel separator, zero width space and joiners, direction marks, word
--   joiner and invisible operators, deprecated format characters, byte order mark), then NFKC folds
--   fullwidth and styled characters and every Unicode space. The stored text is never changed.
-- - A phone is 9 or more digits with up to 3 separators between each (spaces, dots, dashes of any kind,
--   brackets, slashes, underscores, pipes, plus, asterisks, tildes, quotes, bullets; never commas or
--   colons, so prices, lists, and times stay allowed).
-- - New: the `.ee` suffix (link pages), social handles ("@niletours"), and spelled out addresses
--   ("[at]", "(dot)").
-- Same name, signature, and owner, so the existing execute rights stay as they are.
create or replace function private.contact_in_text(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    value ~ '[\u202A-\u202E\u2066-\u2069]'
    or (
      select t.v ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
        or t.v ~* '(https?://|www\.)[^[:space:]]'
        or t.v ~* '(^|[^[:alnum:]_-])[[:alnum:]-]+\.(com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly|ee)($|[^[:alnum:]_-])'
        or t.v ~ '[0-9٠-٩۰-۹]([[:space:].()[\]{}/\\|_+*~''"·•\u2010-\u2015\u2212-]{0,3}[0-9٠-٩۰-۹]){8,}'
        or t.v ~ '(^|[[:space:](])@[A-Za-z0-9_.]{3,}'
        or t.v ~* '[[({][[:space:]]*(at|dot)[[:space:]]*[])}]'
      from (
        select normalize(
          regexp_replace(
            value,
            '[\u00AD\u034F\u061C\u180E\u200B-\u200F\u2060-\u2064\u206A-\u206F\uFEFF]',
            '',
            'g'
          ),
          NFKC
        ) as v
      ) t
    ),
    false
  )
$$;
