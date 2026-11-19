# UI registry

*Component inventory. Check here before creating any component; add a row after creating one. A
near-duplicate of a listed component is a bug.*

| Component | Path | Purpose | Variants | Added (position) |
|---|---|---|---|---|
| `Button`, `buttonClasses` | `src/components/ui/button.tsx` | Every button, and links styled as buttons; hover, focus, disabled, loading (`pending`) states; 44px min height | primary, secondary, destructive | 01 |
| `Field`, `TextAreaField`, `SelectField` | `src/components/ui/field.tsx` | Labelled controls with persistent label, hint, and error tied via `aria-describedby` / `aria-invalid` | input, textarea, select | 01 |
| `Notice` | `src/components/ui/notice.tsx` | Inline feedback after an action (`role="alert"` for errors, `status` otherwise) | error, success, info | 01 |
| `StatusBadge` | `src/components/ui/status-badge.tsx` | Small text status pill (colour never alone) | success, danger, warning, neutral | 01 |
| `useFormAction` | `src/components/ui/use-form-action.ts` | Submit a server action from onSubmit so React 19 doesn't clear input after an error; returns `ready` for the hydration guard | — | 01 |
| `useHydrated` | `src/components/ui/use-hydrated.ts` | False until React hydrates; keep submit buttons disabled until then | — | 01 |
| `LocaleSwitch` | `src/components/locale-switch.tsx` | EN ⇄ AR link for the current page, labelled in the other language; keeps only the listing parameters (`q`, `min`, `max`, `cur`, `dur`, `sort`, `page`), never tokens | — | 01, 06a |
| `StaffFrame` | `src/components/staff/staff-frame.tsx` | Header (logo, "Staff area", language) + footer for login, access disabled, password pages | — | 01 |
| `SignOutButton` | `src/components/staff/sign-out-button.tsx` | Sign out form, returns to the login page in the given language | Button variants | 01 |
| `StaffPrivacy` | `src/components/staff/staff-privacy.tsx` | Stops PostHog and Sentry recording on staff pages (AC-16) | — | 01 |
| `Pagination` | `src/components/admin/pagination.tsx` | Numbered admin list pages (50 per page) with range summary | — | 01 |
| `AccessToggleForm` | `src/app/[locale]/(staff)/admin/access-toggle-form.tsx` | Disable (reason + confirm) / enable for agencies and staff | — | 01 |
| `TemporaryPassword` | `src/app/[locale]/(staff)/admin/staff/temporary-password.tsx` | Shows a temporary password once, masked from replay and analytics, with copy | — | 01 |
| Icons (`CheckIcon`, `CrossCircleIcon`, `CloseIcon`, `ChevronDownIcon`, `ChevronStartIcon`, `ChevronEndIcon`, `ArrowUpIcon`, `ArrowDownIcon`, `CalendarIcon`, `ClockIcon`, `PinIcon`, `ShieldIcon`, `GalleryIcon`, `PlayIcon`, `UploadIcon`, `ChatIcon`, `PlusIcon`, `MinusIcon`, `SearchIcon`, `SlidersIcon`, `MailIcon`, `TicketIcon`) | `src/components/ui/icons.tsx` | Single colour line icons drawn for the app (no icon dependency); decorative by default; start/end chevrons mirror in Arabic | — | 02, 06a |
| `PublicHeader` | `src/components/public/public-header.tsx` | Public page header: logo, search, "Agencies" link, currency picker, language switch | `search`: `full` (trip pages: inline field from 1024px, icon below), `icon` (destination and agency pages), `none` (home, listings, checkout, booking); opt in `currency` and `nav` ("Agencies" from 640px), both off on checkout, payment return, and booking pages | 02, 06a, 08a |
| `PublicFooter` | `src/components/public/public-footer.tsx` | Discovery pages footer: logo, one factual line, all trips, all agencies, legal links, language switch | — | 06a, 08a |
| `TripCard` | `src/components/discovery/trip-card.tsx` | One trip in a list: cover, Featured mark, destination and agency, duration, EGP price with "per person" or "per adult", fees line, next date with real seats; the title's link covers the card | — | 06a |
| `TripGrid` | `src/components/discovery/trip-grid.tsx` | Cards in a list: 1, 2, 3 columns with the first covers eager, or a swipeable row on phones | `grid`, `row` | 06a |
| `ListingView`, `EmptyState` | `src/components/discovery/listing-view.tsx` | The /trips, destination, and agency page body: search, destination chips (none when the list is empty), `details` filter panel (GET form), sort, removable filter chips, count, cards, pages, empty states; `EmptyState` (title, hint, one action) is shared with the agency list | `cardHeadingLevel` `h2` or `h3` | 06a, 08a |
| `ListingPagination` | `src/components/discovery/listing-pagination.tsx` | Public numbered pages that keep every other listing parameter | — | 06a |
| `HomeHero`, `DestinationTiles`, `FeaturedTrips`, `HowBookingWorks`, `TrustSection`, `SupportBand` | `src/components/discovery/home-sections.tsx` | Home page sections (hero with the admin image under a flat overlay or the brand colour; tiles; featured row; four steps; facts and partner agencies, each linked to its page, with "See all agencies"; WhatsApp or "coming soon") | — | 06a, 08a |
| `HomepageViewed`, `ListingViewed` | `src/components/discovery/discovery-events.tsx` | Analytics: `homepage_viewed`, `search_submitted`, `filters_applied` with counts only, once per address | — | 06a |
| `ContentImageField` | `src/app/[locale]/(staff)/admin/content-image-field.tsx` | Admin upload, replace, remove for the hero or a destination image (browser shrink to JPEG, fresh path, guarded save) | `hero`, `destination` | 06a |
| `CreateDestinationForm`, `RenameDestinationForm` | `src/app/[locale]/(staff)/admin/destinations/destination-forms.tsx` | Add a destination (slug prefilled from the name) and rename one | — | 06a |
| `AgencyTaglineForm` | `src/app/[locale]/(staff)/admin/agencies/[id]/tagline-form.tsx` | The agency's public title | — | 06a |
| `Logo` | `src/components/brand/logo.tsx` | The Leal wordmark, inline SVG in `currentColor`; set height and colour by class; `label` makes it a named image, otherwise decorative inside a labelled link | — | 05 (logo files 2026-10-12) |
| `TripPageView` | `src/components/trips/trip-page-view.tsx` | The whole public trip page (phone order, desktop mosaic, price card, sidebar, sticky bottom bar); `preview` shows "Missing" placeholders | public, preview | 02 |
| `MediaGallery` | `src/components/media/media-gallery.tsx` | Phone swipe carousel with counter, desktop mosaic (1 to 5 tiles), full screen `<dialog>` viewer with thumbnails; video plays on tap only; optional `label` for the tiles | `overlay`: `sheet` (trip page, room for the sheet), `flush` (agency page) | 02, 08a |
| `TripGallery` | `src/components/trips/trip-gallery.tsx` | The trip page's thin wrapper around `MediaGallery` | — | 02, 08a |
| `SectionTabs` | `src/components/trips/section-tabs.tsx` | Desktop sticky section tabs that appear once a watched element scrolls away | — | 02 |
| `Itinerary` | `src/components/trips/itinerary.tsx` | Timeline: undated steps, then collapsible day groups (`<details open>`) | — | 02 |
| `TripViewed` | `src/components/trips/trip-viewed.tsx` | Sends one `trip_viewed` per page open (id, slug, locale) | — | 02 |
| `TripStatusBadge` | `src/app/[locale]/(staff)/admin/trips/trip-status-badge.tsx` | Draft / Published / Unpublished badge | — | 02 |
| `CreateTripForm` | `src/app/[locale]/(staff)/admin/trips/new/create-trip-form.tsx` | New draft: agency, destination, title, slug prefilled from the title | — | 02 |
| `TripEditor` | `src/app/[locale]/(staff)/admin/trips/[id]/trip-editor.tsx` | Every trip field with list editors (items, itinerary, extra costs) and a sticky save bar | — | 02 |
| `MediaManager` | `src/app/[locale]/(staff)/admin/media-manager.tsx` | Photo and video upload (browser shrink, poster capture), captions, move, delete, for any owner | `owner`: `trip` (first photo is the cover), `agency` | 02, 08a |
| `StatusPanel` | `src/app/[locale]/(staff)/admin/trips/[id]/status-panel.tsx` | Readiness checklist and publish / unpublish / publish again | — | 02 |
| `DeleteTripPanel` | `src/app/[locale]/(staff)/admin/trips/[id]/delete-trip-panel.tsx` | Delete a never published draft, with confirmation | — | 02 |
| `EditorDirtyProvider`, `useEditorDirty` | `src/app/[locale]/(staff)/admin/trips/[id]/editor-dirty.tsx` | Shares "unsaved changes" between the editor and the publishing panel | — | 02 |
| `DeparturePicker` | `src/components/trips/departure-picker.tsx` | Trip page Dates section: date chips with real seats (sold out, only N left), adult and child steppers, live total, mandatory fees paid on site; refetches seats on select, traveler change, and tab focus | live, preview (no fetching) | 03 |
| `DeparturesPanel` | `src/app/[locale]/(staff)/admin/trips/[id]/departures-panel.tsx` | Admin departures for a trip: table with allocated, booked, held, available; add several dates; inline edit (floor and lock hints); cancel with confirmation; past and cancelled behind a toggle | — | 03 |
| `TurnstileWidget` | `src/components/checkout/turnstile-widget.tsx` | Cloudflare Turnstile, managed and explicitly rendered (script tag, no package); `resetKey` gets a fresh single use token after each attempt | — | 04 |
| `CheckoutHold` | `src/components/checkout/checkout-hold.tsx` | Live checkout: countdown corrected by the server clock, traveler details form whose Pay EGP X button saves and opens the payment page (`payment_attempted` by beacon), "Continue to payment" panel while a payment is open, "not completed" notice with attempts left, Cancel reservation (settles an open payment first), expired and cancelled states, phone sticky bar | active (no payment, open, failed, attempts used), expired, cancelled | 04, 05 |
| `OrderSummaryCollapsible`, `OrderSummaryCard` | `src/components/checkout/order-summary.tsx` | Booking snapshot summary: trip, agency, Egypt time, travelers × unit price, total, fees paid on site | phone (collapsible), desktop (card) | 04 |
| `CheckoutPolicy` | `src/components/checkout/checkout-policy.tsx` | Cancellation rules from the booking's snapshotted hours and the acceptance line | with or without the acceptance line (`showAcceptance`) | 04, 05 |
| `SupportLine` | `src/components/checkout/support-line.tsx` | "Contact support" on WhatsApp with the reference, or "WhatsApp support coming soon" | — | 04 |
| `PaymentReturn` | `src/components/checkout/payment-return.tsx` | Back from the payment page: polls the status route every 2 seconds (server lookups from 5 seconds), moves to the booking or checkout page, says we will email after 60 seconds | waiting, slow | 05 |
| `BookingActions` | `src/components/bookings/booking-actions.tsx` | Booking page Share (share sheet, else copy link) and Save as PDF (print); hidden when printing | — | 05 |
| `VercelInsights` | `src/components/analytics/vercel-insights.tsx` | Vercel Web Analytics and Speed Insights with query strings and fragments dropped (booking tokens) | — | 05 |
| `LegalDocument` | `src/components/legal/legal-document.tsx` | The owner's terms or privacy text from `src/content/legal/*.json`: title, headings, paragraphs, lists, bold, line breaks, always escaped | — | legal pages (2026-11-07) |
| `LegalLinks`, `LegalFooter` | `src/components/legal/legal-links.tsx` | "Terms and conditions" and "Privacy policy" links (in the public footer; `newTab` on checkout and booking pages); `LegalFooter` is the thin footer on the booking page | `newTab` | legal pages (2026-11-07) |
| `CurrencyPicker` | `src/components/fx/currency-picker.tsx` | Header display currency picker: a `details` panel with one submit button per currency (works without JavaScript), the estimates note with date and credit, or "temporarily unavailable" | — | 06b |
| `PriceEstimate`, `RatesNote`, `RatesCredit` | `src/components/fx/price-estimate.tsx` | "about USD 29" under an EGP price; the one note per page (estimate, you pay in EGP, rates date, credit link); `estimateText` for inline use | — | 06b |
| `ReturnToInput` | `src/components/fx/return-to-input.tsx` | Hidden `returnTo` with the current address for the picker form | — | 06b |
| `AgencyLogo` | `src/components/agencies/agency-logo.tsx` | An agency's logo (contained on `surface`) or an initials tile on `sand`; always decorative beside the name | `size`: `sm` 48px, `md` 56px, `lg` 80 to 96px | 08a |
| `AgencyCard` | `src/components/agencies/agency-card.tsx` | One agency in the list: logo, name, title, office area, "N trips"; the name's link covers the card; no rating, ranking, or compare control | — | 08a |
| `AgencyViewed` | `src/components/agencies/agency-viewed.tsx` | Sends one `agency_viewed` per profile load (slug, locale) | — | 08a |
| `AgencyProfileForm` | `src/app/[locale]/(staff)/admin/agencies/[id]/profile-form.tsx` | Admin: About, office area, founding year, with field errors (contact details refused) | — | 08a |
| `AgencyLogoField` | `src/app/[locale]/(staff)/admin/agencies/[id]/logo-field.tsx` | Admin: upload, replace, remove the logo (browser shrink to 512px, PNG or WebP kept when transparent, guarded save) | — | 08a |
| `PortalNav` | `src/components/portal/portal-nav.tsx` | Agency portal section links (Dashboard, Trips, Bookings, Agency), `aria-current` on the current one, scrolls sideways inside itself on phones | — | 07 |
| `portalTable` | `src/components/portal/portal-table.ts` | Class set for portal tables: a table from 640px, a labelled card per row below (`data-label` on each cell), so nothing renders twice | `cell`, `wideCell`, `titleCell` | 07 |
| `PortalPagination` | `src/components/portal/portal-pagination.tsx` | Numbered portal pages (25 per page) from an `hrefFor(page)` that keeps the page's filters; hidden on one page | — | 07 |
| `PortalSeatEditor`, `SeatEditorNotices` | `src/components/portal/seat-editor.tsx` | Agency "Total seats" field with minus and plus (0 to 500), minimum hint, Save, "Saved.", refusals with the live floor; the notices wrapper keeps the reason when a departure leaves the list | — | 07 |
