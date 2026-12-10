# 0020. Sign in from the confirmation email, and "Explore destinations" with no trips

**Date**: 2026-12-10
**Status**: In Progress (owner request and decisions 2026-12-10)
**Branch**: `feat/sign-in-from-confirmation-email`

## Summary

The owner asked (2026-12-10): "automatic login after first reservation and save the info for later
reservations; it should redirect to the homepage; in the profile page, if there are no trips
confirmed, add a button redirecting to the destinations".

Signing a guest in with the email they typed at checkout, without proof, would let anyone who types
someone else's address and pays for a cheap trip open that person's account, bookings, and saved
details (rule 9). So the sign in comes from the confirmation email, which only the address's owner
receives: one press on its button signs them in and saves the booking's details.

## Owner decisions (2026-12-10)

1. **How**: a "Sign in and save my details" button in the confirmation email (of the three options
   offered: a code on the confirmation page, a code before paying, a link in the email). It stops
   working after a set time, and "this does not prevent them from registering": the usual sign in
   (`/sign-in`, an emailed code) stays as it is, and an expired or used link points there.
2. **Where it lands**: the homepage, for this sign in only; the usual sign in keeps returning to the
   page it came from, or My bookings.
3. **Explore destinations**: on both My bookings and Settings, when no trip is confirmed and ahead.
4. Review: fresh slice and security reviews before the merge ("do pr checks and reviews for it").

## Why not Supabase's own magic link in the email

Supabase Auth's link and code expire together after `otp_expiry` (600 seconds here, spec 0012), so
a Supabase link in the confirmation email would mostly be dead when opened, and lengthening it
would weaken every sign in code. The email carries our own signed link instead; Supabase makes a
fresh token only when the button is pressed, and the server spends it at once.

## Acceptance criteria

- **AC-1 (the email)**: the confirmation email (spec 0004 AC-29), in the booking's language, carries
  a "Sign in and save my details" button and a note: one press signs in with this email and saves
  the name, phone, and nationality for the next booking; it works once, within
  `platform.touristSignIn.bookingLinkHours` (1 hour, clamped to 1 to 24) of the email; after that,
  sign in with the email any time; only the recipient should use it. Both HTML and text versions;
  every value escaped (rule 11). The URL is `<appOrigin>/<locale>/bookings/<reference>/sign-in?token=
  <expiry>.<mac>`, `mac` = HMAC-SHA256(`APP_HMAC_SECRET`, `account-link:v1:<booking id>:<lead email
  lowercased>:<expiry>`), base64url. The token names neither the booking id nor the email and is
  never stored. A resent confirmation email carries a fresh link.
- **AC-2 (the page)**: `/bookings/<reference>/sign-in` shows one button, so only a person pressing it
  uses the link (mail scanners only open pages). Loading it checks only the token's shape and expiry
  (no secret, no database), so it reveals nothing and counts nothing; a malformed or expired token
  shows "This link has expired or was already used. You can still sign in with your email" with a
  link to `/sign-in`, and no button. Never indexed, `Referrer-Policy: no-referrer`, the `token`
  parameter scrubbed from analytics and error reports (existing list). A staff session goes to
  `/staff`.
- **AC-3 (pressing)**: `signInWithBookingLink` (server action):
  1. refuses a staff session (spec 0012 AC-10) and a malformed or expired token without reading
     anything;
  2. checks the address's failed attempts first (`platform.bookingLinkFailureLimit`, the booking
     link's limit) and counts a failure when the booking is missing, was never confirmed, has no
     lead email, or the HMAC does not match (rule 9);
  3. records the use in the database (`api.use_booking_sign_in_link`, service role only; true once
     per booking and expiry, so two presses at the same moment sign in once); a used link fails
     without counting;
  4. makes the tourist account if needed with the same rules as "Send code"
     (`prepareTouristSignIn`: staff emails and auth users without the tourist mark get no session;
     the account pins `tourist_email`);
  5. signs in on this device with the server's Supabase client (`verifyOtp` with the token Supabase
     just made) and keeps the session only if its claims are the prepared user, carry the tourist
     mark, and hold the booking's lead email; otherwise it signs that session out;
  6. sets the account's saved display currency cookie (spec 0016 AC-7).
  Errors are reported with a stage and a code only, never the email, a token, or the details
  (rule 3). The migration `booking_sign_in_link` adds `public.booking_link_uses` (booking id,
  expiry, time used; no personal data; RLS on, no grants; cascades with the booking; rows a day past
  their expiry are dropped by the function) and the function.
- **AC-4 (details)**: after the sign in, the booking's lead traveller name, phone, and nationality
  are saved to the account (`save_my_details` under the new session, overwriting, as checkout does
  for a signed in tourist, spec 0019 AC-10), unless the booking's details were erased or no longer
  pass the checkout rules. A failed save is logged and never stops the sign in.
- **AC-5 (landing)**: signed in, the browser goes to the homepage with the account menu showing.
  PostHog gets `tourist_signed_in` with `method: "booking_email"`, no personal data.
- **AC-6 (Explore destinations)**: My bookings shows "Explore destinations" (to `/destinations`)
  under the empty text, or under "You have no upcoming trips." when the list holds no trip that is
  confirmed and ahead; Settings shows a "Your trips" section with "No upcoming confirmed trips yet."
  and the same button in that case (a failed read shows nothing).
- **AC-7 (nothing else changes)**: the usual sign in, its emails, limits, and landing are unchanged;
  booking still needs no account (spec 0012 AC-1); the G3 wipe and the showcase erase include the
  new table.

## Out of scope

- Signing in on the confirmation page itself, or before paying.
- Showing the account email on the link page.

## Tests

- Unit: the token (lifetime, shape, expiry, booking, email, secret, signed expiry), the action (every
  refusal, counting, once only, staff, wrong session signed out, details saved with the same client,
  failures reported without personal data), the email (button, note, escaping, Arabic plural),
  `sendBookingEmails` (the link for the booking, its expiry).
- pgTAP `160_booking_sign_in_link`: privileges, RLS, once only, unconfirmed and unknown bookings,
  expiry window, cleanup; `005_api_functions` lists the new function.
- E2E `booking-sign-in.spec.ts` (390px): a guest books, the email's link signs them in on another
  device with one press, lands home, Settings holds the details, the link fails a second time and
  when changed or expired, the usual sign in is offered; the tourist's events carry no token or
  details. Arabic: a tourist with no bookings sees "Explore destinations" on My bookings and Settings.
