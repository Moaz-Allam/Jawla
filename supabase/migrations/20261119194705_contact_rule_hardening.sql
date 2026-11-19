-- Contact rule hardening (security review 08a, finding 2, and the PR #19 review; decision log
-- 2026-11-19): the copy of `containsContact` (src/lib/agencies/contact.ts) that the agency and agency
-- media guards call. Keep the two in step, character for character; pgTAP 080 and vitest share one
-- case list.
--
-- - Bidi overrides (U+202D, U+202E) are refused, and so is a direction mark or isolate right next to
--   a dot or an at sign. Embeddings and isolates elsewhere (common in pasted Arabic) are only stripped.
-- - Before matching only: invisible characters and combining marks are removed (soft hyphen, combining
--   marks incl. the keycap and Arabic harakat, Hangul fillers, Mongolian selectors, Khmer inherent
--   vowels, zero width characters, direction marks, embeddings and isolates, word joiner, variation
--   selectors, byte order mark, interlinear annotations, tag characters), then NFKC, then the
--   ideographic and Urdu full stops read as `.`. The stored text is never changed.
-- - A phone is 9 or more digits with up to 3 separators between each, on the text with every space
--   removed (dots, any dash, brackets, slashes, underscores, pipes, plus, asterisks, tildes, quotes,
--   bullets, the Arabic tatweel and separators; never commas or colons).
-- - Also: more web suffixes, a space before the dot ("gmail . com"), social handles, and spelled out
--   addresses ("[at]", "(dot)", "[.]", "dot com").
-- Same name, signature, and owner, so the existing execute rights stay as they are.
create or replace function private.contact_in_text(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    value ~ '[\u202D\u202E]'
    or value ~ '[\u200E\u200F\u061C\u2066-\u2069][.@]|[.@][\u200E\u200F\u061C\u2066-\u2069]'
    or (
      select t.v ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
        or t.v ~* '(https?://|www\.)[^[:space:]]'
        or t.v ~* '(^|[^[:alnum:]_-])[[:alnum:]-]+\.(com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly|ee|be|gl|bio|cc|tv|gg|ai)($|[^[:alnum:]_-])'
        or t.v ~* '[[:alnum:]-][[:space:]]+\.[[:space:]]*(com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly|ee|be|gl|bio|cc|tv|gg|ai)($|[^[:alnum:]_-])'
        or regexp_replace(t.v, '[[:space:]]+', '', 'g')
          ~ '[0-9٠-٩۰-۹]([.()[\]{}/\\|_+*~''"·•\u0640\u066B\u066C\u2010-\u2015\u2018-\u201F\u2212-]{0,3}[0-9٠-٩۰-۹]){8,}'
        or t.v ~ '(^|[^A-Za-z0-9_.])@[A-Za-z0-9_.]{3,}'
        or t.v ~* '[[({][[:space:]]*(at|dot|\.)[[:space:]]*[])}]|(^|[^A-Za-z0-9])dot[[:space:]]*(com|net|org|eg)($|[^A-Za-z0-9])'
      from (
        select translate(
          normalize(
            regexp_replace(
              value,
              '[\u00AD\u0300-\u036F\u0610-\u061A\u061C\u064B-\u065F\u0670\u06D6-\u06ED\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u20D0-\u20FF\u3164\uFE00-\uFE0F\uFE20-\uFE2F\uFEFF\uFFA0\uFFF9-\uFFFB\U000E0000-\U000E007F\U000E0100-\U000E01EF]',
              '',
              'g'
            ),
            NFKC
          ),
          U&'\3002\06D4',
          '..'
        ) as v
      ) t
    ),
    false
  )
$$;
