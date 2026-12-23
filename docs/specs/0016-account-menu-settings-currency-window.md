# 0016. Customer account menu, Settings page, and currency window

**Date**: 2026-12-06
**Status**: Accepted (merged 2026-12-06, PR #34; owner design request 2026-12-06; decisions below answered by the owner the same day; "Build it as written", before G3 and launch)
**Reviews**: fresh slice and security reviews 2026-12-06 (`docs/reviews/2026-12-06-0016-slice-review.md`, `docs/reviews/2026-12-06-0016-security-review.md`); fixes folded into AC-1, AC-3, AC-9, AC-12, AC-13, AC-14

> Amended by [spec 0029](0029-saved-cards-and-password-sign-in.md) (2026-12-23): Settings has a Password section, and Saved cards while they are switched on.

## Summary

Design changes the owner asked for after position 14 (tourist accounts, spec 0012) went live:

1. The header's "Find a trip" pill becomes **Sign in**. Sign in has its own page, `/sign-in`. After
   sign in, the pill becomes a **profile icon** that opens a menu: the email, My bookings, Match
   (people who match your vibe; greyed out, "Soon"), Settings, and Sign out.
2. A **Settings** page at `/account`. It shows the email and the email language, keeps the display
   currency on the account, signs out everywhere, and deletes the account.
3. **My bookings** loses its "Signed in as" card. Sign out moves to the menu.
4. The **currency picker** becomes a large window: full height and width with a margin, a grid of
   currency cards (name and code), and **31 currencies** instead of 3.

These go beyond the brief (§40 scope rule), and the owner asked for them. This spec changes spec 0012
AC-12 and AC-13 (where sign in and sign out live), spec 0005 AC-20 (the picker, its currencies, and
working without JavaScript), and the audit log's actor roles.

## Owner decisions (2026-12-06)

| Question | Answer |
|---|---|
| Settings, first version | Email and email language; saved currency; sign out everywhere; delete account |
| Number of currencies | About 30, for Egypt's visitor markets and the Gulf, with a Popular row first |
| Window contents | Currency only. The English/Arabic switch stays a one-tap button in the header |
| Email in the menu | Yes, a small line at the top of the menu |
| Match | "People who match your vibe" (a later feature; only its menu item now). Arabic label «توافق», line «أشخاص على نفس موجتك» |
| Spec | Build it as written |
| Order | Before G3 and launch |

## Decisions made in this spec (owner may change them)

- **Sign in and sign up are one flow.** A code by email creates the account on first use (spec 0012).
  So there is one button, "Sign in", and one page, "Sign in or create an account".
- **The separate My bookings ticket link leaves the header.** My bookings is in the menu, and a signed
  out visitor gets it through Sign in. The confirmation email's My bookings link still works: it
  leads to sign in, then back to My bookings.
- **"Find a trip" leaves the header.** Trips stay one tap away through search (the search icon and
  field go to `/trips`) and the home page.
- **Email language means sign in emails.** Booking emails keep the language the booking was made in,
  because they belong to the booking, not the account.
- **The currency window needs JavaScript** (a native `<dialog>`, like the trip page's booking sheet).
  Spec 0005 AC-20's "works without JavaScript" no longer holds for the picker. Checkout already needs
  JavaScript (Turnstile).
- **Deleting an account keeps the bookings.** They belong to the booking records and their emails. A
  new account with the same email later sees them again, since My bookings matches by the proved email.

## Acceptance criteria

### Header and sign in

- **AC-1**: On every public page with the site header (`variant="site"`), the "Find a trip" pill and
  the My bookings ticket link are gone. In their place is the account control:
  - **Signed out:** a "Sign in" pill (primary, like the old Find a trip) from 640px. Below 640px it
    is a person icon with the accessible name "Sign in". It links to `/sign-in?next=<current path and
    query>`, without the keys that carry a credential (`token`, `access_token`, `refresh_token`,
    `code`), and with no `next` on either sign in page (`/sign-in`, `/bookings/sign-in`).
  - **Tourist session** (spec 0012 claims): a round profile button with a person icon, accessible
    name "Account menu", that opens the AC-2 menu.
  - **Any other session** (staff in practice: public sign up is off): a "Staff area" pill linking to
    `/staff`, which routes or refuses it. The header decides from the session's signed claims only,
    with no database read on every page. It never signs staff out.
  The checkout header (`variant="checkout"`) is unchanged: logo and language only.
- **AC-2**: The account menu opens below the button, aligned to the inline end, and holds in order:
  1. The account's email: small, muted, one line with an ellipsis, `data-ph-mask`. It is not a link.
  2. **My bookings**, a link to `/bookings`.
  3. **Match**, with the line "People who match your vibe" and a "Soon" badge. It is not a link and
     cannot be activated (`aria-disabled`).
  4. **Settings**, a link to `/account`.
  5. A divider, then **Sign out**, a form button that runs `signOutTourist` and returns to the page
     it was pressed on (`returnTo`, same-site only), or home from My bookings, a booking page, or
     Settings, which need the session.

  It uses the native `popover` attribute (opens and closes without JavaScript; Escape and a click
  outside close it). The button has `aria-expanded`. In Arabic it mirrors.
- **AC-3**: `/sign-in` shows the heading "Sign in or create an account", a line "We'll email you a
  code. No password needed.", the spec 0012 code form (Turnstile, limits, global cap, and padded
  answer unchanged), and a privacy line, new wording approved by the owner 2026-12-06: "We use your email only
  to sign you in and show your bookings. Privacy policy" (Arabic «نستخدم بريدك الإلكتروني فقط لتسجيل
  دخولك وعرض حجوزاتك. سياسة الخصوصية»).
  - After a successful code, the visitor goes to `next` when it is a safe same-site path (the
    `safeReturnPath` rule, a single leading `/`, as `safeNextPath`, which keeps every parameter), other
    than a sign in page (with or without a trailing slash); otherwise to `/bookings` in the page's
    language.
  - A tourist who is already signed in is sent to `next` at once. A staff session is sent to `/staff`.
    A tourist session the database no longer counts (blocked, or never confirmed) sees the form and
    a Sign out button.
  - The page is `noindex`. It sends no `next` value to analytics: `next` joins the parameters
    stripped from every address PostHog and Sentry record (it can carry another page's search text).
  - The emailed link still lands on My bookings: the link carries only its token.
- **AC-4**: `/bookings` for a visitor who is not signed in (or a tourist the database no longer
  counts) redirects to `/sign-in?next=/bookings`. Signed in, it shows the heading, the WhatsApp
  support link, and the list, with no "Signed in as" card, no Sign out button, and no email: the empty
  list says "Bookings made with the email you signed in with show up here." Everything else in spec
  0012 AC-7 and AC-8 is unchanged.

### Settings (`/account`)

- **AC-5**: Not signed in → redirect to `/sign-in?next=/account`. Staff session → `/staff`. Tourist
  session → the page, `noindex`, with these sections:
  - **Email**: the account email, read only, with "Your bookings are matched to this email, so it
    can't be changed."
  - **Email language**: English or العربية, with Save. It is stored as `user_metadata.locale`, through
    the tourist's own session (no secret key), and read back from Supabase Auth (the token's copy can
    be an hour old). Sign in emails to this account use it (AC-6).
  - **Currency**: the display currency's name and code (the one the account saved becomes this
    browser's at sign in) and a "Change" button that opens the AC-10 window.
  - **Sign out everywhere** (AC-8).
  - **Delete account** (AC-9).
- **AC-6**: The sign in email for an existing tourist uses the account's `user_metadata.locale` (read
  from the user `generateLink` returns). A new account takes the page's language as its first value,
  as today. A missing or invalid value counts as the page's language. The "Send code" answer and its
  timing do not change.
- **AC-7 (saved currency)**:
  - When a tourist session picks a currency in the window, `setDisplayCurrency` also stores the code in
    `user_metadata.currency` through their own session. A failure to store it never blocks the cookie.
  - Right after sign in (`confirmTouristSession`), a valid saved code is set as the currency cookie, so
    it follows the account to a new browser.
  - A value outside the configured list is ignored, as for the cookie.
- **AC-8**: "Sign out everywhere" asks for confirmation, then calls Supabase Auth sign out with scope
  `global` from the tourist's own session, and goes to `/sign-in` with the notice "You're signed out
  on all devices." (the home page has no place for a notice, and sign in is where the visitor goes
  next).
  - Every refresh token of the account stops working at once. Other devices keep their current access
    token until it expires (the project's JWT expiry, 1 hour), and the page says "within an hour".
  - It never touches a staff session: staff never reach this page.
- **AC-9 (delete account)**: "Delete account" opens a confirmation dialog saying:
  - the account is removed for good;
  - bookings are not deleted, and the link in each booking email still opens its booking;
  - signing in again later with the same email creates a new account that shows those bookings.

  "Delete my account" calls `api.delete_my_account()` with the tourist's own session. In one
  transaction it:
  - refuses any caller `private.tourist_email()` does not count (`not_allowed`): no stored tourist
    mark, a staff row, banned, unconfirmed, or a token whose user is gone. A banned tourist therefore
    cannot delete the account and sign up again clean; the app sends a refused tourist to `/sign-in`;
  - writes an audit entry: `actor_role` `tourist`, actor the user id, action `tourist.account_deleted`,
    entity `tourist`/the user id, no email;
  - deletes the caller's `auth.users` row (sessions and refresh tokens go with it);
  - deletes Supabase Auth's own log rows of the account (`auth.audit_log_entries`, which name it by
    email and network address and have no foreign key), so no sign in records stay. Best effort: if
    the migration role may not delete them, the account still goes, the function returns `false`, and
    the app raises a warning.

  The app then clears this browser's auth cookies (itself, if Supabase's local sign out fails) and goes to `/sign-in` with the notice "Your
  account was deleted." Bookings, payments, and booking tokens are untouched. The privacy page's
  account paragraph (EN and AR) now says the account keeps the email language and the chosen currency,
  and that it can be deleted in Settings.

### Currency window

- **AC-10**: The header's currency button shows the chosen code, as today, with the accessible name
  "Currency: USD. Change". It opens a modal `<dialog>`:
  - **Size:** the full viewport minus a margin of 12px below 640px, 24px from 640px, and 40px from
    1280px. Rounded corners and a backdrop.
  - **Behaviour:** Escape, the ✕ button, or a click on the backdrop close it. Focus starts on the
    chosen currency and returns to the button. The page does not scroll behind it.
  - **Top:** the title "Choose a currency" and the ✕ close button (accessible name "Close"). Below
    them, a **Popular** section (EGP, USD, EUR, GBP, SAR, AED), then **All currencies** with the rest,
    sorted by name in the page's language (`Intl.Collator`).
  - **Cards:** each currency is a card button with its name (`Intl.DisplayNames` for the page
    language, so no new strings) above its code. Cards sit in a grid: 2 columns below 640px, then as
    many as fit at 11rem or more each. The chosen card has a 2px primary outline and
    `aria-pressed="true"`. Pressing a card submits `setDisplayCurrency`, as today (the `returnTo`
    rules of spec 0005 AC-20 are unchanged).
  - **Footer:** a fixed area with the spec 0005 AC-25 note: you pay in EGP, other currencies are
    estimates, the rates' update date, and the "Rates by Exchange Rate API" credit. It shows the
    AC-23 "temporarily unavailable" notice instead when rates are stale.
  - **Arabic:** the window mirrors and shows Arabic names.
- **AC-11**: The display currencies are EGP plus these 31, in `platform.displayCurrencies`:
  - **Popular:** USD, EUR, GBP, SAR, AED.
  - **The rest:** AUD, BHD, BRL, CAD, CHF, CNY, CZK, DKK, HUF, INR, JOD, JPY, KRW, KWD, KZT, MAD,
    NOK, OMR, PLN, QAR, RON, RUB, SEK, TRY, UAH, ZAR.

  All 31 are in the feed (`open.er-api.com/v6/latest/EGP` had 166 currencies on 2026-12-06). Estimates
  round to a whole unit as today (spec 0005 AC-21). The price filter's limit of 1,000,000 units
  (spec 0005 AC-5) is unchanged; in KRW, that cuts off trips above about 40,000 EGP. Accepted.
- **AC-12**: A migration widens `fx_rates_currency` and `api.apply_fx_rates` to the 31 codes, still all
  or nothing.
  - The first rate bounds become per currency: one tenth to ten times that currency's rate in the
    2026-12-06 feed, listed in the migration. They replace 0.002 to 0.2 units per EGP, which fits only
    USD, EUR, and GBP.
  - The 0.2 to 5 times rule against a stored rate is unchanged.
  - Until the first refresh after the merge (at most an hour), the new currencies show "temporarily
    unavailable". That refresh is applied even though the feed (updated daily) still has the time of
    the stored USD, EUR, and GBP: an answer as new as the stored rates is ignored only once every
    configured currency is stored (slice review). The old and new code may each send one refused refresh while the merge and deploy
    finish, which reports a warning and heals on the next hourly run.

### Data, security, and audit

- **AC-13**: `audit_log_actor_role` gains `tourist`. The admin audit page shows the role as "tourist"
  (lowercase, like the other roles) and filters by the entity "Tourist accounts", which also lists the
  system's purge entries (this also settles tracker Q28 e).
- **AC-14**: `api.delete_my_account()` is `security definer`, owned by the migration role, `search_path`
  empty, and executable by `authenticated` only, not `anon`. It acts only on `auth.uid()` and takes no
  argument. pgTAP shows:
  - a tourist deletes only themselves, with one audit entry;
  - a staff user, a user without the mark, a banned or unconfirmed tourist, a token whose user is
    gone, and `anon` are refused, and nothing changes;
  - the account's Supabase Auth log rows go (the secret key's row about it too), others stay;
  - the tourist's bookings remain;
  - a new account with the same email sees them again.
- **AC-15**: No new secret, environment variable, or service role use. The menu, Settings, and the
  window add no personal data to analytics. The email in the menu is masked in session replay.

## Feature design

| Piece | Where |
|---|---|
| `AccountControl` (server: reads claims) | `src/components/public/account-control.tsx`, used by `PublicHeader` |
| `AccountMenu` (popover) and `HeaderSignIn` (client: they need the current address) | `src/components/public/account-menu.tsx` |
| `/sign-in` page | `src/app/[locale]/(public)/sign-in/page.tsx`, reusing `TouristSignIn` with a `next` prop |
| Sign in address, `next` rule, pages sign out leaves | `src/lib/tourists/paths.ts` |
| `/account` page and its forms | `src/app/[locale]/(public)/account/page.tsx`; actions in `src/lib/tourists/account-actions.ts`; `EmailLanguageForm` in `src/components/tourists/`; `ConfirmDialog` in `src/components/ui/` |
| Saved values on the account | `src/lib/tourists/account.ts` (`savedCurrencyOf`, `accountLocaleOf`, `saveCurrencyOnAccount`, `loadAccountLocale`) |
| Currency cookie, set in one place | `src/lib/fx/cookie.ts` (`setCurrencyCookie`) |
| `CurrencyWindow` (client `<dialog>`, with its card grid) | `src/components/fx/currency-window.tsx`, opened by `CurrencyPicker`, which replaced its `details` panel |
| Currency list and Popular row | `platform.displayCurrencies`, `platform.popularCurrencies` |
| Migration `account_settings` | `fx_rates` codes and bounds, `apply_fx_rates`, audit actor role, `api.delete_my_account()` |
| Strings | `messages/*.json`: `touristAccount.*` (`account.*` is the staff password page's), `signIn.*`, `fx.window.*`; currency names from `Intl` |

Each layer is tested before the next, tracer bullet order: migration and pgTAP, then actions, then UI.

## Tests

- **pgTAP**: the 31 codes are accepted and others refused; per currency first bounds; AC-14 cases;
  the `tourist` actor role.
- **Unit**:
  - which control the header shows for each session;
  - menu contents and order;
  - the safe `next` rule;
  - Settings actions: locale validation, sign out with scope `global`, delete calling the function and
    clearing cookies;
  - the saved currency stored on pick and applied at sign in;
  - the sign in email's language for an existing tourist;
  - the grid: Popular order and collation.
- **E2e (GitHub Actions)**:
  - Sign in from a trips listing with a query returns to it.
  - The menu shows the email; Match is disabled; Settings and Sign out work.
  - My bookings has no email card.
  - Arabic email language makes the next code email Arabic.
  - The saved currency follows to a fresh browser after sign in.
  - Delete account signs out, keeps the booking link working, and a new sign in shows the booking
    again.
  - The window at 390px and 1280px: 2 columns, then many. Escape closes it; choosing JPY shows
    "about JPY" on a card.
  - A platform probe: after sign out everywhere, the other session's refresh fails.

## Out of scope

- What "Match" does (only its menu item, marked Soon).
- Name, phone, or a profile photo on the account (rule 3: minimal personal data).
- Changing the account email.
- Account emails other than sign in codes; marketing emails.
- A search box in the currency window (31 cards fit on one screen on a laptop).
- More currencies than the 31.
