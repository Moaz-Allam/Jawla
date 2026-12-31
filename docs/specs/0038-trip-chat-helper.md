# 0038. Trip chat helper: paste the trip, then answer what is missing

*Numbered 0037 while it was planned; that number went to Continue with Google, which merged first.*

**Date**: 2026-12-31
**Status**: In Progress (owner, 2026-12-31: build now, `main` freeze lifted for it, no approval round for
this spec). Not merged.
**Branch**: `claude/trip-chat-helper`
**Extends**: [spec 0031](0031-standard-trip-listing.md) (the standard trip form), as changed by
[spec 0035](0035-trip-form-round-2.md)
**Research**: [AI trip form helper](../research/2026-12-31-ai-trip-form-helper.md)
**Migration**: none

## Summary

An agency pastes everything it has about a trip into a chat. The AI reads it and proposes answers for the
trip form, each with the words it came from. The agency confirms or changes them, then the chat asks for
whatever is still missing, one question at a time, with the form's own buttons and boxes. The helper never
sends or publishes. The nine steps stay and share the same draft.

This replaces the earlier decision of the same day (buttons only, no AI).

## Owner decisions (2026-12-31)

| # | Decision |
| --- | --- |
| 1 | Cloudflare Workers AI, `@cf/openai/gpt-oss-120b`, free daily amount only, REST with `fetch`, no package |
| 2 | Built with no more model testing. The research's pass marks were not met (96 to 97 of 100 right on 8 texts), so nothing the AI says is saved before the agency confirms it |
| 3 | Prices are confirmed one by one |
| 4 | The form's rules decide what to ask, never the AI |
| 5 | Behind a switch that starts off, so the owner tries it first |
| 6 | Custom trip offers, publishing rules, payments, and photo checks do not change |

## Acceptance criteria

- **AC-1**: On a trip that was never published, in the portal and in Admin, "Paste your trip and we fill it
  in" opens a chat with one large text box. Arabic, English, or both. While the switch is off nothing shows.
- **AC-2**: The reply lists what was found, each with its question, its answer, and the agency's own words it
  came from. Each can be accepted, changed with the form's own control, or left out. Nothing reaches the
  draft before that.
- **AC-3**: Every price has its own confirmation. "Accept all" never includes a price or a changed answer.
- **AC-4**: Then the chat asks one question at a time, from `openQuestions` and then `shownClashes`, with
  the form's `QuestionCard`. Follow ups that an answer brings up are asked too. An answer saves as it does in
  the form, and the next question comes on Next.
- **AC-5**: "Skip for now" leaves a question open. Skipped questions are offered again at the end.
- **AC-6**: More text can be pasted at any time. A confirmed answer is never replaced without asking: the
  chat shows both and the agency picks.
- **AC-7**: The end names the missing photos and links to the Photos step, then the check page. The helper
  never sends or publishes.
- **AC-8**: Any step can be opened at any time. The chat keeps its place while the page is open.
- **AC-9**: Slow, failed, used up, over the limit, or not set up: one plain sentence, the text stays in the
  box, and the questions go on.
- **AC-10**: Only answers of the form's lists and ranges are proposed, and only with source words that are in
  the pasted text. Two different answers in the text: neither is proposed, and the chat says it will ask.
- **AC-11**: Phone numbers, emails, and links are taken out before the text leaves the server. The text is not
  stored or logged by Leal.
- **AC-12**: The server checks that this login may edit this trip, and limits the text length and the uses for
  each agency and for everyone in a day.
- **AC-13**: Works at 390px, in English and in Arabic from right to left, with a keyboard, and each new
  question and result takes the focus so a screen reader reads it.
- **AC-14**: The offer form (spec 0033) does not change.

## Options considered

1. **Paste, confirm, then questions in a chat (chosen).** Con: a chat screen to build beside the steps.
2. **Let the AI write the questions too.** Con: every reply costs a call, and it can ask what the form does not
   need or call an unfinished trip finished.
3. **Buttons only, no AI** (the earlier decision). Con: the agency still answers everything by hand.

## Decision and why

Option 1. The AI does the one thing rules cannot, reading free text, and code does the rest. The questions,
controls, saving, and completeness rules already exist, so the chat and the steps cannot disagree.

## Design

**The AI door**, `src/lib/ai/` (rule 4, lint enforced): the only place that reads the key and calls the model.
`askForJson` sends one request with a JSON schema, a time limit, and one retry, and answers with the parsed
JSON or a reason (`off`, `used_up`, `busy`, `failed`). It never logs a prompt or a reply. Locally and in tests a
fake answers instead; the fake is refused on a deployment.

**Settings**

| Name | Value |
| --- | --- |
| `TRIP_HELPER` | empty: off. `admin`: only admins see it. `on`: agencies too |
| `WORKERS_AI_ACCOUNT_ID` | The Cloudflare account ID |
| `WORKERS_AI_TOKEN` | Secret. A Cloudflare API token with only Workers AI Read and Edit |
| `AI_PROVIDER` | Not needed on a deployment. `fake` is for tests, `cloudflare` to try the real model locally |

**Reading a text** (`src/lib/trips/helper/`): `readTripText` checks the login and the trip (row level
security, plus the agency), the switch, the length, and the limits, then takes contacts out, sends two
requests together (the short answers; the plan with its activities and meals), and cleans the replies.
The AI gets the form's lists and the places of the trip's destination. The text is marked as data.

**Cleaning** (`clean.ts`, no AI): the code must be in the list, the quote must be in the text, a number or
price must be in its own quote, prices in another currency are refused, "in the price" needs those words in
the text, a child price needs a word for children. A typed activity's or place's name must be in the text
too. At the end every proposed answer passes `answersSchema`.

**Who pays a price**: with one price for an activity, the chat asks whether Egyptians pay it too; it is never assumed.
What a draft leaves unanswered about a priced activity stays a question after a reload (`upgrade.ts`: only an item from
before spec 0035, a price with neither answer, gets the old meaning).

**Merging** (`merge.ts`): a proposal equal to the draft is dropped. One that only adds is offered as it is.
One that would change a given answer is marked as a conflict, with both shown. Accepting goes through the
form's own `set`, so follow up answers that lose their meaning are cleared as in the form.

**The next question** (`next.ts`): a question stays on the screen until Next or Skip, whatever is typed, and what was
found in a text is shown only between two questions. Next comes the first open question after the current one in the form's order, then
from the start, then clashes, leaving out the ones passed in this round.

**The screen** (`src/components/trip-form/trip-chat.tsx`): a new view of `FormFrame`, given only by
`TripForm`. Changing a proposal uses the form's control over a copy of the answers, so the draft is untouched
until it is confirmed.

**Limits**: 20 to 6,000 characters. 10 texts a day for each agency (counted on the trip's agency, whoever pastes), 40 a day for everyone, in the
existing `rate_limits` table, by UTC day like Cloudflare's free amount. A text costs about 200 to 450
neurons of the 10,000 free a day.

**Staying free**: on the Workers Free plan Cloudflare refuses calls past the free amount (error 3036, status
429), so there is no bill. On a Workers Paid plan it would charge, so the account must stay on Free.

**Where values come from**

| Value | Source |
| --- | --- |
| Destination | The draft; the AI never chooses it |
| Question and choices | `messages/trip-form.<locale>.json`, `QUESTIONS`, `trip_options` |
| A proposed answer and its words | The cleaned reply |
| What is missing | `openQuestions`, `shownClashes` on the draft |
| Missing photos | `photoGaps`, already given to `FormFrame` |

**Security**: the pasted text is untrusted data. An instruction hidden in it can at most produce a listed
answer, with words from the text, that the agency must still confirm. The reply is never rendered as HTML
(rule 11) and never decides a price (rule 2). Cloudflare states that it keeps no copy and does not train on it.

**Tests that matter**: a made up quote, a price not in its quote, dollars, two prices, a hidden instruction,
phone numbers in Arabic digits, a second text against confirmed answers, an answer that reopens another,
skipped questions, the free amount used up, another agency's trip, the switch off.

## Build plan

1. The AI door with its fake, lint rules, and tests. **AC-9, AC-11**
2. Prompts, contact removal, cleaning, with tests. **AC-10, AC-11**
3. The server action with its checks and limits, with tests. **AC-1, AC-12**
4. Merging and the next question, with tests. **AC-3 to AC-6**
5. The chat and its words in both languages. **AC-1 to AC-9, AC-13, AC-14**
6. One end to end path with the fake, English and Arabic at 390px. **AC-1 to AC-8, AC-13**
7. Reviews, docs, and the owner's setup steps. All

## Consequences

**Good**: an agency can start from the text it already has. The form works the same without the AI.

**Bad**: the model misses about a quarter of what a text says, so the chat still asks many questions. Its
quality on real agency texts is not proven. The plan is still one large card. A free model can be retired
or its free amount can shrink; then the chat goes on as questions only.

## Follow up

- [ ] The owner tries it with `TRIP_HELPER=admin` before any agency sees it.
- [ ] After the first real agencies: compare what was proposed with what they kept.

## Reviews (2026-12-31, fresh agents, reported in chat)

Slice review: the last question vanished at its first valid keystroke, an open change could overwrite an answer saved
beside it, and a reload answered "optional" and "same price" by itself. Security review: a long text without spaces could
hold the server for half a minute, prices in dollars passed as pounds in some spellings, a time could be proposed from words
without one, and some contacts got through. All fixed, with tests. Left as it is: a choice such as "easy" needs only some words
from the text as its source, so the agency's check of each answer is what catches a wrong one.
