# Customer pages UX audit and research

**Date**: 2026-12-05
**Scope**: every customer page on branch `redesign/0013-customer-pages` (uncommitted round 3 of spec 0013)
**Trigger**: the owner's friend found reserving a trip "confusing and hard"; the owner finds the new
design inconsistent and not sales focused.
**Status**: research only. No code changed. Fixes need a spec and owner decisions (section 10).

## 1. Verdict

The booking engine underneath is sound (live seats, holds, server prices, honest fees, a clean
confirmation page). The confusion comes from the layer on top:

1. **The trip page's main button does not book.** On phones the sticky "Reserve Now" only scrolls to
   the Dates section, before and after a date is chosen. The button that really reserves sits behind
   that sticky bar. Up to three "Reserve Now" buttons are visible at once, in different states.
2. **The reference template is the wrong genre.** Travelio is a travel agency brand template: long
   storytelling scroll, decorative stickers, big type. Leal is a marketplace, where sales come from a
   short path: search, compare, pick a date, pay. Round 3 copied the template's layouts, not only its
   look, so the shopping path got longer and the booking controls got split up.
3. **Consistency was traded for exactness.** Matching each reference section by its own CSS left
   about 170 one-off values (15 different heading sizes, 6 raw hex colours) and 6 header variants, so
   pages do not feel like one product.

Recommendation: keep the Travelio look (type, palette, pills, cards) and put back marketplace layouts
and a single booking widget, the pattern Klook, GetYourGuide, Viator and Airbnb share.

## 2. Method

| Method | What was done |
|---|---|
| Cognitive walkthrough | Booked a trip end to end as a first-time tourist on a 375px phone and at 1280px: home, listing, trip page, date, travelers, hold, checkout, fake payment, booking page. Local build with demo data (1 agency, 6 trips, 18 departures) |
| Heuristic review | Nielsen's 10 heuristics, Baymard's public tours and checkout findings, NN/g form, date input and trust guidance (sources at the end) |
| Code reading | The components behind each friction point, with file and line |
| Measurement | Page heights, position of the first trip card, count of one-off style values |
| Competitor patterns | The owner's Klook captures in `docs/design/` (2026-09-26). Live Klook is behind a bot check and Viator returned 403 to automated reads, so neither was opened |
| Tooling scan | Claude plugin directory, skill and MCP registries, published skill comparisons (section 8) |

**Limits**: the local database had no trip photos (cards show grey placeholders), so photo quality
was not judged. Arabic was spot checked on the trip page only. No real user was observed: findings are
expert review plus research, to be validated with the test in section 9.

## 3. Root cause: a brand template on a marketplace

| | Travelio (reference) | A tour marketplace (Klook, GetYourGuide) | Leal today |
|---|---|---|---|
| Job of the home page | Tell the agency's story | Get to a trip fast | Story first: 10 sections, 13 phone screens |
| First trip on the home page (phone) | Far down | Within the first 1 to 2 screens | 3,194px down, about the 4th screen |
| Trip page first screen | Big photo and title | Photo, title, price, trust line, "Check availability" | Photo box and title only (480px phone, 717px desktop) |
| Booking controls | Contact form | One widget: date, travelers, total, one button | Split in three places with three buttons |
| Visual system | One template | One design system | Per-section values copied from the template |

## 4. Journey map (phone, 375px)

| Step | What the tourist sees | Friction | Severity |
|---|---|---|---|
| Home | Hero with search, then destinations slider, promise stickers, featured trips | Trips start on the 4th screen; one destination at a time in an oval slider | P1 |
| Listing `/trips` | Hero, search, destination chips, collapsed Filters, Sort with a button | Destination chips leave the page for a destination page; filters hidden and applied by button; no date filter | P1 |
| Trip page, top | Photo box, title, chips, a red "Next date" box | Price and booking 1.5 screens down; red box reads like a warning | P1 |
| Taps sticky "Reserve Now" | Jumps to Dates: "+ Compare", date chips, a grey disabled "Reserve Now", and the sticky "Reserve Now" still showing | Two Reserve buttons, one dead; Compare in the way | **P0** |
| Picks a date | Travelers and total appear, page shifts | Sticky bar still shows the per-person price, not the total | P1 |
| Taps sticky "Reserve Now" again | Scrolls back to the top of Dates. Nothing is reserved | The button that books is hidden behind the sticky bar | **P0** |
| Real "Reserve Now" | "Reserving...", then checkout | Works; 10 minute hold is explained | OK |
| Checkout | Timer, "Show order summary" (collapsed), 4 fields + nationality list (250 countries) + a name per traveler | Errors stay red after the field is fixed; long country list; summary hidden | P1 |
| Pay | XPay page | Leaves Leal (expected) | OK |
| Booking page | "Booking confirmed", details, Share, Save as PDF | No "what happens next", no way to cancel or contact (support "coming soon") | P1 |

## 5. Findings

Severity: **P0** stops or misleads a booking; **P1** slows or worries buyers; **P2** polish and
consistency.

### P0: booking blockers

**F1. The sticky "Reserve Now" never reserves.**
Evidence: `src/components/trips/trip-page-view.tsx:203-213` renders it as `<a href="#dates">` in
every state, used by the phone bar (`:742`) and the desktop price card (`:681`). The comment "Until
checkout opens (slice 04)" is stale: checkout is live. Walkthrough: after choosing a date and 2 adults,
the sticky button scrolled back to the top of Dates and the real button sat under the bar.
Why it matters: the label promises an action it does not do (Nielsen: match between system and the
real world; consistency). The main call to action is the most tapped control on the page.
Fix: one booking widget with one button whose label follows its state: "Check availability" (opens
the picker) until a date is chosen, then "Reserve, EGP 2,400" (reserves). The sticky bar runs the same
action.

**F2. Up to three "Reserve Now" buttons at once, in different states.**
Evidence: phone shows the grey disabled button inside the picker and the black sticky one together;
desktop shows the black button in the price card and the grey one in the picker. Users cannot tell
which one counts.
Fix: exactly one primary action per screen (ui-rules already asks for one button pair).

### P1: friction that costs bookings

**F3. On desktop the price card cannot book.** The sticky card at `trip-page-view.tsx:655-701` shows
price and facts with a button that jumps to the picker in the left column. Klook (`docs/design/
Screenshot 2026-09-26 174557.jpg`), GetYourGuide and Airbnb put the date, travelers, total and button
inside that sticky card. Fix: render `DeparturePicker` in the aside from `lg`.

**F4. Price, date and button are below the fold.** Hero box `min-h-120` phone, `xl:min-h-[44.8rem]`
desktop (`trip-page-view.tsx:240`); the Dates section starts at 1,204px on a phone. NN/g lists price,
options, availability and a clear add action as product page must-haves. Fix: hero about 45vh on
phones; the first screen carries price "per person", next date, free cancellation and the main button.

**F5. Travelers and the total appear only after a date; the sticky bar never shows the total.**
`departure-picker.tsx:247-320` hides travelers until `active`. Klook's phone bar (`Screenshot
2026-09-26 175326.jpg`) shows the running subtotal next to its button. Fix: show the live total in the
sticky bar once a date is chosen.

**F6. "+ Compare" sits between the Dates heading and the date chips** (`trip-page-view.tsx:395-405`).
A secondary action in the middle of the buying path. Fix: move it next to the title or into the
gallery corner.

**F7. Checkout errors stay red after the tourist fixes the field.** Errors come from the server
action result (`checkout-hold.tsx:314`) and clear only on the next submit. Walkthrough: after filling
nationality and traveler 2, "Choose a nationality." and "Enter the full name." stayed under the filled
fields. NN/g: errors must point at the problem and suggest a fix; a stale error is a false one.
Baymard: 98% of sites lack adaptive error messages. Fix: clear a field's error on change and validate
on blur, keep the server check as the final one.

**F8. Nationality is a 250 item alphabetical list.** Brief §14 (checkout) lists nationality, so it
stays, but on a phone it means long scrolling. Baymard: average checkout 11.3 fields where 8 suffice;
each field lowers completion. Fix: put the most common nationalities first (from pilot bookings) or a
type-to-filter list; ask "Is nationality needed per booking or only for some agencies?"

**F9. The online total and the cash-on-site fees are not side by side at payment.** "Pay EGP 2,400"
is the button while EGP 200 per person is due on site, shown in small text and inside a collapsed
summary. The disclosure is honest (rule 2), but Baymard finds 40% abandon over extra costs and 12%
over not seeing the total early. Fix: an always-open summary: "Pay now EGP 2,400 · Pay on the day EGP
400 · Trip total EGP 2,800".

**F10. Every support entry is a dead end.** "WhatsApp support coming soon" appears on the home band
("Questions before you book?" with a Contact button), the trip page, checkout and the booking page;
`/contact` has no form. A new brand with no reviews (rule 2) and no human contact fails NN/g's
"connected to the rest of the web" and "upfront disclosure" trust factors. Fix: set
`NEXT_PUBLIC_SUPPORT_WHATSAPP` (owner step) or hide those blocks until it is set.

**F11. The home page is 13 phone screens; the first trip is on the 4th.** Measured: 10,772px tall,
first trip link at 3,194px. The promise stickers take 1,124px for four labels; "How booking works"
and "Booking on Leal" both explain booking. Baymard: make booking search the primary homepage
content; listings without prices and photos make comparison hard. Fix: hero at most 70vh with search,
then trips, then destinations; one booking explainer; drop or shrink stickers and the numbers band.

**F12. Listing filters behave like navigation.** Destination chips link to `/destinations/<slug>`, a
different page with a hero and a facts panel, instead of filtering the list in place. Duration and
price sit in a collapsed panel; sort needs a "Sort" button. Baymard: 40% of travel sites lack
industry filters, and duration filters were praised. The brief §5 asks for destination, price and
duration filters ("do not create sophisticated filtering"), so this is a layout fix, not new scope.
Fix: chips filter in place, filters apply on change, show the result count.

**F13. The booking page does not say what happens next.** No line that an email was sent, no pickup
reminder timing, and "no one can change or cancel it with the link" without saying how to cancel.
Fix: a "What happens next" block: email sent to x, the agency meets you at pickup at 07:00, how to
cancel (free until 24h before) and whom to contact.

### P2: consistency and polish

**F14. Six header variants.** Home (transparent, Menu, EGP, Arabic), listing, trip page (adds
search), agencies (Arabic only), compare (search and EGP), checkout and booking (logo and Arabic).
The Menu icon is a 2x2 grid, which reads as "apps"; on phones there is no visible "Trips" link. Fix:
one header with a labelled menu; keep the reduced header for checkout (an enclosed checkout is good
practice) and say why on purpose.

**F15. Three page templates.** `/trips` and `/destinations` use dark photo heroes, the destination
and agency pages use the photo plus ink facts panel, `/agencies` and `/compare` use a plain white
header. Fix: two templates only: "browse" (compact hero, then results) and "detail" (gallery, then
content with the booking card).

**F16. Red used for normal information.** The "Next date" box is `bg-danger/10 text-danger`
(`trip-page-view.tsx:362`) and every date chip under the low seat threshold gets a red dot. The seat
counts are real (rule 2 holds), but red everywhere reads as alarm and false urgency. Keep red for
errors and sold out; show seats in neutral ink.

**F17. Destination page leads with filler facts** ("Trips 1, Agencies 1, Currency EGP, Times Egypt
time") before its trips. Fix: trips first, facts as a small line.

**F18. About 170 one-off style values on customer pages.** Counted arbitrary Tailwind values:
public 61, discovery 67, trips 24, pages 13, others 11; 15 distinct heading sizes; 6 raw hex colours
(for example `text-[#5e5e5e]` at `trip-page-view.tsx:379`, against spec 0013 AC-2). This is why pages
drift apart. Fix: a small type scale (display, section, h3, lead, body, small) and spacing tokens, and
a lint rule against arbitrary values on the public surface.

**F19. Trust signals are thin, by necessity.** No reviews yet (brief: reviews later) is right under
rule 2, so the remaining signals must work harder: the Verified Provider mark near the price, years
operating, a real support contact, clear policies. Baymard recommends linking third-party reviews
(85% of tour sites fail to); linking an agency's own Google or TripAdvisor page would be new scope.

**F20. Stand-in photos.** Template photos in `public/design/framer/` fill decorative slots (launch
blocker S17). Real trip photos carry most of the selling on every marketplace; the card and hero
layouts need them before any visual judgment.

## 6. Target booking flow (spec ready)

**Trip page, phone**
1. Gallery about 45vh, title, "by Agency · Verified Provider".
2. Chips: duration, pickup, free cancellation until 24h.
3. Price block: "EGP 1,200 per person", "+ EGP 200 on site", next date with seats in neutral ink.
4. Sticky bar: price (or the live total once chosen) and one button.
   - No date chosen: "Check availability" opens a bottom sheet.
   - Sheet: date list with seats per date, travelers steppers, live total with the on-site fees, one
     "Reserve" button, the 10 minute hold line. Turnstile runs inside the sheet.
5. Content below: itinerary, included, extra costs, pickup, cancellation, about the agency, photos.

**Trip page, desktop**: the sticky right card is the widget: date, travelers, total, Reserve.

**Checkout**: a step line "1 Date · 2 Details · 3 Pay"; the summary open at the top (trip, date,
travelers, pay now, pay on the day); fields with inline validation; nationality with common choices
first; one Pay button plus the sticky one only if they are the same action.

**Booking page**: confirmed, then "What happens next", then details.

**Home**: hero with search (70vh max), featured trips, destinations grid, one "How booking works",
agencies, support, footer.

**Listing**: compact hero, search, destination chips that filter in place, Filters with duration and
price applied on change, result count, cards.

Every item uses existing data and rules: no invented urgency, ratings or figures; prices and seats
stay server side.

## 7. Research checklist (what the evidence says)

| Area | Guideline | Source | Leal today |
|---|---|---|---|
| Home | Booking search is the main content | Baymard travel | Search yes, but trips start on screen 4 |
| Listing | Price, photo and duration on every card | Baymard tours | Yes (photos missing locally) |
| Listing | 5 to 10 tour specific filters; duration filters help | Baymard travel | Duration and price, hidden behind a button |
| Trip page | Price, duration, start time, meeting point, restrictions, description, cancellation | Baymard tours | All present |
| Trip page | A map of the meeting point (57% of sites lack one) | Baymard travel | No map (pickup area as text) |
| Dates | Show availability at a glance; calendars often get in the way | Baymard tours | Date chips with seats: good |
| Dates | Disable unavailable dates; spell out months | NN/g date input | Yes |
| Product | Clear options, availability, a clear add action with feedback | NN/g product pages | Action unclear (F1, F2) |
| Checkout | About 8 fields; mark required and optional | Baymard checkout | About 5 + one per traveler: good |
| Checkout | Inline, adaptive errors that clear when fixed | Baymard, NN/g | Errors stay (F7) |
| Costs | Show all costs before personal details | NN/g trust, Baymard (40% leave over extra costs) | Disclosed, not prominent (F9) |
| Trust | Real contact, third-party presence, no gated value | NN/g trust | Support "coming soon" (F10) |
| Urgency | No fake scarcity | Rule 2 | Real counts, alarm styling (F16) |

## 8. Tools: skills, plugins, MCPs

| Tool | What it is | Fit | Risk | Advice |
|---|---|---|---|---|
| **Design** plugin (Anthropic, knowledge-work-plugins) | `/critique`, `/accessibility`, `/ux-copy`, `/user-research`, `/research-synthesis`, `/design-system`, `/handoff` | Best fit: critique, UX copy, research synthesis | Markdown skills; optional connectors (Figma, Notion...) | **Install** (Anthropic Directory). Leave connectors off |
| **Impeccable** (Paul Bakaus, Apache-2.0) | 24 commands incl. `critique` (heuristic scoring), `audit`, `harden`, `polish`; 62 detector rules | Strongest critique and hardening skill in public tests | npx CLI, downloads an engine binary on first use, hooks outside model approval, telemetry on by default | **Do not install as is**. Vendor its markdown references only, after a line-by-line review, like the Resend and Supabase skills |
| **Web Interface Guidelines** (Vercel Labs, MIT) | One rules list: forms, focus, hit targets, motion, content | Pre-ship check for checkout forms | Static markdown (repo has an install script, not needed) | **Vendor** the rules file as a reference |
| frontend-design (Anthropic) | Aesthetic direction for new UI | Visual direction, not flows | None seen | Optional; spec 0013 already uses its guardrails |
| UI UX Pro Max (MIT) | 194 rules, 80 styles, booking and e-commerce rule sets | Design system generation | Python scripts, a CLI that writes into the project | Skip: overlaps our tokens |
| UI Design Review (UXKIN, community) | Review, polish, compare with real products via the UXKIN MCP | Competitor comparison | Remote MCP sends screens out | Optional, owner decision |
| Playwright MCP | Browser automation | Already covered by the built-in browser and `test:e2e` | | Skip |
| **PostHog** (already connected) | Funnels and session replay | Real evidence once S9 is done: `trip_viewed` → `checkout_started` → `payment_*` | Writes only on owner request | **Use** for the funnel after launch |

Workflow, in order: walkthrough and heuristics (this file) → 5 person test (section 9) → spec with
the Design plugin's `/critique` and `/ux-copy` on the new screens → build → the same test again →
PostHog funnel after launch.

## 9. Validation plan: 5 person test

Nielsen's rule of thumb: five users find most usability problems in a flow. Run it on the current
build first (baseline), then on the fixed build.

**Setup**: their own phone, the local or preview build, think aloud, screen recorded, 20 minutes. Do
not help; note where they hesitate, mis-tap or ask.

**Tasks**
1. "You are in Hurghada next week with a friend. Find a boat trip for both of you." (search, listing)
2. "How much will it cost in total, including anything paid on the day?" (price clarity)
3. "Book it for Monday." (date, travelers, reserve, checkout)
4. "What happens if you cannot make it?" (cancellation)
5. "You booked. Where do you meet, and how would you contact someone?" (confirmation, support)

**Measure**: task success, time to reserve, wrong taps on Reserve, errors in checkout, a 1 to 5
"how sure are you this is booked" rating.

**Ask the friend now**: where exactly they got stuck. If it matches F1, F2 or F7, those go first.

## 10. Decisions for the owner

1. **Direction**: keep the Travelio look and switch the layouts to marketplace patterns
   (recommended), or keep the exact match and fix only the booking bugs, or return to the Klook-based
   layouts.
2. **Order**: booking path first (trip page widget, sticky bar, checkout errors, booking page next
   steps), then home and listing, then consistency.
3. **Support**: set the WhatsApp number before any outside test, or hide the support blocks.
4. **Tools**: install the Design plugin; vendor Web Interface Guidelines; Impeccable only as
   reviewed markdown.

## Sources

- Baymard, 1,700 hours testing tour and experience sites: https://baymard.com/blog/tours-and-experiences-launch
- Baymard, travel site UX best practices: https://baymard.com/blog/travel-site-ux-best-practices
- Baymard, tours and experiences research: https://baymard.com/research/travel-tours-experience-booking
- Baymard, cart abandonment (2026): https://baymard.com/lists/cart-abandonment-rate
- Baymard, current state of checkout UX: https://baymard.com/research-articles/current-state-of-checkout-ux
- Baymard, checkout form fields: https://baymard.com/blog/checkout-flow-average-form-fields
- NN/g, 10 usability heuristics: https://www.nngroup.com/articles/ten-usability-heuristics/
- NN/g, ecommerce product pages: https://www.nngroup.com/articles/ecommerce-product-pages/
- NN/g, date input: https://www.nngroup.com/articles/date-input/
- NN/g, web form design: https://www.nngroup.com/articles/web-form-design/
- NN/g, trustworthy design: https://www.nngroup.com/articles/trustworthy-design/
- Impeccable: https://github.com/pbakaus/impeccable
- UI UX Pro Max: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- Web Interface Guidelines: https://github.com/vercel-labs/web-interface-guidelines
- Anthropic Design plugin: https://github.com/anthropics/knowledge-work-plugins/tree/main/design
- Skill comparisons: https://www.subframe.com/tips/best-claude-code-skills-for-ui-design,
  https://uiarchives.com/blog/best-agent-skills-for-ui-design
- Klook captures (owner, 2026-09-26): `docs/design/`
