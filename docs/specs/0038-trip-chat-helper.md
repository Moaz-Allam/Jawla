# 0038. Trip chat helper: paste the trip, then answer what is missing

*Numbered 0037 while it was planned; that number went to Continue with Google, which merged first.*

**Date**: 2026-12-31
**Status**: In Progress. The first version merged 2026-12-31 (PR #100) and is live for admins
(`TRIP_HELPER=admin`). The owner tried it the same day and changed how it works (PR #102, merged 2026-12-31): see Owner change below.
**Branch**: `claude/trip-chat-helper`, then `claude/trip-chat-ui`
**Extends**: [spec 0031](0031-standard-trip-listing.md) (the standard trip form), as changed by
[spec 0035](0035-trip-form-round-2.md)
**Research**: [AI trip form helper](../research/2026-12-31-ai-trip-form-helper.md)
**Migration**: none

## Summary

An agency pastes everything it has about a trip into a chat. The AI reads it, what it found goes into the trip
form at once, and the chat asks for whatever is still missing, one question at a time, with buttons, boxes, or a
typed answer. At the end the agency looks at the whole trip in the preview and sends it from there. The helper
never sends or publishes. The nine steps stay and share the same draft.

This replaces the earlier decision of the same day (buttons only, no AI).

## Owner change (2026-12-31, after trying it)

"Apply the changes right away in the form and ask follow up questions. The user must not check each answer and
approve, they will see it after fully chatting and hit preview. Make this chatbot like any chatbot: it is thinking
now, then the text animates."

So nothing is approved one by one any more, prices included. The agency's check is the preview at the end, which it
must pass to send the trip. The chat lists what it filled in, prices and the plan first. One thing is still asked:
an answer that would replace one already given. This replaces decisions 2 (its second half) and 3 below.

The same try missed the English guide language and the one stop. The first was a rule that did not know Arabic joins
"and" to the next word, now fixed. The second was most likely a slow request that failed without a word: it now has
45 seconds, the chat says which half it could not read, and only that half can be read again.

## Owner decisions (2026-12-31)

| # | Decision |
| --- | --- |
| 1 | Cloudflare Workers AI, `@cf/openai/gpt-oss-120b`, free daily amount only, REST with `fetch`, no package |
| 2 | Built with no more model testing. The research's pass marks were not met (96 to 97 of 100 right on 8 texts), so nothing the AI says was saved before the agency confirmed it. *Changed the same day: it is saved at once, and checked in the preview* |
| 3 | Prices are confirmed one by one. *Changed the same day: they are filled in like the rest, and listed first* |
| 4 | The form's rules decide what to ask, never the AI |
| 5 | Behind a switch that starts off, so the owner tries it first |
| 6 | Custom trip offers, publishing rules, payments, and photo checks do not change |

## Acceptance criteria

- **AC-1**: On a trip that was never published, in the portal and in Admin, "Paste your trip and we fill it
  in" opens a chat with one large text box. Arabic, English, or both. While the switch is off nothing shows.
- **AC-2**: What was found goes into the draft at once, with no approval. The reply lists it, each with its question and
  its answer, prices and the plan first.
- **AC-3**: Something found is never put in when it would replace a given answer, or when it cannot be used yet. A price
  for an activity waits until the activity says who chooses it or who pays it.
- **AC-4**: Then the chat asks one question at a time, from `openQuestions` and then `shownClashes`. A choice is one tap
  and goes on by itself. The rest use the form's `QuestionCard` and Done. Short answers can be typed. Follow ups that an
  answer brings up are asked too, and what the plan still lacks is asked one thing at a time.
- **AC-5**: "Skip for now" leaves a question open. Skipped questions are offered again at the end.
- **AC-6**: More text can be pasted at any time. A given answer is never replaced without asking: the
  chat shows both and the agency picks.
- **AC-7**: The end names the missing photos and links to the Photos step and to the preview (the check page). The
  helper never sends or publishes.
- **AC-8**: Any step can be opened at any time. The chat keeps its place while the page is open.
- **AC-9**: Slow, failed, used up, over the limit, or not set up: one plain sentence, the text stays in the
  box, and the questions go on. When only half was read, the chat says which half and offers to read it again.
- **AC-10**: Only answers of the form's lists and ranges are filled in, and only with source words that are in
  the pasted text. Two different answers in the text: neither is filled in, and the chat says it will ask.
- **AC-11**: Phone numbers, emails, and links are taken out before the text leaves the server. The text is not
  stored or logged by Leal.
- **AC-12**: The server checks that this login may edit this trip, and limits the text length and the uses for
  each agency and for everyone in a day.
- **AC-13**: Works at 390px, in English and in Arabic from right to left, with a keyboard. After a button each new
  question takes the focus. After a typed message the focus stays in the box and the question is announced.
- **AC-14**: The offer form (spec 0033) does not change.
- **AC-15**: It looks and moves like a chat: messages on two sides, dots while it reads or thinks, words that come in one
  after another, the text box always at the bottom, Enter to send. With reduced motion nothing moves or waits.

## Options considered

1. **Paste, then questions in a chat (chosen).** Con: a chat screen to build beside the steps. Confirming each answer
   first was built, tried by the owner, and removed.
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

**Which words can mean which answer** (`means.ts`, added with the owner change): with no approval left, a listed answer
counts only when its own words say it ("4 star" for a 4 star hotel, never "a"). "Not" turns it around. A number needs a
word for what it counts. When the text names other money anywhere, a price counts only with pounds beside its own amount.
A price for Egyptians beside one for foreigners is asked. A deposit, a ticket, or an activity's amount is not the trip's
price. A place after "we do not visit" is left out. The cost is a few more questions when a text says it another way.

**Who pays a price**: with one price for an activity, the chat asks whether Egyptians pay it too; it is never assumed.
What a draft leaves unanswered about a priced activity stays a question after a reload (`upgrade.ts`: only an item from
before spec 0035, a price with neither answer, gets the old meaning).

**Merging** (`merge.ts`): `fill` puts in every proposal that only adds, and returns the ones that wait: a change to a
given answer, which is asked with both shown, and an activity's price that cannot be read yet. What the rules do not
accept is named in the chat and left out. Saving goes through the form's own `set`, so follow up answers that lose their
meaning are cleared as in the form.

**What the plan lacks** (`gaps.ts`): the day, the minutes, and for each activity its cost, who chooses it, who pays it,
and its price, one question for each. A plan with no stop, or a stop with nothing in it, uses the form's own card.

**Typed answers** (`typed.ts`, no AI): a number, a time, a length, or one of the choices is read by code when it is
certain. "5:00" without the half of the day is not. Anything else of 20 characters or more goes to the AI.

**The next question** (`next.ts`): a question stays on the screen until it is answered or skipped, and a conflict is shown
only between two questions. Next comes the first open question after the current one in the form's order, then
from the start, then clashes, leaving out the ones passed in this round.

**The screen** (`src/components/trip-form/trip-chat.tsx`): a new view of `FormFrame`, given only by
`TripForm`. What was said is kept as text, so an old message never changes. The motion is CSS only (`globals.css`,
`chat-in`, `chat-word`, `chat-dot`); all of a message is in the page from the start.

**Limits**: 20 to 6,000 characters. Reading half of a text again counts as a text. 10 texts a day for each agency (counted on the trip's agency, whoever pastes), 40 a day for everyone, in the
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
answer, with words from the text, that the agency sees in the chat and in the preview before it can send the trip. The reply is never rendered as HTML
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
- [ ] After the first real agencies: compare what was filled in with what they kept, prices first.

## Reviews of the first version (2026-12-31, fresh agents, reported in chat)

Slice review: the last question vanished at its first valid keystroke, an open change could overwrite an answer saved
beside it, and a reload answered "optional" and "same price" by itself. Security review: a long text without spaces could
hold the server for half a minute, prices in dollars passed as pounds in some spellings, a time could be proposed from words
without one, and some contacts got through. All fixed, with tests. Left as it is: a choice such as "easy" needs only some words
from the text as its source, so the agency's check of each answer is what catches a wrong one. *Closed by the second
round below, when that check went away.*

## Reviews of the owner change (2026-12-31, fresh agents, reported in chat)

Security review: without approvals the reading rules were too loose (dollars as pounds in some spellings, one
nationality's price for everyone, listed answers backed by any word). Slice review: a text pasted while a length was asked
was taken for the answer, a price the agency took over "in the price" could be saved before anyone said who pays it, a
failed second reading lost its button, and Send lost the focus. All fixed, with tests. Left as it is: while a text is being
read (at most 50 seconds), answers saved in the steps wait for it, because Next.js runs a page's actions one after another.
Leaving the page in that time asks first.
