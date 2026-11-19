# Contact rule hardening security review (PR #19)

**Reviewer**: project agent `security-reviewer` (Claude Opus 5.5), fresh context, read only. It ran the branch's `containsContact` under Node 24 with a scratch probe; SQL claims come from reading the code and the engine and locale rules (no Postgres run).

**Scope**: `src/lib/agencies/contact.ts`, migration `20261119194705_contact_rule_hardening.sql` (`private.contact_in_text`), the shared case list in `src/lib/agencies/agencies.test.ts` and pgTAP `080`. Background: `docs/reviews/2026-11-19-pos-08a-security-review.md`, finding 2.

**Verdict**: no critical or high. Only admins write public agency text today (spec 0007 AC-10), which caps every bypass at medium.

## Findings

1. **Medium, regression: long whitespace runs split a phone** (`"Call 0100     123     4567"`, tabs, `"0100 - - - 123 - - - 4567"`). The old unbounded `[\s.()-]*` refused them; `{0,3}` did not. About renders with `whitespace-pre-line`, which collapses the spaces for the tourist.
2. **Medium: keycap emoji digits and other invisible marks get past both copies**: keycaps (digit, U+FE0F, U+20E3), variation selectors, tag characters, Hangul fillers, combining marks. NFKC removes none of them.
3. **Medium: the bidi refusal is too broad, and direction marks still reorder text.** Embeddings and isolates are common in Arabic pasted from Word, Facebook, or WhatsApp and were refused with nothing visible to remove; RLM and ALM were stripped and allowed, yet `"\u200Fcom\u200F.\u200Fniletours"` displays as `niletours.com` on right to left pages.
4. Low (likely): TypeScript and SQL disagree on Arabic harakat, because `[[:alnum:]]` under C.UTF-8 includes combining marks that `\p{L}\p{N}` does not.
5. Low: Node 24 (Unicode 16) folds digits that Postgres 17 (Unicode 15.1) does not (U+1CCF0 to U+1CCF9; rare fonts).
6. Low, accepted heuristic bypasses worth weighing: spelled out and spaced addresses (`at ... dot com`, `[.]`, `niletours .com`), a narrow handle prefix (`IG:@`), dot lookalikes (U+3002, U+06D4) and Cyrillic homoglyphs, tatweel and Arabic separators and curly quotes, dingbat digits, a few suffixes (`youtu.be`, `goo.gl`, `.tv`...).
7. Low, false positives (the error text explains them): `@7am`, `Ages 4-12 / 13-17`, date ranges.
8. Process: the shared case list is copied by hand; nothing enforces it. Defense in depth: the SQL literals rely on `standard_conforming_strings = on`. Stored text is not rechecked by `create or replace`.

## Checked and sound

The copies matched character for character (bullets byte equal, `''` unquoting); spaces and case folding agree after NFKC; the SQL regexes compile (ARE bracket escapes, `[])}]`, trailing `-`); same name and signature keep the owner and revoked rights; `normalize`, `regexp_replace`, `~` are immutable; no catastrophic backtracking in either engine on 2000 characters; the 13 cases from the 08a review are refused; ordinary English and Arabic text passes.

## Resolution (2026-11-19, author)

- Findings 1 to 3: fixed in both copies. Phones are checked on the text with every space removed; the strip list adds combining marks (incl. keycap and harakat), variation selectors, Hangul fillers, Mongolian selectors, Khmer inherent vowels, interlinear annotations, and tag characters; only the overrides U+202D and U+202E are refused outright, embeddings and isolates are stripped, and a direction mark or isolate right next to `.` or `@` is refused.
- Finding 4: closed by stripping harakat before matching.
- Finding 6: closed for spelled and spaced addresses (`[.]`, `dot com`, a space before the dot), the handle prefix (any non name character before `@`), U+3002 and U+06D4 read as `.`, tatweel, U+066B, U+066C, and curly quotes as separators, and the suffixes `be`, `gl`, `bio`, `cc`, `tv`, `gg`, `ai`. Accepted: Cyrillic homoglyphs, dingbat digits, commas and colons.
- Finding 5, 7, 8: accepted and noted (architecture). The new reviewer cases are in the shared list (12 refused, 4 allowed); a sync check between the two lists is a follow up.
