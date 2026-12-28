# Design references

Screenshots of Klook (captured 2026-09-26 by the owner) used as a **layout reference only**: structure,
alignment, spacing rhythm, and component shapes. Colors, fonts, sizes, radius, and shadows come from
`context/ui-tokens.md`; composition rules from `context/ui-rules.md`. Where Klook conflicts with a rule
that never bends or with the brief, the rule wins (see "Deviations" below).

Never copy Klook's brand, logo, orange palette, icons, illustrations, photos, or copy.

**Leal brand files** (`brand/`, owner 2026-10-12): `source-wordmark.png` and `source-icon.png` as sent;
`leal-wordmark.svg` (traced, matches the source within a quarter pixel) and `leal-icon.svg` (the coral, traced
from `source-coral-icon.jpg`, owner 2026-12-28; `source-icon.png` is the icon before it) are the masters the app
uses. Replace both with the designer's original vectors if they exist.

## Index

| File | Shows | Used by |
|---|---|---|
| `screencapture-klook-activity-…-17_43_30.jpg` | Trip page, desktop, full length | **02** |
| `screencapture-klook-activity-…-17_54_55.jpg` | Trip page, phone (429px), full length | **02** |
| `Screenshot 2026-09-26 174404.jpg` | Gallery viewer (dark overlay, arrows, `1 / 8`, thumbnail strip) | **02** |
| `Screenshot 2026-09-26 174557.jpg` | Package options panel + "Package details" sidebar with itinerary timeline | **02** (dates placeholder, sidebar), 03/04 (date and quantity) |
| `Screenshot 2026-09-26 174618.jpg`, `174626.jpg` | Itinerary timeline: day headers, `time • title`, step details | **02** |
| `Screenshot 2026-09-26 174639.jpg` | What's included list (check icons) | **02** |
| `Screenshot 2026-09-26 174658.jpg`, `174708.jpg` | Pick-up and meet-up: time, area, return (map not used) | **02** |
| `Screenshot 2026-09-26 174719.jpg`, `174725.jpg` | Before you book, terms, cancellation policy (174725 duplicates 174719) | **02** |
| `Screenshot 2026-09-26 174739.jpg` | Date picker with prices per day | 03/04 |
| `Screenshot 2026-09-26 174800.jpg` | Quantity steppers with prices, running total | 04 |
| `screencapture-klook-experiences-pay-….jpg` | Checkout "Enter info": stepper, contact form, sticky order summary | 04/05 |
| `Screenshot 2026-09-26 175326.jpg` | Phone cart with sticky bottom bar (price + primary button) | **02** (sticky bar pattern), 04 |
| `Screenshot 2026-09-26 174814.jpg` | Desktop cart | Not in scope (no cart in the brief) |
| `screencapture-klook-2026-09-26-17_38_41.jpg`, `Screenshot 2026-09-26 175358.jpg` | Home page, desktop and phone | 06 |
| `Screenshot 2026-09-26 174235.jpg`, `screencapture-klook-destination-….jpg` | Destination page, desktop and phone | 06 |
| `Screenshot 2026-09-26 174303.jpg` | Listing: filter chips, sort, trip cards | 06 |
| `screencapture-klook-wishlist-….jpg` | Wishlist and account | Not in scope (brief §40) |

## Color and type mapping (Klook → Leal)

| Klook | Leal token |
|---|---|
| Orange primary buttons ("Book now", "Select options") | `primary` background, white text (brief §30) |
| Amber "Add to cart" | Not used |
| Orange active tab and underline | `primary` text + 2px `primary` underline |
| Orange bar before section headings | 4px `primary` bar, `rounded-full`, before each `h2` |
| Orange text links | `primary`, underlined (`secondary` fails AA for small text) |
| Warm beige highlights box | `sand` at 30% on `surface`, `rounded-card` |
| Grey option panels | `bg` on `surface` sections, `rounded-card` |
| Grey tag chips | `surface`, 1px border `ink-muted/30`, `text-ink-muted`, `text-small`, `rounded-control` |
| Green check icons (included) | `success` |
| Multicolour itinerary icons | `primary` dots on a 2px `sand` line; icons single colour |
| Poppins | Inter (Latin), Cairo (Arabic); sizes from `h1`/`h2`/`body`/`small` tokens |
| Card corners and shadows | `rounded-card`, `shadow-card` |

## Trip page, position 02 (spec 0003)

### Phone (390px first), top to bottom

1. **Public header**: the logo, a search icon (phones; an inline search field from 1024px, spec 0005 AC-19), and the language switch. No cart or account.
2. **Gallery**: full width carousel (CSS scroll snap), about 4:3, cover first. A counter pill `1 / 8` at the bottom start and a "Gallery" button (count + icon) at the bottom end; tapping a photo or the button opens the viewer. Video tiles show the poster and a play button.
3. **Content sheet**: `surface` with rounded top corners, overlapping the gallery by 16px.
4. **Title** (`h1`), then a meta line: destination and "by <agency name>" in `text-ink-muted`.
5. **Chips row**: duration, "Pickup: <area>", "Free cancellation until 24h before", and one chip per included checklist item (transport, guide, meals...). Facts only.
6. **Summary box**: the trip summary in the sand box (Klook's highlights box). No "See more".
7. **Price row**: price per person in EGP, and "+ mandatory fees paid on site" (linked to Extra costs) when any exist. No "From".
8. **Dates** section: a `bg` panel with a calendar icon, "Dates coming soon", disabled "Reserve Now" (primary) and "Compare" (secondary), and the hint "Booking opens soon". Position 03 replaces it with the date picker (174739).
9. **Itinerary**: inline timeline (174618 look). Steps without a day first, then one collapsible group per day ("Day 1" with a calendar icon and a chevron, open by default). Each step: `time • title` in semibold, details in `text-ink-muted`, a `primary` dot on a `sand` line.
10. **What's included** (`success` check icons) and **Not included** (`ink-muted` cross icons): checklist items, then the free text items.
11. **Extra costs**: "Mandatory, paid on site" first, then "Optional". Each row: label at the start, amount and unit at the end ("EGP 300 per person", or "Varies").
12. **Pickup**: area, instructions, and "Pickup time is the departure time" with a clock icon (174708 layout, no map).
13. **Cancellation policy**: the three rules as a short bullet list (174719 layout).
14. **What to expect**: the description as paragraphs.
15. **More trips in <destination>** (02b): Klook's "You might also like" rows (thumbnail at the start, title, agency, duration, price), at most 4. Hidden when none.
16. **About the agency**: logo, name, "Operating since <year>", office area (02a shows the name only). No contact details, no link until 08.
17. **Support**: a muted line "WhatsApp support coming soon".
18. **Sticky bottom bar** (175326 pattern): `surface`, top shadow, price per person and the fees line at the start, disabled "Reserve Now" at the end; respects the safe area.

### Desktop (from 1024px; container about 1200px)

- Header, then a breadcrumb: Home › <destination> (a link to the destination page since 06) › <title>.
- Title, chips row, meta row (destination, agency, pickup area). No rating, booked count, or wishlist.
- **Photo mosaic** (17_43_30 top): one large photo at the start (half width) and a 2 by 2 grid at the end, 4px gaps, outer corners `rounded-card`, "Gallery" button on the last tile. With fewer photos: 1 → single wide, 2 → two halves, 3 or 4 → large plus a stacked column.
- Under the mosaic: summary box at the start (about two thirds) and the **price card** at the end (`surface`, border, `rounded-card`): price, fees line, disabled Reserve Now, hint.
- **Sticky section tabs** under the header once the mosaic scrolls away: Overview · Dates · Details · What to expect · Agency. Active tab per the mapping above.
- **Two columns below**: main column (Dates panel, included and not included, extra costs, pickup, cancellation, what to expect, more trips, agency) and a **sticky sidebar** "Trip details" card (174557 right): the cancellation chip, then the itinerary timeline with collapsible days. The sidebar scrolls inside itself when taller than the viewport. The itinerary is not repeated in the main column on desktop.
- No sticky bottom bar on desktop.

### Gallery viewer (174404)

Dark overlay (`ink` at 85%), the photo centred and contained, close button at the top end, previous and next arrows (they flip in Arabic), counter `1 / 8`, and a thumbnail strip on desktop (the current one outlined in `surface`). Swipe on phones. Escape and the close button close it; focus returns to the opener.

### Deviations from Klook (on purpose)

- **Nothing about price or policy sits in a collapsed accordion**: extra costs, pickup, and cancellation stay visible (rule 2, brief §6 "clearly show"). Only itinerary days collapse.
- Left out (brief §40, rule 2): reviews and ratings, booked counts, badges like "Klook's choice", wishlist, cart, share, map, FAQs, "Instant confirmation" (until 05), adult and child price steppers (Q15).
- Price is a single per person amount with no "From".
- Arabic: the whole layout mirrors through logical properties; trip text stays English inside `lang="en" dir="auto"` blocks.

## Home, listing, and destination pages, position 06 (spec 0005)

References: `screencapture-klook-2026-09-26-17_38_41.jpg` and `Screenshot 2026-09-26 175358.jpg` (home), `Screenshot 2026-09-26 174235.jpg` and the destination capture (destination page), `Screenshot 2026-09-26 174303.jpg` (listing).

### Home (390px first), top to bottom

1. **Public header** without search (the hero has it).
2. **Hero**: the admin's hero image under a flat `ink` overlay at 70% (text stays AA), else plain `primary`; the brand tagline (`h1`), one supporting line, and a search card (`surface`, `shadow-card`) with the field and a primary Search button.
3. **Featured destinations** (Klook "Where to next?"): tiles with the image on top and the name and trip count as text below it (not over the photo); a swipeable row on phones, 3 columns from 640px, 6 from 1024px.
4. **Featured trips** (Klook "Travelers' favorite choices"): trip cards in a swipeable row on phones, 3 columns on desktop, "See all trips" at the end of the heading.
5. **How booking works**: four numbered steps on `surface` cards.
6. **Trust** (Klook "Why choose"): four fact cards with single colour `secondary` icons, then the partner agencies row (logo or an initials tile on `sand`, name, title).
7. **Support band** on `sand` at 30%: WhatsApp button or the "coming soon" line.
8. **Footer** on `surface`: logo, one factual line, all trips, language switch.

### Listing and destination pages

- Listing: page title and intro, then the search card, destination chips (a scrolling row on phones, wrapping on desktop; the current one filled `primary`), a `Filters` panel (`details`, open while a filter is active) and the sort select, removable filter chips with "Clear all", the result count, cards in 1, 2, then 3 columns, numbered pages.
- Destination page: a banner (the destination image under the same flat overlay, else `primary`) with the breadcrumb, the name, and the trip count, then the same listing body.
- Trip card (Klook card, our facts): cover 4:3 on `sand`, the "Featured" mark at the top start (`accent` with `ink` text), destination · agency, title (two lines), duration, price in EGP with "per person" or "per adult", the on site fees line, the next date with real seats ("Only N seats left" in `danger`), and "View trip".

### Deviations from Klook (on purpose)

- **"Featured" mark**: the owner's editorial flag (spec 0005 AC-10). It replaces Klook's "Klook's choice" style badges, which stay out; the wording is neutral, never "best" (rule 2).
- Left out: the category tiles row, recently viewed, offers and promotions, the app promo, the blog and rewards cards, ratings and booked counts, wishlist hearts, share buttons (brief §40, rule 2).
- Tile and banner text sits on solid colour or a flat overlay, never on a gradient (ui rules).

## Agency pages, position 08a (spec 0006)

No Klook reference covers an agency page; the pieces reuse the shapes above so the pages read as one site.

- **Agency list** (`/agencies`): page title and intro, the search card (name, title, or area), the count, then agency cards in 1, 2, then 3 columns and numbered pages. No destination chips, filters, or sort: the list is alphabetical by the shown name.
- **Agency card**: `surface`, `rounded-card`, `shadow-card`; the logo (contained on `surface` with a thin ring) or an initials tile on `sand` at the start; name (`body` semibold), title and office area (`small`, `ink-muted`, pin icon), "N trips"; a chevron at the end. One link per card, no badge, rating, or compare control.
- **Agency page**: a `surface` header band with the breadcrumb (Home › Agencies › name), the large logo or initials tile beside the name (`h1`, `primary`) and title, then the facts row (office area, "Operating since <year>", single colour `secondary` icons). Below on `bg`: "About the agency" (plain paragraphs, `max-w-prose`), "Photos and videos" (the trip page's gallery: full width swipe on phones, rounded mosaic from 1024px), then "Trips with <name>" with the listing body. A section with nothing to show is left out; an agency with no trip says "No trips here yet." with "See all trips".
- **Links in**: the home partner row items are links and the row ends with "See all agencies"; the trip page's "About the agency" block shows the logo, "Operated by", name, area, and years, with a secondary "View agency" button as its only link (08b puts its explanation control beside the name); the footer has "All agencies"; the header shows "Agencies" from 640px (phones have no room beside search, currency, and language).
- Never on these pages: phone, WhatsApp, email, website, staff names, or a direct booking link (rule 3, brief §7).
