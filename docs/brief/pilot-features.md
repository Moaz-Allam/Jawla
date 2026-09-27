# Pilot product brief (source)

> Plain-text extraction of the owner's `App Features_Test Phase.docx`, imported 2026-09-26.
> This is the product source of truth that `context/` distills. Do not edit to change requirements;
> record changes in `context/progress-tracker.md` decision log or a spec. Read the relevant section
> when speccing a position, not every session.

---

# PROJECT GOAL
The priority is:
Working transactions > perfect design > advanced features
Do not add unnecessary features.
If a feature does not directly help us:
- Sell a trip
- Manage availability
- Confirm a booking
- Operate the booking
- Learn from real customers
then it should probably not be built for this version.
## 1. BUSINESS MODEL FOR THIS PILOT
We are a marketplace connecting tourists with tourism agencies/providers.
We do NOT operate the trips ourselves.
The agencies/providers are responsible for delivering the actual tourism experience.
For this pilot:
- Platform commission = 0%
- Currency = EGP only
- Agencies provide their normal/direct prices
- Tourist pays the listed price
- Free cancellation until 24 hours before departure
- Tourist cancellation within 24 hours = no refund
- Agency cancellation = full customer refund
- Agency settlement becomes eligible 24 hours before departure
- Exact payout automation may remain manual until the legal/payment process is fully confirmed
The system must NOT permanently hard-code zero commission.
Commission values must be configurable for future use.
## 2. PILOT USERS
There are three user roles:
A. Tourist
The tourist can:
- Browse without account
- Search trips
- Filter trips
- View trip details
- View agency profiles
- Compare trips
- View live availability
- Select departure date
- Select number of travelers
- Reserve seats
- Pay
- Receive confirmation
- Manage/cancel booking
- Contact platform support
Direct tourist-to-agency communication is NOT allowed in this pilot.
All communication goes through the platform/customer support.
## B. Tourism Agency
The agency should have a very simple portal.
The agency can:
- Log in
- View its profile
- View its published trips
- View departure dates
- View allocated inventory
- Increase/decrease unsold inventory
- View bookings
- See booking quantities/status
The agency does NOT need:
- Complex analytics
- Marketing tools
- Financial reporting
- CRM
- Direct tourist chat
- Content-management complexity
Our team will help agencies create their profiles and trip listings.
This is an assisted-onboarding marketplace.
## C. Admin / Internal Team
Admin can:
- Create/edit agencies
- Approve agencies
- Disable agencies
- Create/edit trips
- Publish/unpublish trips
- Upload trip media
- Create departures
- Set inventory
- Adjust inventory
- View all bookings
- View payment status
- View cancellation/refund status
- View settlement eligibility
- Mark settlement completed
- Manage basic website content
Admin must have more control than agencies during the pilot.
## 3. CORE CUSTOMER JOURNEY
The most important user flow is:
Home
↓
Browse/Search Trips
↓
Trip Results
↓
Open Trip
↓
Optionally:
View Agency
or
Compare With Other Trips
↓
Choose Departure
↓
See Live Available Seats
↓
Choose Number of Travelers
↓
Start Checkout
↓
Seats Temporarily Held
↓
Enter Customer Information
↓
Pay in EGP
↓
Instant Confirmation
↓
Inventory Updated
↓
Booking visible to Admin + Agency
This entire flow must work reliably on mobile.
## 4. PUBLIC WEBSITE PAGES
Build only the following public pages.
PAGE 1 — HOME
Purpose:
Help the tourist immediately understand what they can book.
Include:
- Hero section
- Short value proposition
- Search bar
- Featured destinations
- Featured trips
- Simple explanation of how booking works
- Trust section
- Customer-support access
Initial destinations may include:
- Dahab
- Siwa
- Marsa Alam
- Hurghada
- Luxor
- Aswan
Suggested homepage positioning:
Discover and book trusted experiences across Egypt.
Secondary message:
Compare trips, check live availability, and reserve directly online.
Do NOT overfill the homepage.
## 5. TRIP LISTING / SEARCH PAGE
Each trip card should display:
- Main image
- Trip title
- Destination
- Agency name
- Price per person in EGP
- Duration
- Next available date if useful
- Availability indication
- Rating later if available
- Compare checkbox/button
- View Trip button
Initial filters:
- Destination
- Price range
- Duration
Do not create sophisticated filtering.
Search functionality should allow:
- Destination name
- Trip name
## 6. TRIP DETAILS PAGE
This is the most important sales page.
Show:
Basic information
- Trip title
- Destination
- Agency/provider
- Price per person
- Duration
- Real photos
- Real videos if available
Description
Clear overview of the experience.
Itinerary
Prefer timeline/step format.
Example:
07:00 — Pickup
09:00 — Arrival
10:00 — Activity
13:00 — Lunch
etc.
Included
Examples:
- Transportation
- Guide
- Meals
- Equipment
- Entry tickets
Not Included
Clearly display exclusions.
Extra Costs
Separate:
Mandatory additional fees
from
Optional expenses
Do not hide mandatory costs.
Pickup
Show:
- General pickup area
- Pickup instructions
- Time
Do not publish the agency's private phone number.
Departure Selection
Show available dates.
Example:
October 9
October 11
October 14
Each departure must have live inventory.
Availability
Show:
8 seats available
When availability becomes low:
Only 3 seats left
Never generate artificial urgency.
Cancellation
Clearly show:
Free cancellation until 24 hours before departure.
Also explain:
Cancellations made within 24 hours of departure are non-refundable.
Agency cancellation:
Customer receives a full refund.
CTA
Primary:
Reserve Now
Secondary:
Compare
## 7. AGENCY PROFILE
Agency profiles must exist from Day 1.
The agency page should show:
- Agency name
- Logo
- About
- General location/office area
- Years operating
- Verification status
- Real photos/videos
- Trips available through our platform
- Reviews later
- Completed platform bookings later
Do NOT publicly display:
- Phone
- WhatsApp
- Email
- Personal employee information
- Direct booking link
- Website link if it encourages bypassing during pilot
All communication is through our platform.
## 8. AGENCY VERIFICATION
Build the data structure so Admin can record:
- Tourism license
- Commercial registration
- Company identity
- Office/contact information
- Authorized representative
- Verification notes
- Verification status
Possible internal statuses:
- Pending
- Under Review
- Approved
- More Information Required
- Rejected
- Suspended
Do NOT publicly expose uploaded legal documents.
Public user should only see something like:
Verified Provider
once Admin has approved the provider.
The exact legal requirements may change after legal research, so verification fields should be configurable.
## 9. COMPARISON FEATURE
Comparison is a required launch feature.
Allow a tourist to select:
Maximum 3 trips
for comparison.
Comparison page/table should include:
- Trip
- Agency
- Price
- Duration
- Destination
- Transportation
- Meals
- Accommodation if relevant
- Main activities
- Pickup method
- Key inclusions
- Cancellation policy
- Available dates
- Current availability
On mobile:
Use horizontally scrollable/swipeable cards/table.
On desktop:
Use a side-by-side comparison table.
Do NOT build AI comparison or ranking.
Do NOT tell customers which trip is “best.”
Simply display factual differences.
## 10. LIVE INVENTORY
This is the most important technical feature.
Each departure needs:
- departure_id
- trip_id
- departure datetime
- allocated seats
- confirmed seats
- temporarily held seats
- available seats
- status
Formula:
AVAILABLE = ALLOCATED - CONFIRMED - ACTIVE HOLDS
Example:
Allocated = 10
Confirmed bookings = 4
Active checkout holds = 2
Available = 4
## 11. AGENCY INVENTORY CONTROL
Agencies can update their allocated inventory.
Example:
Current allocation:
10 seats.
Agency wants to increase:
10 → 15
Allowed.
Agency wants to decrease:
10 → 7
Allowed only if:
7 >= confirmed seats + active holds
Example:
Confirmed = 6
Active holds = 2
Minimum allowable allocation = 8.
Agency cannot decrease inventory below 8.
The backend must enforce this.
Do NOT rely only on frontend validation.
## 12. CHECKOUT INVENTORY HOLD
When a customer enters checkout:
Temporarily reserve their selected seats.
Use a:
10-minute hold
Example:
Available inventory = 3.
Customer A selects 2.
During checkout:
Available inventory for other users becomes:
If Customer A pays:
Hold → Confirmed.
If Customer A abandons checkout or payment fails:
After 10 minutes:
Hold expires.
Seats return to inventory.
## 13. INVENTORY CONCURRENCY
This must be handled correctly.
Example:
Only 1 seat remains.
Customer A and Customer B both attempt to purchase it simultaneously.
The system must allow only ONE successful booking.
Use proper database transaction handling.
Possible technical methods include:
- Database transactions
- Atomic update
- Row-level locking
- Conditional inventory updates
Choose the appropriate approach for the selected stack.
The system must NEVER depend solely on the frontend number shown to users.
## 14. CHECKOUT
Checkout should be extremely simple.
Lead Traveler
Collect:
- Full name
- Email
- Phone/WhatsApp
- Nationality
Booking
- Trip
- Departure
- Number of travelers
Additional travelers
Collect only:
- Full name
- Adult / child
Do not request passport/ID information unless a specific trip requires it.
Make trip-specific additional fields possible later.
## 15. ACCOUNTS
Tourists do NOT need accounts to browse.
They can:
- Browse
- Search
- View trips
- Compare
- View agencies
without logging in.
At booking, create the minimum necessary booking identity.
Do not create a complex registration flow.
Possible implementation:
Customer enters email/phone during checkout.
Booking is connected to that identity.
Later they can access booking using:
- Magic link
- Booking reference + email/phone
- Lightweight login
Do not require Google/Apple login for this pilot.
## 16. PAYMENT
Currency:
EGP only.
The platform charges:
0% commission during pilot.
Customer pays:
Agency's normal listed price × number of travelers.
Example:
Agency price:
EGP 3,000/person.
2 travelers:
Customer total = EGP 6,000.
Platform revenue in pilot = EGP 0.
IMPORTANT:
Payment architecture must be modular because the legal/payment structure is still being validated.
Separate:
- Booking
- Payment
- Refund
- Agency settlement
Do not tightly couple them.
## 17. PAYMENT STATES
Use:
- CREATED
- PENDING
- PAID
- FAILED
- REFUND_PENDING
- REFUNDED
Do not invent dozens of states.
## 18. AGENCY SETTLEMENT
Use a separate settlement record/status.
Possible statuses:
- NOT_ELIGIBLE
- ELIGIBLE
- PROCESSING
- SETTLED
- HELD
Current intended rule:
Agency becomes eligible for settlement:
24 hours before trip departure.
However:
Do NOT automatically transfer money until the legal/payment structure has been approved by management.
The Admin should initially be able to mark:
Settlement Completed
manually.
## 19. CANCELLATION POLICY
Tourist cancellation:
More than 24 hours before trip
Refund:
100%
Inside 24 hours
Refund:
0%
Agency cancellation:
100% refund regardless of timing.
Store:
- Cancellation initiator
- Cancellation time
- Reason
- Refund status
Possible initiators:
- Customer
- Agency
- Admin
## 20. BOOKING STATUSES
Keep booking states simple:
- CHECKOUT_HOLD
- PAYMENT_PENDING
- CONFIRMED
- COMPLETED
- CUSTOMER_CANCELLED
- AGENCY_CANCELLED
- ADMIN_CANCELLED
Refund status remains separate.
Settlement status remains separate.
Do not mix all states into one field.
## 21. BOOKING CONFIRMATION PAGE
After successful payment show:
Booking Confirmed
Include:
- Booking reference
- Trip name
- Agency
- Departure date/time
- Number of travelers
- Total paid
- Pickup information
- Main itinerary
- Cancellation rule
- Support button
Customer should be able to save/share the confirmation.
## 22. CUSTOMER SUPPORT
Customer support is currently handled personally by the founder.
Do NOT build a customer-support system.
Use:
WhatsApp Business
Add:
Contact Support
on:
- Trip page
- Confirmation
- Booking management
- Cancellation page
Pre-populate the message where possible.
Example:
“Hi, I need help with booking #BK-00231.”
Do not reveal agency WhatsApp/phone.
## 23. AGENCY PORTAL
Keep this extremely minimal.
Agency Login
Secure agency login.
Dashboard
Only show useful information:
- Upcoming departures
- Remaining inventory
- Recent bookings
My Trips
View published trips.
No advanced editing required initially because our team creates the listing.
Inventory
Agency can:
- Select departure
- Increase seats
- Decrease unsold seats
System must enforce booking/hold constraints.
Bookings
Show:
- Booking reference
- Trip
- Departure
- Number of travelers
- Status
Avoid exposing more personal customer information than necessary.
## 24. ADMIN PANEL
Admin needs:
Agencies
- Create
- Edit
- Approve
- Suspend
- Disable
Trips
- Create
- Edit
- Publish
- Unpublish
Media
- Upload photos/videos
- Delete media
Departures
- Create
- Edit
- Cancel
- Set inventory
Bookings
Search/filter by:
- Booking reference
- Customer
- Agency
- Trip
- Date
- Status
Payments
See:
- Pending
- Paid
- Failed
- Refund pending
- Refunded
Settlement
See:
- Not eligible
- Eligible
- Settled
Admin can manually mark settlement.
## 25. ASSISTED AGENCY ONBOARDING
Do NOT build a complex agency signup wizard.
Our team will recruit and onboard agencies manually.
Admin creates:
- Agency profile
- Verification information
- Trips
- Media
- Departure dates
- Initial inventory
The agency receives login credentials afterward.
Agency mainly uses the portal to manage inventory and monitor bookings.
## 26. WEBSITE DESIGN SYSTEM
The business name and logo are NOT finalized yet.
Therefore:
Use a temporary text logo / placeholder brand name.
The brand name must be stored/configured centrally so we can change it quickly tomorrow without redesigning the site.
Do NOT build the interface around a temporary logo.
## 27. COLOR PALETTE
Use the following temporary/foundation brand system.
Primary — Deep Mediterranean Blue
#163B5C
Use for:
- Header
- Main buttons
- Primary navigation emphasis
- Selected states
- Important headings
- Trust-related interface elements
This is the dominant brand color.
## Secondary — Modern Teal
#2B8C87
Use for:
- Secondary controls
- Destination accents
- Hover states
- Small interface highlights
- Links where appropriate
Do not overuse.
## CTA / Accent — Warm Amber
#E7A33E
Use selectively.
Examples:
- Important booking emphasis
- Limited highlighted actions
- Availability/attention indicators where appropriate
Do NOT make every button amber.
Primary booking buttons can remain deep blue if that produces stronger accessibility.
Sand Neutral
#E7D8BE
Use sparingly for:
- Small decorative areas
- Destination/category highlights
- Warm cards/background elements
Do not use as the main page background.
Main Background
#FAF9F6
Warm off-white.
Use as the primary website background.
Surface / Cards
Use:
#FFFFFF
Cards, forms, modals and comparison surfaces.
Main Text
#20262D
Use instead of pure black for most body text.
Secondary Text
#68727D
Use for:
- Metadata
- Supporting information
- Labels
- Secondary descriptions
Maintain accessibility.
Success / Verified
#2F7A58
Use for:
- Verified provider
- Payment successful
- Booking confirmed
- Positive status
Error / Destructive
#B84C4C
Use for:
- Failed payment
- Errors
- Cancellation
- Destructive actions
28. DESIGN PRINCIPLES
Visual style should be:
- Clean
- Modern
- Trustworthy
- Travel-oriented
- Lightweight
- Photography-first
- Easy to scan
- Mobile-first
Avoid:
- Huge gradients
- Excessive animations
- Glassmorphism
- Overly decorative cards
- Egyptian clichés
- Pyramids as UI decoration
- Gold-heavy design
- Tourism-agency-style visual clutter
Our trip photography should provide most of the visual excitement.
The interface itself should stay relatively neutral.
## 29. TYPOGRAPHY
Use a clean, modern sans-serif.
Preferred:
Inter
Fallback:
system-ui / Arial / sans-serif.
Keep typography hierarchy simple.
Example:
H1:40–48px desktop / 30–34px mobile
H2:28–32px desktop / 24–28px mobile
Body:16px
Small:14px
Avoid very small text.
## 30. BUTTON SYSTEM
Primary button:
Deep Blue #163B5CWhite text.
Examples:
- Reserve Now
- Continue to Payment
- Confirm
Secondary button:
White backgroundDeep blue border/text.
Examples:
- Compare
- View Agency
Destructive:
Muted red.
Buttons must have clear hover/focus/disabled/loading states.
## 31. MOBILE-FIRST REQUIREMENT
The website must be designed primarily for mobile.
Test common widths:
- 360px
- 390px
- 430px
Then tablet and desktop.
Important:
A tourist must be able to complete the entire booking journey comfortably with one hand on a phone.
## 32. RESPONSIVE COMPARISON
Desktop:
Traditional table.
Mobile:
Horizontally swipeable comparison cards/table.
Do not shrink the desktop table until text becomes unreadable.
## 33. MEDIA PERFORMANCE
Travel media can become very heavy.
Implement:
- Responsive images
- Lazy loading
- Image compression
- Optimized formats where appropriate
- Video thumbnails rather than automatically loading videos
- CDN/storage optimization
Do not autoplay large videos on mobile.
Website speed is more important than fancy media.
## 34. BASIC SEO
Do enough SEO that trip pages can later be indexed.
Each trip should have:
- Unique URL
- Page title
- Meta description
- Open Graph title
- Open Graph description
- Social image
- Canonical URL where appropriate
Possible structure:
/trips/hurghada-desert-safari
/agencies/example-agency
/destinations/hurghada
Do not spend days building advanced SEO tooling.
## 35. SECURITY
Implement basic production security.
Required:
- Proper password hashing
- Role-based authorization
- Server-side validation
- Sanitized user input
- Secure sessions/tokens
- Rate limiting where appropriate
- CSRF protection where applicable
- Secure file upload rules
- Protected agency documents
- Admin actions protected by role
- Secrets stored in environment variables
Never expose agency verification documents publicly.
## 36. AUDIT LOGS
At minimum log important operations:
- Inventory changed
- Trip published/unpublished
- Booking cancelled
- Payment status changed
- Refund status changed
- Agency disabled
- Settlement marked complete
Record:
- User/admin
- Time
- Old value
- New value where relevant
This will help us debug real operational problems during the pilot.
## 37. ERROR HANDLING
Customer-facing errors should be understandable.
Avoid:
“500 Internal Server Error.”
Use:
“Something went wrong. Your card was not charged. Please try again.”
For inventory:
“Only 2 seats are still available for this departure.”
For expired checkout:
“Your seat reservation expired. Please check availability again.”
## 38. ANALYTICS
Do NOT build an analytics dashboard.
But install basic event tracking if easy.
Track:
- Homepage visit
- Trip viewed
- Agency viewed
- Compare started
- Compare completed/viewed
- Checkout started
- Checkout abandoned
- Payment attempted
- Payment successful
- Booking confirmed
- Cancellation requested
These events will be extremely useful after launch.
## 39. OPERATIONS DATA
We need to learn from real-world failures.
Therefore Admin should be able to add a basic:
Internal booking note
Example:
“Agency changed pickup time.”
“Customer requested vegetarian meal.”
“Inventory conflict.”
“Agency answered late.”
Do not overbuild this.
A simple note field is enough.
## 40. OUT OF SCOPE
DO NOT build:
- Native iOS app
- Native Android app
- PWA unless trivial
- AI recommendations
- Recommendation algorithm
- Loyalty system
- Referral engine
- Advanced promotions
- Social feed
- User-generated video feed
- GPS tracking
- Live driver tracking
- Automated dispute system
- Automatic agency scoring
- Advanced agency analytics
- Advanced admin analytics
- Full CRM
- Multi-currency
- Multiple languages unless trivial
- Direct tourist-to-agency chat
- Complex customer profiles
- Complex wishlists
- Full accounting
- Automatic supplier payouts unless specifically approved
- Anything else not explicitly included above
If unsure whether to build something:
ASK BEFORE IMPLEMENTING IT.
## 41. PRIORITY ORDER
If time becomes constrained before October 7, build in this order:
P0 — Cannot launch without it
- Trip database
- Departure database
- Live inventory
- Inventory concurrency
- Trip pages
- Checkout
- EGP payment
- Booking confirmation
- Admin trip/departure/inventory management
- Mobile responsiveness
P1 — Very important
- Agency profiles
- Agency inventory portal
- Comparison
- Basic search/filtering
- Cancellation/refund flow
- Support button
P2 — If time remains
- Reviews
- More advanced SEO
- Additional filtering
- Minor animations
- Cosmetic improvements
Do NOT sacrifice P0 reliability for P2 features.
## 42. DEVELOPMENT TIMELINE
Because launch is October 7, development must be extremely disciplined.
Days 1–2
Foundation:
- Stack
- Database
- Authentication for admin/agency
- Core project structure
- Deployment/staging
- Design tokens/colors
Days 3–4
Marketplace content:
- Agency model
- Trip model
- Departure model
- Admin CRUD
- Public trip pages
Days 5–6
Inventory:
- Allocated inventory
- Live availability
- Agency inventory update
- Concurrency protection
Days 7–8
Booking:
- Checkout
- Seat hold
- Traveler data
- Booking creation
- Expiration/release logic
Days 9–10
Payment:
- EGP payment integration
- Payment states
- Confirmation
- Failure handling
If final payment provider is not ready, build the interface/adaptor and implement the approved fallback method.
Day 11
Comparison:
- Select up to three
- Desktop table
- Mobile responsive comparison
Day 12
Agency portal + support + cancellation.
Day 13
Full testing.
Test:
- Mobile
- Desktop
- Multiple simultaneous booking attempts
- Failed payment
- Expired checkout
- Cancellation
- Inventory reduction
- Agency changes inventory
- Admin changes inventory
Day 14
Production deployment.
Then freeze development except for critical bugs.
## 43. REQUIRED TEST SCENARIOS
Before launch, demonstrate these scenarios successfully.
Test 1
10 seats available.
Customer buys 2.
Result:
8 remain.
Test 2
Only 1 seat available.
Two customers attempt to buy simultaneously.
Only one succeeds.
Test 3
Customer holds 3 seats but abandons checkout.
After 10 minutes:
3 seats return.
Test 4
Customer payment fails.
Inventory returns.
No confirmed booking.
Test 5
Agency attempts to reduce inventory below booked + held seats.
System prevents it.
Test 6
Agency adds 5 additional seats.
Availability updates immediately.
Test 7
Customer cancels more than 24 hours before trip.
Refund eligibility = 100%.
Test 8
Customer cancels inside 24 hours.
Refund eligibility = 0%.
Test 9
Agency cancels.
Refund eligibility = 100%.
Test 10
Customer compares three trips on mobile.
Interface remains readable and usable.
## 44. LAUNCH SUCCESS CRITERIA
The website is ready when a real tourist can:
Open website
→
Find a real trip
→
Understand exactly what is included
→
See the actual provider
→
Compare alternatives
→
Select a real departure
→
See real inventory
→
Reserve seats
→
Pay in EGP
→
Receive immediate confirmation
and the agency/admin side correctly receives and reflects the booking.
That is the product.
Anything beyond that is secondary.
## 45. DEVELOPMENT PHILOSOPHY
Remember:
This pilot exists to discover operational problems.
Do not automatically automate every manual process.
We WANT to learn:
- What customers ask
- What agencies forget
- Where inventory fails
- Where cancellations create issues
- What support is needed
- What information listings are missing
- What causes checkout abandonment
- What trips sell
- What trips don't sell
After the first real bookings, we will decide what technology deserves to be built next.
Build the smallest reliable system that allows us to learn those things by October 7.