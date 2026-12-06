# Leal manual test guide (positions 00 to 04)

> **Superseded 2026-12-06** by [`launch-checklist.md`](launch-checklist.md) (spec 0017). Kept for history: it describes the site as of position 04.

*Written 2026-10-10, after slice 04 (checkout hold) merged to `main` (`342644c`). Tick the boxes as you
go. Anything that does not behave as written here is a bug: note the step and send it to me.*

## 1. What is built, and what is not

| Area | Built | Not built yet |
|---|---|---|
| **Staff sign in** | Admin and agency login (EN + AR), role routing, wrong password message, temporary password then forced change, disabled access page, change password | Email invites, self service reset (position 05), admin MFA |
| **Admin: agencies and staff** | Create and rename agencies, disable and enable, one login per agency (temporary password shown once), reissue a password, disable a login, audit log | Agency verification records and badge (08) |
| **Admin: trips** | Create draft, every field, photos and videos, readiness checklist, preview, publish, unpublish, delete a never published draft, child price | AI summary button, destinations admin, agency profile and contacts (02b) |
| **Admin: departures** | Add several dates at once, edit seats (floor rule), move date, cancel, "Show past", per departure bookings page | Cancel a departure that has bookings (Q17, position 10) |
| **Public trip page** | `/trips/<slug>` EN + AR, gallery and viewer, dates with live seats, adult and child steppers, live total, fees paid on site, cancellation rules | Compare, "More trips in…", JSON-LD and sitemap (02b) |
| **Checkout hold** | Reserve Now with Turnstile, 10 minute hold, `/checkout/<reference>` with countdown, details form, cancel, expired state, limits | **Payment, confirmation page, emails, booking page (slice 05)** |
| **Agency portal** | Own profile only | Trips, seats, bookings (07) |
| **Public home** | A placeholder ("We're getting ready") | Home, listing, search, filters (06) |

After you save checkout details the page says "Details saved. Payment opens soon." There is no pay
button yet, and no booking ever becomes `CONFIRMED`. That is slice 05.

## 2. Where to test

| | Production | Local |
|---|---|---|
| Address | https://jawla-coral.vercel.app | http://localhost:3000 |
| Data | The shared cloud project (test data until gate G3; use fake names and numbers) | Your own Docker database, safe to wipe |
| Turnstile | Your real widget (managed) | Cloudflare's always passing test key |
| Hold expiry | Wait 10 minutes | One SQL line (below) |
| Good for | The real deployment, real env, real phone | Everything including limits and expiry |

### Local setup (once per session)

```bash
npm run db:start
npm run db:env
npm run db:seed
npm run dev
```

`db:seed` prints the passwords for `admin@leal.local` and `agency@leal.local` (Demo Agency). Docker
Desktop must be running. The local database is empty after a reset, so you create your own trip below.

Handy SQL (local only), run from the project folder:

```bash
npx supabase db query --local "select reference, status, adults, children, hold_expires_at from public.bookings order by created_at desc"
npx supabase db query --local "update public.bookings set hold_expires_at = now() - interval '1 second' where reference = 'BK-XXXXXX'"
npx supabase db query --local "delete from public.rate_limits"
```

## 3. The test script

### A. Staff sign in

- [ ] `/login` (and `/ar/login`) with a wrong password: one generic message, no hint which part was wrong
- [ ] Admin sign in lands on `/admin/agencies`; the header shows Agencies, Trips, Staff, Audit log, Change password
- [ ] Open `/admin` while signed out: you are sent to the login page
- [ ] Sign out returns to the login page

### B. Agencies and logins (admin)

- [ ] Agencies → create "Test Divers" (the web address fills itself); it appears in the list as "No login yet"
- [ ] Staff → New login → Agency login for Test Divers: a temporary password appears **once**, with copy; reload and it is gone
- [ ] Sign in as that agency in a private window: you are forced to set a new password (12 characters minimum) before the portal
- [ ] Portal (`/portal`, also `/ar/portal`): welcome, "dashboard is getting ready", edit your name and phone
- [ ] Back as admin: disable the agency with a reason; the agency's open window is cut off on its next click and cannot sign in again ("access disabled")
- [ ] Enable it again; the agency can sign in
- [ ] Audit log: every step above is listed with who, when, old and new (no passwords)

### C. Create and publish a trip (admin)

- [ ] Trips → New trip: agency, destination, title; the web address fills from the title
- [ ] In the editor fill summary, description, price per person (EGP), duration, pickup area
- [ ] The readiness list names what is missing; **Publish** stays refused until a photo is added
- [ ] Upload a photo (JPEG or PNG); a HEIC file is refused before upload
- [ ] Upload a short MP4 (under 25 MB and 60 seconds); the poster appears
- [ ] Add an extra cost marked mandatory ("Park fee", per person, EGP 300) and an optional one
- [ ] Set a child price (EGP 900) and "children up to age 11"; setting only one of them is refused; a child price above the adult price is refused
- [ ] Preview shows the page as tourists will see it, with "Missing: …" for empty fields
- [ ] Publish; the trip is live at `/trips/<slug>`
- [ ] Unpublish: `/trips/<slug>` becomes the 404 page at once; publish again
- [ ] Create a second draft and delete it (only never published drafts can be deleted)

### D. Departures (admin, trip editor)

- [ ] Add 3 dates at 07:00 with 10 seats: three rows, Egypt time, Booked 0, Held 0, Available 10
- [ ] Add a batch containing yesterday: nothing saved, the message names that date
- [ ] Add a date that already exists at that time: refused, naming the date
- [ ] Lower one departure to 3 seats; raise one to 501 (refused)
- [ ] Change the time of an empty departure; cancel one (confirmation, then it moves behind "Show past and cancelled")
- [ ] Click a departure's date: its bookings page opens (empty for now)

### E. The public trip page (use your phone, then a desktop window)

- [ ] `/trips/<slug>` at phone width: gallery swipes, tap opens the viewer (arrows, counter, Escape closes)
- [ ] Dates: chips show weekday, date, 07:00 and "Egypt time"; "10 seats available"; the 3 seat one says "Only 3 seats left"; the cancelled one is gone
- [ ] Pick a date, set 2 adults and 1 child: the total is 2 × adult + 1 × child; the fee line says "+ Park fee: EGP 300 per person, paid on site" and is **not** added to the total
- [ ] Steppers stop at 10 travelers or the seats left; adults cannot go below 1
- [ ] `/ar/trips/<slug>`: right to left, Western digits, Arabic plurals ("تبقّت 3 مقاعد فقط")
- [ ] No sideways scroll at 390px in either language

### F. Reserve Now and the hold (slice 04)

- [ ] Pick the 10 seat date, 2 adults, tap **Reserve Now**: the page opens `/checkout/BK-XXXXXX` with the countdown near 10:00
- [ ] The trip page in another tab now shows **8** seats (10 again once you cancel the reservation)
- [ ] Order summary (collapsible on a phone): trip, agency, Egypt time, "2 adults · 2 × EGP 1,500", total, fees paid on site, cancellation rules, "By paying you accept the cancellation policy."
- [ ] Press Save details with the form empty: every wrong field is marked at once
- [ ] A phone without `+`, an email without `@`, and no nationality each show their own message
- [ ] Fill valid details (`+20 100 123 4567`, lead plus a name for each traveler): "Details saved. Payment opens soon."
- [ ] Reload: the saved details are filled back in
- [ ] Open the same checkout address in a **private window**: the 404 page (the hold belongs to the browser that made it)
- [ ] **Cancel reservation** → confirm: seats return at once (trip page shows 10 again)
- [ ] Make another hold and let it expire (local: run the expire SQL for its reference; production: wait 10 minutes and watch the countdown): the page says "Your seat reservation expired. Please check availability again." and the trip page shows the seats again
- [ ] Make one more in Arabic (`/ar/trips/<slug>`): same flow, right to left, Arabic names in the nationality list, phone example reads left to right

### G. Limits and refusals

- [ ] Make 2 holds in a row and try a third without cancelling: "You already have 2 reservations in progress… try again at HH:MM"
- [ ] Make 5 attempts within 10 minutes (cancel between them): the sixth says "Too many attempts. Please try again in N minutes." (local: `delete from public.rate_limits` resets it)
- [ ] With the page open, take the last seats from another window; Reserve Now then says "Only N seats are still available…" or "This date just sold out."
- [ ] Add a departure that leaves in under 24 hours (tomorrow, an early time): it never shows on the public page, and a hold on it is refused

### H. Admin view of bookings

- [ ] Departure page: your holds appear with reference, status (Hold, or **Expired** after the time ran out), counts, total, lead name, email, phone, nationality, created time
- [ ] The name, email, phone, and nationality cells carry `ph-no-capture` and `data-ph-mask`, so session recording masks them (inspect the element to check)
- [ ] Audit log, "Departures": created, updated (seats 10 → 3), cancelled, each naming the trip and the Cairo time. Holds are deliberately **not** in the audit log yet.

### I. Poking at security (optional, from a terminal)

Replace the address with yours. These must all be refused:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://jawla-coral.vercel.app/checkout/BK-AAAAAA
curl -s "https://<project>.supabase.co/rest/v1/bookings?select=id" -H "apikey: <publishable key>"
curl -s -X POST "https://<project>.supabase.co/rest/v1/rpc/checkout_create_hold" -H "apikey: <publishable key>" -H "Content-Profile: api" -H "Content-Type: application/json" -d "{}"
```

- [ ] The checkout address without the cookie returns 404
- [ ] `bookings` answers "permission denied for table bookings"
- [ ] `checkout_create_hold` answers "permission denied for function"
- [ ] `<project>.supabase.co/rest/v1/trips?select=*` is refused (anonymous callers must name public columns)

## 4. What to send me

For each failure: the step number, what you did, what you expected, what you saw, and a screenshot or
the browser's address. A bug in a step with `Expired`, the countdown, or seat counts is the most
important kind, because seats are the one thing that must never be wrong.

## 5. Known limits you will run into

- Payment, the confirmation page, emails, and booking links do not exist yet (slice 05).
- The home page is a placeholder, and trips can only be reached by their address (listing and search are position 06).
- Local Reserve Now uses Cloudflare's test key, so it never shows a challenge; production uses your
  managed widget, which is invisible for most visitors.
- The admin area is English only by design; the public pages and the agency portal are EN + AR.
- Production and previews share one database until gate G3. Use fake names and numbers.
