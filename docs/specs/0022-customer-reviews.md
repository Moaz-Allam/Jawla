# 0022. Customer reviews of trips and agencies

**Date**: 2026-12-11
**Status**: In Progress (owner request and decisions 2026-12-11; accepted by the owner 2026-12-11)
**Branch**: `feat/customer-reviews`
**Position**: 17 (brief P2 "Reviews", §5 "Rating later if available", §7 "Reviews later")

## Summary

The owner asked (2026-12-11): "create with me another spec for customer reviews and comments on trips
and agencies".

Travellers whose trip has happened rate it from 1 to 5 stars and write a comment:

- **Where reviews show:** on the trip page; they also count toward the agency's rating on its profile.
- **Who writes:** only a booking that really happened (`COMPLETED`, which the operations job sets 24
  hours after departure) can be reviewed, once. Every review is from a real trip (rule 2: nothing
  sold is invented).
- **Moderation:** reviews show at once. An admin can hide one that breaks the rules, never for being
  negative.
- **Agency replies:** the agency can reply once, publicly, under each review.
- **Ratings everywhere:** the average and the count also show on trip cards, in the comparison table,
  and to Google, as stars in search results.

## Owner decisions (2026-12-11)

1. **Who reviews**:
   - a traveller with a `COMPLETED` booking, from the booking page however it opens: the booking
     link from the emails, the browser that booked, or My bookings signed in with the booking's
     email;
   - one review per booking.
   - The booking link can be forwarded, so whoever holds it can write the review: accepted (a
     forward almost always goes to a fellow traveller).
2. **What a review is**: 1 to 5 stars and a written comment, one per booking. It shows on the trip
   page and counts toward the agency's rating.
3. **Moderation**: published at once; an admin can hide a review (and restore it), audit-logged with a
   reason.
4. **Comments** means one public agency reply per review, written from the portal.
5. **Name shown**: the lead traveller's first name and last initial ("Mona A."), with the trip month
   and "Verified booking".
6. **Asking for reviews**: one "How was your trip?" email after the trip, with the booking link.
7. **Ratings shown** on the trip page and the agency page, and also on trip cards, in the comparison
   table, and as Google search stars (`aggregateRating` on trip pages).
8. **Editing**: the access that wrote a review can edit or delete it for 30 days, then it is final.

## Rules this changes (owner decisions above)

- **Rule 9** (`context/project-overview.md` §4, `AGENTS.md`):
  - Today: "the link token and the account only view, and ask to cancel".
  - Becomes: "only view, ask to cancel, and write, edit, or delete the one review of a completed
    booking". The checkout cookie gets the same review rights, as in spec 0019.
  - Failed token checks stay rate limited.
- **SEO rule** (`AGENTS.md` skills table, `architecture.md` Search visibility, `docs/seo-plan.md`):
  - Today: "no `review` or `aggregateRating` markup until real reviews exist".
  - Becomes: trip pages carry `aggregateRating` from published reviews only.
  - Unchanged: still no markup on agency or Organization nodes, and still no FAQ or HowTo markup.

## Decisions made in this spec (owner may change them)

- **Comment length**: 10 to 1000 characters, required. Plain text only: no hidden characters (the
  existing `private.has_hidden_characters`), trimmed.
- **No contact details in reviews or replies**:
  - Text with a link (`http`, `www.`, or a domain such as `name.com`), an email address, or 8 or
    more digits in a row (Western or Arabic Indic, spaces and dashes ignored) is refused with
    "Please leave out links, emails, and phone numbers."
  - Because reviews show at once, this keeps spam and personal data off the page before an admin
    ever looks (rule 3).
- **Review window**: a review can be written until 90 days after departure
  (`platform.reviews.windowDays`). The edit and delete window is 30 days from the first posting
  (`platform.reviews.editDays`).
  - A deleted review can be written again while the 90 days last.
  - A review an admin hid cannot be edited, deleted, or replaced by the traveller. The booking page
    says Leal removed it, and why.
- **Reviews switch**:
  - A site setting, `reviews_enabled`, is off by default. The admin turns it on in Settings
    (audited).
  - While it is off, nothing is written, shown, or emailed, and no markup goes out.
  - Why: today XPay is in test mode and the showcase trips are bookable, so any review now would come
    from test bookings and be public on production.
  - `docs/launch-checklist.md` gains a step: turn reviews on after the G3 wipe.
- **Average shown from the first review**, always with the count:
  - Format: "★ 4.7 (3)", or "4.7 out of 5 · 3 reviews". The average is rounded to one decimal.
  - With no review, cards and the comparison show nothing and "No reviews yet" respectively.
  - The trip page says "No reviews yet. Only travellers who booked this trip on Leal can review it."
  - No threshold, no star distribution chart, no sorting by rating (the pilot volume is small; rule
    2: factual, never "best").
- **Language**: every review shows on both language versions, in the language it was written in
  (`lang` set to the booking's locale, `dir="auto"`). There is no translation.
- **The name** is computed once, when the review is written:
  - From traveller 1's full name: the first word, then the first letter of the last word and a dot.
  - A one word name shows as it is.
  - It is stored as `reviewer_name`.
  - When an admin erases the booking's details (`details_erased_at`), the name is cleared and the
    review shows "Verified traveller". The review itself stays.
- **Agency reply**:
  - 1 to 1000 characters, with the same text rules.
  - The agency can edit or delete it at any time (audited); it shows at once, and an admin can hide
    and restore it.
  - The reply stays when the traveller edits the review; both show their dates.
- **Notifications**:
  - An ops alert email per new review: reason `review_posted`, the stars, the reference, and the
    admin link, but no review text and no name. Since reviews show at once, the team sees each one
    the same day. Idempotency key `<review id>:review_posted`.
  - Agencies get no email: the portal dashboard shows "Reviews without your reply: N".
- **Review request email**:
  - One per booking, in the booking's language, when the booking is `COMPLETED`, while reviews are
    on and the 90 days last.
  - Sent by a new cron route, `/api/cron/review-requests`, which pg_cron calls hourly at minute 40
    with the existing `CRON_SECRET` bearer. The URL is derived from the Vault secret `reconcile_url`
    (same origin, other path), so there is no new owner step.
  - Marked on the booking (`review_request_sent_at`), so it is never sent twice; idempotency key
    `<booking id>:review_request`.
  - Not sent when the booking already has a review, or its details were erased.
  - Resend: one send per completed booking, inside the free plan's 100 a day at pilot volume.
- **Analytics**:
  - Server events `review_posted` (stars, via, locale), `review_edited`, `review_deleted`,
    `review_hidden`, and `review_reply_posted`.
  - No text, name, reference, or user id in any event.
  - The trip page's existing `trip_viewed` is unchanged.
- **Audit (rule 7)**: these are logged with who, when, and the old and new rating and status:
  - `review.created`, `review.edited`, `review.deleted`;
  - `review.hidden`, `review.restored`, each with the admin's reason;
  - `review_reply.saved`, `review_reply.deleted`, `review_reply.hidden`, `review_reply.restored`;
  - `site_settings.reviews_enabled`.
  - Never the review or reply text: it is public while shown, and may hold what an admin hid.

## Acceptance criteria

### Data

- **AC-1 (migration `customer_reviews`)**: table `public.reviews`:
  - Columns:
    - `id`;
    - `booking_id`, unique, referencing bookings, on delete cascade;
    - `trip_id`, `agency_id`, copied from the booking;
    - `trip_month` (first day of the departure month, Egypt time);
    - `rating` (1 to 5);
    - `comment` (the rules above);
    - `reviewer_name` (nullable);
    - `locale`;
    - `via` (`link`, `browser`, or `account`) and `user_id` when signed in;
    - `status` (`PUBLISHED` or `HIDDEN`), with `hidden_reason`, `hidden_at`, and `hidden_by`;
    - `created_at`, `edited_at`.
  - Access:
    - RLS on, and nobody writes directly.
    - anon and authenticated may read only `id`, `trip_id`, `agency_id`, `trip_month`, `rating`,
      `comment`, `reviewer_name`, `locale`, `created_at`, and `edited_at` of `PUBLISHED` rows (column
      grants plus a policy), and only while `reviews_enabled` is on.
    - Admins read everything.
    - An agency login reads its own agency's `PUBLISHED` rows through the same public columns
      (rule 3: nothing more than the public sees).
  - Also: table `public.review_replies` (`review_id` primary key, cascading with the review;
    `agency_id`; `body`; `status`, `hidden_reason`, `hidden_at`, `hidden_by`; `created_at`,
    `edited_at`), with the same read rules.
  - Also: `bookings.review_request_sent_at` and `site_settings.reviews_enabled` (default false).
- **AC-2 (writers, all security definer, `search_path = ''`)**:
  - Traveller writers, service role only:
    - `api.save_review_by_token(booking id, via, rating, comment)`: the server has checked the link
      (`link`) or the checkout cookie (`browser`).
    - `api.save_review_by_account(user id, reference, rating, comment)`: the function checks again
      that the user's proved email is the booking's lead email, as `api.request_cancellation_by_account`
      does.
    - Each creates the review, or edits it within the edit window.
    - Each refuses, with these codes:
      - `reviews_off`;
      - the booking is not `COMPLETED` (`booking_not_reviewable`);
      - past the window (`review_window_closed`);
      - editing past the edit window (`review_final`);
      - the review is hidden (`review_hidden`);
      - bad text (`invalid_comment`, `contact_details`);
      - a rating outside 1 to 5.
  - `api.delete_review_by_token` and `api.delete_review_by_account`: within the edit window, and not
    when hidden.
  - Agency writers, agency logins of the review's agency, published reviews only:
    `api.save_review_reply(review id, body)` and `api.delete_review_reply(review id)`.
  - Admin writers, admins only, with a reason of 1 to 300 characters to hide:
    `api.admin_hide_review(id, reason)`, `api.admin_restore_review(id)`,
    `api.admin_hide_review_reply(id, reason)`, `api.admin_restore_review_reply(id)`.
  - Every writer audits in the same transaction (rule 7).
  - A trigger on bookings clears `reviewer_name` when `details_erased_at` is set.
- **AC-3 (ratings)**:
  - `api.trip_ratings(trip ids)` and `api.agency_ratings(agency ids)` return the average (numeric,
    one decimal) and the count of published reviews.
  - Both are security invoker, so the read rules apply, and both return nothing while reviews are
    off.
  - The agency's rating counts every published review of its trips, hidden trips included (they were
    real trips). Its review list shows a hidden trip's title without a link.

### Travellers

- **AC-4 (the booking page)**: a `COMPLETED` booking, opened by any of the three ways, inside the
  window, shows a "Review your trip" card:
  - five stars (a radio group, keyboard and screen reader friendly, mirrored in Arabic);
  - the comment box;
  - the note "Your first name and last initial, the month you travelled, and your review will be
    public on the trip page."
  - The server action checks access again exactly as the page does (failed token checks counted,
    rule 9), then calls the matching writer.
  - The card's states:
    - after posting, the review as it shows publicly, with Edit and Delete until the edit window
      ends, then "Your review";
    - when hidden: "Leal removed your review: <reason>";
    - past the window with no review: nothing.
  - My bookings marks completed rows without a review "Review your trip", with a link to the booking
    page.
- **AC-5 (the request email)**:
  - The review request email ("How was <trip title>?"): one button "Review your trip" to the booking
    link, opening at the review card.
  - A line saying it is the only such email.
  - The footer as other booking emails.
  - English or Arabic; every value escaped (rule 11).

### Public pages

- **AC-6 (trip page)**:
  - A "Reviews" section below the details: the average and count, then the published reviews,
    newest first, 10 at a time with "Show more reviews".
  - Each review shows:
    - the stars (with a text equivalent such as "5 out of 5");
    - the name, or "Verified traveller";
    - "Verified booking · Travelled <month year>";
    - the comment;
    - "Edited" when edited;
    - the agency's reply under it ("Reply from <agency>", its date).
  - With none: the "No reviews yet" line above.
  - All text escaped, comments and replies keeping their line breaks.
- **AC-7 (agency page)**: the agency's average and count near its name, and its 6 newest published
  reviews with each trip's title (a link while the trip is visible), plus "Show more reviews".
- **AC-8 (cards and comparison)**:
  - Trip cards show "★ 4.7 (3)" when the trip has a published review, in one line and never wrapping
    the price.
  - The comparison table has a "Rating" row ("4.7 out of 5 · 3 reviews", or "No reviews yet"), with
    no highlight, and it is never used to rank (rule 2).
- **AC-9 (search)**:
  - Trip pages with an offer (Product + TouristTrip) carry `aggregateRating` (`ratingValue`,
    `reviewCount`, `bestRating` 5, `worstRating` 1) only when they have a published review and
    reviews are on.
  - No `review` nodes, no agency markup.
  - The numbers equal the page's.

### Agencies and admins

- **AC-10 (portal)**:
  - A "Reviews" page lists the agency's published reviews, newest first, with "Reply" (or the reply
    with Edit and Delete).
  - The dashboard shows "Reviews without your reply: N" linking there.
  - Agencies cannot hide, edit, or answer a hidden review.
- **AC-11 (admin)**:
  - A "Reviews" page in the admin navigation lists all reviews, newest first. Filters: all,
    published, hidden, with a reply.
  - Each row shows the stars, comment, name, trip, agency, the booking reference (link), how it was
    written (with a caution for `link`, which a forwarded link can write), and the reply.
  - Hide asks for the reason; Restore.
  - The booking page shows its review.
  - Settings has the "Reviews" switch.

### Housekeeping

- **AC-12**:
  - `scripts/g3/` counts and wipes `reviews` and `review_replies` with bookings, and
    `scripts/showcase/run.mjs` erases them on showcase bookings.
  - The showcase never seeds a review (rule 2).
  - `docs/launch-checklist.md` adds the switch step.
  - Terms and Privacy gain a short reviews paragraph: what is public, the rules, that Leal may hide
    reviews that break them but never for being negative. The owner approves the wording before the
    merge.

## Build notes (2026-12-11)

These differ from the text above. They were decided while building, and the behaviour the owner
chose is the same:

- **Reads and writes go only through `api` functions** (security definer, `search_path = ''`).
  - The three tables have RLS on and no grants at all, in place of column grants and policies
    (AC-1).
  - The public read functions check the switch and `PUBLISHED` themselves, in place of security
    invoker (AC-3).
  - Why: one door, and the switch cannot be missed by a direct table read.
- **Review requests are recorded in `public.review_requests`**, not in `bookings.review_request_sent_at`.
  - Why: the bookings guard locks booking columns, and that guard stays untouched.
- **No erase trigger** (AC-2):
  - Booking details are erased only for abandoned holds, never for a `COMPLETED` booking, so a review
    never loses its name that way.
  - "Verified traveller" still shows for a review without a name.
- **The windows (90 and 30 days) live in the database** (`private.review_write_window()`,
  `private.review_edit_window()`), not in `platform.reviews`.
  - Why: the database decides them.
- **The name rule is computed in SQL** (`private.reviewer_name`) when the review is written.
- **Who may edit or delete** (owner decision 8, as built): any way that opens the booking page (the
  link, the checkout cookie, or the account) may edit or delete within the 30 days. The review keeps
  how it was first written (`via`), and the audit records how each edit came.
- **The agency ratings function is `api.ratings_of_agencies`, and its reviews function is
  `api.reviews_of_agency`.**
  - Why: `agency_*` names are reserved for the portal's agency only functions (pgTAP `070`).
- **The switch is audited as `site_settings.updated`**, with `reviews_enabled` old and new, by the
  existing settings audit trigger.
- **The switch lives on the admin Reviews page** (AC-11). There is no separate Settings page in
  Admin, so the switch sits with what it controls.
- **Agency replies accept 1 to 1000 characters**, with the same text rules as reviews.

## Terms and Privacy wording (AC-12; approved by the owner 2026-12-11)

In `src/content/legal/` since 2026-12-11, word for word, the lead word in bold: the Terms paragraph
at the end of §29 "Reviews and user content", the Privacy paragraph at the end of §11, after the
cancellation requests paragraph (as specs 0012 and 0019 did). The version lines are unchanged, as
in spec 0019.

**Terms, a new "Reviews" paragraph:**

- English: "Reviews. After a completed trip booked on Leal, the traveller, or anyone with the
  booking's link or access to the account it was booked with, may post one review with 1 to 5 stars
  and a comment. Reviews show at once on the trip page with the traveller's first name, last
  initial, and month of travel, and count toward the agency's rating. A review must be about the
  trip and must not contain contact details, links, abuse, or other people's private information.
  Leal may hide a review, or an agency's reply, that breaks these rules, and tells its writer why;
  Leal never hides a review for being negative. A review can be edited or deleted for 30 days after
  it is posted. Each agency may post one public reply to each review."
- Arabic: "التقييمات. بعد انتهاء رحلة محجوزة عبر Leal، يمكن للمسافر، أو لمن لديه رابط الحجز أو
  إمكانية الدخول إلى الحساب الذي حُجزت به الرحلة، نشر تقييم واحد من نجمة إلى 5 نجوم مع تعليق. تظهر
  التقييمات فورًا في صفحة الرحلة مع الاسم الأول للمسافر والحرف الأول من اسم عائلته وشهر السفر،
  وتُحتسب ضمن تقييم الوكالة. يجب أن يتعلق التقييم بالرحلة وألا يحتوي على بيانات تواصل أو روابط أو
  إساءة أو معلومات خاصة بأشخاص آخرين. يجوز لـ Leal إخفاء تقييم أو رد وكالة يخالف هذه القواعد مع
  إبلاغ كاتبه بالسبب، ولا تخفي Leal أي تقييم لكونه سلبيًا. يمكن تعديل التقييم أو حذفه خلال 30 يومًا
  من نشره. ويجوز لكل وكالة نشر رد علني واحد على كل تقييم."

**Privacy, a new "Reviews" paragraph:**

- English: "Reviews. If you post a review, your first name and last initial, the month you
  travelled, your stars, and your comment are public on the trip page and the agency's page. We keep
  which booking it belongs to and how it was posted; only Leal's admins see that. Agencies see the
  same public review and nothing more about you. You can delete your review for 30 days after
  posting it; after that, ask us and we will hide it."
- Arabic: "التقييمات. إذا نشرت تقييمًا، فإن اسمك الأول والحرف الأول من اسم عائلتك وشهر سفرك وعدد
  النجوم وتعليقك تظهر للجميع في صفحة الرحلة وصفحة الوكالة. ونحتفظ بالحجز الذي يخصه التقييم وطريقة
  نشره، ولا يطّلع على ذلك إلا مشرفو Leal. ولا ترى الوكالات سوى التقييم العلني نفسه دون أي معلومات
  أخرى عنك. يمكنك حذف تقييمك خلال 30 يومًا من نشره، وبعد ذلك يمكنك أن تطلب منا إخفاءه."
- The last sentence is a promise. Hiding is the only removal admins have, so it says "hide".

## Out of scope

- Photos in reviews, helpful votes, sorting or filtering reviews, a star distribution chart.
- Reviews of an agency apart from a trip, and reviews without a completed booking.
- Agencies reporting a review (they use support), and open comment threads.
- Translating reviews, and `review` nodes in structured data.
- Separate trip and agency scores.

## Tests

- pgTAP, `170_customer_reviews`:
  - privileges, and every refusal code;
  - the windows (with a fixed `now()`), one per booking, hidden rules;
  - an agency replying only to its own published reviews; admin only hiding;
  - audit rows without text;
  - the erase trigger;
  - the switch hiding everything from anon;
  - the rating functions excluding hidden reviews.
- `005_api_functions` lists the new functions.
- Unit:
  - the name rule (Arabic and one word names);
  - the contact details check (Western and Arabic Indic digits, links, emails);
  - the actions' access checks;
  - the request email (escaping, both languages);
  - the cron route (bearer, once only);
  - the JSON-LD only with reviews.
- E2E (390px):
  - a booking completed through the e2e database helper, then:
    - reviewed from the booking link, edited, shown on the trip page, card, comparison, and agency
      page with the right average;
    - the agency replies;
    - the admin hides it, and the rating and markup update;
  - an Arabic review from My bookings;
  - the request email sent once;
  - with the switch off, no card and no section.

## Tasks (in order)

1. pgTAP first (tests-first list: RLS, state rules, audit), then the migration, `db:types`.
2. Data layer and rules: name, text checks, ratings, config.
3. Server actions (traveller, agency, admin) and the cron route with its pg_cron job.
4. UI: stars (display and input, new registry entries), booking page card, My bookings mark, trip
   page section, agency page block, card line, comparison row, portal page and dashboard line,
   admin page and settings switch; messages in English and Arabic.
5. Emails (request, ops alert), JSON-LD, analytics.
6. Scripts, legal paragraphs (owner wording), launch checklist, docs (architecture, registry, rule
   9, SEO rule, tracker).
7. Fresh slice and security reviews, CI, then the owner's merge.
