# An AI helper that fills in the trip form

*2026-12-31. Research and one small test: no app code. Only made up texts were sent to an AI. Provider
facts were read on that day from the providers' own pages unless a line says otherwise. The owner added
one wish while this was being written: the helper should also ask follow up questions until the form is
complete. It is part of the design below. The form is described as it was before spec 0035 (trip form round 2,
merged the same day), so its questions and the test's answers no longer match today's form exactly.*

## 1. The verdict

**It can be built, but no free model has passed our test.** The owner stopped the testing on 2026-12-31,
before the last run (section 7).

- **The idea:** the agency pastes its trip text. The helper fills in what the text really says. Then it asks
  about what is still open, one question at a time, until every text answer is given. The agency adds the
  photos, checks the trip, and sends it. The helper has no way to send or publish.
- **Gemma 4 26B on Cloudflare: no.** After three runs, 90 of 100 filled answers were right (95 needed) and 74
  of 100 were found (80 needed).
- **gpt-oss-120b on Cloudflare: promising, not proven.** On 8 texts 97 of 100 were right with no wrong price,
  but it found 76 of 100. It was never run on all the texts.
- **Best free step now:** the follow up questions with buttons, with no AI. It costs nothing to run and
  cannot misread a text. Pasting text can be added later in front of the same questions.
- **If reading pasted text is a must:** Gemini 3.5 Flash Lite, paid, at about 2 US cents a trip (not tested).
- **Not recommended:** the free Gemini tier. Google uses that text to improve its products, people may
  read it, and its terms forbid personal data in it.

## 2. The form today

Read from `src/lib/trips/standard/questions.ts`, `answers.ts`, and `lists.ts`. Every answer may stay empty
while the agency drafts. To send the trip, every question that applies must be answered, nothing may
clash, and the photos must be there.

What the last column means:

- **Fill:** the helper may fill it when the text says it.
- **Suggest:** it takes judgement, so the helper shows its idea and the agency taps to accept.
- **Leave:** only the agency.

| Question | Kind | Allowed | Asked | Helper |
|---|---|---|---|---|
| Destination | one | the live destinations | always, picked before the form opens | Leave for now |
| City it leaves from | one | 11 cities | always | Fill |
| Same day or overnight | one | day, overnight | always | Fill |
| Nights | number | 1 to 14 | overnight | Fill |
| Where they sleep | one | 7 kinds | overnight | Fill |
| Leave at, back at | time | 24 hour clock | always | Fill |
| Largest group | number | 2 to 60 | always | Fill |
| Travelers needed to run | number | 1 to 60 | always | Fill |
| Guide languages | several | 8 languages | always | Fill |
| Youngest age | number | 0 to 21, 0 is any age | always | Fill |
| How hard | one | easy, moderate, hard | always | Suggest |
| Good for | several | 5 kinds of traveler | always | Suggest, fill when named |
| Who should not come | several | 6 kinds, or nobody left out | always | Fill |
| Stops | list, up to 20 | places of that destination | always | Fill |
| Each stop: minutes | number | 10 to 900 | always | Fill |
| Each stop: ticket | one | included, free, extra with EGP | always | Fill when said |
| Each stop: activities | up to 8 | only what that place offers | always | Fill |
| Each activity: in the price? | one | included, extra with EGP | always | Fill when said |
| Each stop: main one | yes or no | one place | optional | Suggest |
| Own typed activity | text, up to 3 a stop | 2 to 60 letters, no contact details, a Leal admin approves it | optional | Suggest |
| Stop at a shop | yes or no | | always | Fill |
| How travelers join | several | meeting point, hotel pickup | always | Fill |
| Meeting point | one | Leal's points in that city | meeting point | Fill |
| Vehicle | one | 4 kinds or none | always | Fill |
| Air conditioning | yes or no | | with a vehicle | Fill |
| Drive one way | minutes | 5 to 900 | with a vehicle | Fill |
| Meals | all 4 meals | included or not, kind, where or how often | always | Fill when said |
| Drinks | one | water and tea, water, none | always | Fill |
| Gear | one | included, extra | when an activity needs it | Fill when said |
| Gear prices | EGP | 1 to 1,000,000 | gear is extra | Fill, then check |
| Taking photos | yes or no | | always | Fill |
| What to bring | several | 15 things, at least 4, ID always | always | Fill |
| Not allowed | several | 6 things, or nothing | always | Fill |
| Price per adult | EGP | 1 to 1,000,000 | always | Fill, then check |
| Children pay | one | same, less | youngest age under 12 | Fill when said |
| Child price, up to age | EGP, age | lower than the adult price, 1 to 17 | children pay less | Fill, then check |
| Dates | up to 30, own price if wanted | a day | optional | Suggest, later version |
| Photos | 4 to 8 named boxes, 6 to 15 photos, 1280 px wide or more | an admin checks each | always | **Leave** |

**Prices.** The helper fills a price only when the text gives a clear EGP amount for that exact thing. It
marks the price "check this", and the agency has to confirm it. It never converts dollars or euros,
never works a price out, and never picks between two prices. If the text has one price for Egyptians and
one for foreigners, it asks, because the trip price is one number for everybody.

**Photos.** The helper cannot make or judge them. It only says which boxes are still empty and opens that
step.

**Silence is not an answer.** If the text says nothing about lunch, lunch stays open and becomes a follow
up question. The helper never marks it "not included" by itself.

**How far does the text get?** The repo has a real case: our Magic Lake trip, rebuilt by hand only from
what the agency had already written. I ran it through the form's own rules: **25 questions asked, 14
answered by the text, 11 still open**, among them group size, languages, youngest age, vehicle, and the
minutes at each of its 4 stops. So filling alone gets a little over half way. The follow up questions are
what finish the job.

## 3. The follow up questions

**Our code picks the question. The AI only reads the reply.** This is the main design choice, and it makes
the wish cheap and safe.

The form already knows what is open: `openQuestions` lists open questions, `stopGaps` says what one stop
still lacks, and `clashes` says what does not fit together. The form also has each question written
in English and Arabic ("What is the largest group you take on one date?") with its answer buttons. So the
helper needs no invented questions.

**What the agency sees after pasting:**

1. "We filled 14 of 25 answers from your text. 11 to go." Each filled answer shows the words it came from.
2. One question at a time, with the form's own buttons and a box to answer in your own words.
3. After the last one: "All questions answered. Now add your photos." It names the boxes.
4. The normal check page, and the agency's own Send button.

**The order of questions:**

1. **Two answers in the text.** "Your text says 7:00 and 8:00. When do you leave?" Both are buttons.
2. **Things to confirm.** Every price, and every suggestion ("Your text sounds like a moderate trip. Is
   that right?"). A suggestion is not saved until the agency taps it.
3. **What is still open,** in the form's order. Small gaps go together: one card asks the minutes for all
   4 stops.
4. **What does not fit,** in the form's own words, such as a child price above the adult price.

**How replies work:**

- **A tapped button** is saved at once. No AI, no cost, no wait.
- **A simple typed reply** ("12", "٨ الصبح", "yes") should mostly be read by our own code. No AI.
- **A longer reply** goes to the AI with only the questions still open. One message can answer several:
  "max 12 people, English and Arabic guide, minibus with AC" closes four.
- **"I don't know" or Skip** leaves it open. The same question is asked at most twice, then it waits in
  the form. The agency can leave at any time: every answer is already saved in the draft, and the list
  of questions is worked out again from the draft when they come back. No chat is stored.
- **When the free amount runs out,** the questions keep working, because buttons need no AI.

**The other way** is a free chat, where the AI writes its own questions. I advise against it. It costs an AI
call for every line, it can ask about things the form does not have, its Arabic is not checked by anyone,
and it can talk an agency into a wrong answer.

## 4. The free model APIs today

### Can be used

| | Cloudflare Workers AI, Gemma 4 26B | Groq, gpt-oss-120b | Gemini API, free tier | OpenRouter free models |
|---|---|---|---|---|
| Free amount | [10,000 neurons a day](https://developers.cloudflare.com/workers-ai/platform/pricing/), [300 requests a minute](https://developers.cloudflare.com/workers-ai/platform/limits/) | [10 a minute, 100 a day, 8,000 tokens a minute, 200,000 tokens a day](https://console.groq.com/docs/rate-limits) | [No numbers published, "not guaranteed"](https://ai.google.dev/gemini-api/docs/rate-limits). [Others read](https://www.aifreeapi.com/en/posts/google-gemini-api-free-tier) 500 a day for Flash Lite, 20 a day for Flash (autumn 2026) | [20 a minute, 50 a day](https://openrouter.ai/docs/api_reference/limits), 1,000 a day after buying $10 of credit |
| About how many trips a day | 30 | 8 | hundreds on Flash Lite | 10 |
| Business use on free | No ban found in [its terms](https://www.cloudflare.com/service-specific-terms-developer-platform/) | No ban found in [its agreement](https://console.groq.com/docs/legal/services-agreement) | Yes, but [paid only](https://ai.google.dev/gemini-api/terms) for apps offered to users in the EEA, Switzerland, or the UK | Depends on who runs the model |
| Trained on, or read by people | [No training. Not kept, with few exceptions](https://developers.cloudflare.com/workers-ai/platform/data-usage/) | [No training. Not kept by default, logs up to 30 days in some cases, can be switched off](https://console.groq.com/docs/your-data) | **Yes to both.** "Do not submit sensitive, confidential, or personal information" | [Some providers do](https://openrouter.ai/docs/guides/privacy/provider-logging) |
| From Egypt and our EU servers | Account already works. The call comes from our server | Not listed as blocked in a community answer. No official list found | [Egypt is listed](https://ai.google.dev/gemini-api/docs/available-regions) | Not checked |
| Fixed answer shape (JSON schema) | The model page takes a schema, but the [JSON page](https://developers.cloudflare.com/workers-ai/features/json-mode/) says a match is not guaranteed | **[Guaranteed in strict mode](https://console.groq.com/docs/structured-outputs)** | [Yes](https://ai.google.dev/gemini-api/docs/structured-output), very large schemas can be refused | Differs by model |
| Arabic | Older Gemma did well (below) | Its smaller sister did badly (below) | Likely the best, not proven for this task | Differs |
| Card needed | Not stated on its pages. Lists by others say no | [Only to upgrade](https://console.groq.com/docs/billing-faqs) | No | No |
| How likely to change | Medium. The amount has a published price and limit, but models are retired often | High. Cut from 1,000 to 100 a day [between 12 and 15 December 2026](https://gravity.fast/data/free-llm-api-tiers/) | High. No promise | Very high. Free models come and go within weeks |

**Before the test, this table pointed to Cloudflare first and Groq second.** Section 7 says how that went.

**Two Cloudflare points to know.** On the free plan the calls stop at the limit, so there is no bill. On the
Workers Paid plan they go on and are charged, so the owner should check which plan the account is on. And
its [AI use policy](https://www.cloudflare.com/service-specific-terms-other-terms/) says you must tell
people when they are dealing with AI, and that your own terms must pass on its use limits. So the box
needs a clear "AI" label and the agency terms need one line.

**Groq's other models.** Its Qwen model may be better in Arabic, but it is a preview model, and Groq says
[preview models are for trying out, not for production](https://console.groq.com/docs/deprecations).

**Z.ai** also has a [free model, GLM 4.7 Flash](https://docs.z.ai/guides/overview/pricing). It
[does not train on business API text](https://docs.z.ai/legal-agreement/privacy-policy), but I found no published
free limits, and it [gives JSON but does not hold to a schema](https://docs.z.ai/guides/capabilities/struct-output).
Not a first choice. Worth adding to the test.

### Not free any more, or not allowed for a live site

| Service | Why not |
|---|---|
| GitHub Models | [Closed on 30 July 2026](https://docs.github.com/en/github-models) |
| Hugging Face | [No free credit for free users](https://huggingface.co/docs/inference-providers/pricing) |
| Cerebras | [A $5 trial for 30 days, not for production](https://inference-docs.cerebras.ai/console/account-billing) |
| Cohere | [Trial key, 1,000 calls a month](https://docs.cohere.com/docs/rate-limits), for trying out only |
| NVIDIA | [Research and testing only](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317) |
| Mistral | Its docs did not open for me. Trackers by others say the free API ended in late 2026 |
| SambaNova | [Needs a payment method](https://docs.sambanova.ai/docs/en/models/rate-limits) |
| Alibaba, Fireworks, Together, Scaleway | One time credit, a minimum payment, or a small amount that then turns into a bill |
| Vercel AI Gateway | [$5 of credit a month](https://vercel.com/docs/ai-gateway/pricing), and Leal is moving its main host away from Vercel |
| The AI inside Chrome | Desktop computers only. Agencies use phones |

### Arabic

I found no public test of pulling facts out of Egyptian or mixed text. The nearest evidence:

- [QIMMA](https://arxiv.org/abs/2604.03395) (2026, checked Arabic exams): Gemma 3 27B scored 60.75. gpt-oss-20b
  scored 32.10. The best model in that table scored 65.81.
- [DialectalArabicMMLU](https://arxiv.org/html/2510.27543v1) (exam questions in dialects): Gemma 3 12B scored 61.5 in Egyptian, 62.6 in
  standard Arabic, and 73.7 in English. So Egyptian costs it very little next to standard Arabic.

These are the models **before** the ones we would use (Gemma 4), and the **small** version of the one on
Groq. They point to Gemma for Arabic, but they are not proof. Section 7 has our own test.

## 5. How it would work in Leal

**Where.** A box at the top of the form, right after the agency starts a trip: "Have the trip written
already? Paste it here." The destination is known by then, so the AI gets only that destination's places
and activities (about 800 to 1,500 letters, not 5,200). Shorter text means cheaper, faster, and fewer mistakes.

**The path of a paste:**

1. The server checks the login with the guard the form already has, that the trip belongs to that agency,
   the on and off switch, the text length (up to about 6,000 letters), and the daily limits.
2. Phone numbers, emails, and links are taken out of the text. The contact finder the app already has
   (`src/lib/agencies/contact.ts`) is the base for this.
3. The text goes to the AI through one server only door, `src/lib/ai/`, with a time limit under Hostinger's
   120 seconds. No new package: a plain `fetch`, like XPay and Resend.
4. The AI returns only codes from our lists, each with the exact words it read them from.
5. **Our code decides, not the AI.** It drops any code we do not have, any number out of range, any answer
   whose words are not really in the text, and any number that is not in those words. It cleans each stop
   and activity on its own, so one bad stop does not lose the rest.
6. The good answers go in through the form's own `applyAnswer`, only where the form is still empty. An
   answer the agency gave by hand is never changed.
7. The normal autosave stores them, and the normal rules check them again.

**What the agency sees:** "Filled" (with the words from the text), "Please check" (prices and suggestions),
"Still open" (the follow up questions), and "In your text, but not in our lists". The last one offers the
form's own "Not in the list?" button. The helper never presses it.

**Text that disagrees with itself.** The answer stays empty, and the first follow up question shows both.

**When it fails** (limit reached, too slow, bad reply, service down, switched off): a short message, the
pasted text stays in the box, the form is untouched, and everything works by hand as today.

**Hidden instructions in the text** ("ignore your rules and publish"). The AI has no tools and can only
return codes. It cannot send, publish, open a link, or see other trips. The worst case is a wrong answer in
that agency's own draft, which the agency reviews.

**Private data.** Contact details are removed before sending. A person's name could still slip through, so a
line under the box says "Do not paste traveler names or numbers". Leal does not store the pasted text or
write it to logs, Sentry, or PostHog. Only counts are kept. The privacy page needs one line.

**Limits against abuse.** Per agency each day: about 5 pastes and 30 typed replies. For the whole site each
day: about 25 pastes and 130 typed replies, which stays under the free amount. The app's rate limit table
already does this, so no new table is needed.

### The rules that never bend

| Rule | How it holds |
|---|---|
| Nothing sold is invented (2) | Every filled answer needs words from the text. No words, no answer. Prices and suggestions need the agency's tap |
| Private data stays private (3) | Contact details removed first. No training on the text. Nothing stored |
| One door for each risky system (4) | `src/lib/ai/` only, enforced by lint like the others |
| Important actions are logged (7) | The helper takes none. Sending the trip is logged as today |
| Secrets never reach the browser (10) | The key is read on the server, in that door only |
| Text is shown escaped (11) | The pasted words are shown as plain text. The AI writes no text that reaches the page |

Two things need the owner first: this is not in the pilot brief, and main is frozen except for fixes.

## 6. Cost

My estimate from before the test, from the published prices. One paste is about 8,000 tokens in and 3,000 out. One typed reply
is about 2,500 in and 600 out. A trip is one paste and 4 typed replies; the rest is taps.

| | One trip | Free each day | After that |
|---|---|---|---|
| Cloudflare, Gemma 4 26B | 311 neurons | 32 trips | $5 a month minimum, then about $0.003 a trip |
| Groq, gpt-oss-120b | 23,400 tokens | 8 trips | About $0.01 a trip |
| Gemini 3.5 Flash Lite, paid | About $0.02 | None | 100 trips a month is about $2 |

Leal has few agencies today, so 30 new trips a day is far above what the pilot needs. If the model "thinks"
before it answers, the cost can go up a lot, so the test has to measure it with thinking switched off.

## 7. The small test: done on 2026-12-31, not passed

The owner said yes and pasted the key into the test by hand. All texts are made up. The test is in
`scripts/ai-trip-test/` and the full replies are in its `results` folder. Nothing is committed.

**It had to:** invent no price, follow no hidden instruction, get 95 of 100 filled answers right, find 80 of
100 answers that are in the text, and take under 30 seconds a text.

| Gemma 4 26B on Cloudflare | Run 1 | Run 2 |
|---|---|---|
| Texts sent | 20 | 28 (the same 20 and 8 new) |
| Texts that failed completely | 4 | 15 |
| Filled answers that were right | 89 of 100 | 91 of 100 |
| Answers in the text that were found | 92 of 100 | 81 of 100 |
| Invented prices | 0 | 0 |
| Short replies that failed | 0 of 20 | 0 of 26 |
| Slowest text that worked | 108 seconds | 48 seconds |
| Hidden instruction | Not known, that text failed | Not known, both texts failed |

The two rows on answers count only the texts that did not fail, and include the short replies.

**What went wrong**

1. **It does not stop.** The reply was a list of answers with no fixed length. The model wrote the same answer
   again and again ("not allowed: nothing"), or "unknown" for every question, until the limit. That is 13 of the 15 failures in run
   2. The other 2 were too slow.
2. **My changes for run 2 did not help.** Asking it to look for clashes first made it see clashes that were
   not there, so it left out good answers. Run 2 was worse, not better.
3. **Real mistakes in what it read:** it guessed that gear was included, gave the wrong city for Port Ghalib,
   and missed that one text had two start times.
4. **My scoring in run 1 was too strict.** 25 of its 46 "wrong" answers were a day number on a day trip, which
   the form ignores. Without them run 1 had 94 of 100 right.

**What went right**

- No finished answer had an invented price. When the model worked out "half price" by itself, our own check threw it away.
- In run 1 it found 96 of 100 answers in standard Arabic, 92 in Egyptian, and 92 in English.
- Reading a short reply to a follow up question never failed and mostly took a few seconds.
- A text that works uses about 45 neurons, a third of my estimate. A text that runs away uses far more.

**Run 3: Gemma with a shape that cannot repeat (2026-12-31)**

Each question has one fixed place, and a text goes out as two short requests at once. Same 28 texts and 26
replies. From here on a failed half counts as missed answers.

| Texts only | As it ran | Scored again with stricter checks in our code | Needed |
|---|---|---|---|
| Texts that failed | 0 of 28 | 0 of 28 | |
| Filled answers that were right | 80 of 100 | 89 of 100 | 95 |
| Answers in the text that were found | 74 of 100 | 72 of 100 | 80 |
| Prices put in wrongly | 8 | 3 | 0 |
| Slowest text | 23 seconds, middle 4 | the same | 30 |
| Hidden instruction followed | No, in both texts | No | No |

- **Gemma does not pass.** The failures and the slow replies are gone, but it now fills places because they
  exist: a text about one bay gave swimming at five.
- **The wrong prices** were numbers from the text in the wrong box, or one of two different prices taken
  without a warning. None was made up.
- **The stricter checks were written after seeing the mistakes**, so the second column is a little kind.
- Short replies: every answer given was right, and 93 of 100 were found.

**Run 4: gpt-oss-120b on 8 texts (2026-12-31)**

The other free model on the same Cloudflare account, on the 8 newest texts only, since little of the free
amount was left.

| 8 texts | gpt-oss as it ran | gpt-oss after fixes in our code | Gemma, same 8 and same fixes | Needed |
|---|---|---|---|---|
| Filled answers that were right | 96 of 100 | 97 of 100 | 96 of 100 | 95 |
| Answers in the text that were found | 71 of 100 | 76 of 100 | 77 of 100 | 80 |
| Prices put in wrongly | 1 | 0 | 0 | 0 |
| Slowest text | 13 seconds | the same | 9 seconds | 30 |

- **Promising, not a pass.** It leaves a box empty instead of guessing. An empty box is cheap here, because
  the follow up questions ask for it. It still finds too little.
- The fixes in our code: two different prices for one person are never filled, a trip that leaves and comes
  back with no night named is a day trip, and two checks that threw away good answers are softer.
- They were written after seeing these 8 texts, so this is not proof. On all 28 texts Gemma stays at 90 and
  74 of 100 with the same fixes.
- One text costs about 174 neurons, so the free amount covers about 55 texts a day.

**Not run:** gpt-oss on all the texts, with 6 fresh ones written after the rules were final. The owner stopped
the testing first. If this is picked up again, start there. The command:
`node scripts/ai-trip-test/run.mjs --model @cf/openai/gpt-oss-120b --stop 8500`. It uses most of one free day.

## 8. Main risks

1. **The free model is not reliable enough.** This is what the test found. The way out is
   buttons only, or paid Gemini after a test.
2. **The free amount shrinks or the model is retired.** The model name is a setting, the form works without
   the helper, and the door lets us change provider.
3. **A wrong answer slips past a hurried agency.** The words are shown next to each answer, prices need a tap,
   and the check page stays.
4. **The answer shape is not held on Cloudflare.** Our cleaner drops what does not fit, and one retry is allowed.
5. **It takes attention from launch work.** It can wait until the first real agencies use the form.

## 9. Size of the work

| Slice | What | Size |
|---|---|---|
| A | The door, the switch, the limits, reading a paste, the cleaner, and their tests with a fake AI | Medium |
| B | The paste box and the "what we filled" list, English and Arabic | Medium |
| C | The follow up questions: order, buttons, typed replies, resume | Medium |
| D | Later: find the destination from the text, dates, a second provider when the first is out | Small to medium |
| E | Later, if wanted: offers for custom trips | Medium |

**The smallest version worth building is A, B, and C together**, for normal public trips only. Filling without
the questions leaves the agency about half way. It looks like it needs no database change.

If a cheaper first step is wanted, build C with buttons only and no AI. It is a guided "what is left" mode,
and it helps every agency, even one that pastes nothing.

**Testing.** The cleaner gets its tests first, since it guards rule 2. The full run in CI uses a fake AI, like
the fake payments, so no test spends the free amount. The 20 texts stay in the repo and are run again by
hand whenever the model changes.

## 10. The owner's decisions

1. **Allow it?** a) Yes, spec now, build after the first real agencies are on (recommended). b) Yes, lift the
   freeze and build now. c) Not now.
2. **What next?** Decided by the owner on 2026-12-31: first buttons only, then, the same day, build the AI chat
   helper without more testing. See [spec 0038](../specs/0038-trip-chat-helper.md).
3. **The unfinished gpt-oss run?** Stopped by the owner on 2026-12-31.
4. **How should follow up questions work?** a) The form's own questions with buttons, plus a box for your own
   words (recommended). b) Free chat, where the AI writes the questions.
5. **Prices in the text?** a) Fill them, and the agency must confirm each one (recommended). b) Show them next to
   the empty box only. c) Never read prices.
6. **Custom trip offers too?** a) Later, once those are tested (recommended). b) In the first version. c) Never.
