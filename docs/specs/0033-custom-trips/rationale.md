# 0033. Custom trips: why this design

The build spec is [index.md](index.md). This file records the reasoning and is not needed to build.

## Context

> ⚠️ Premise note: the brief (§45) asks to learn from real bookings before adding technology, and `main` has
> been frozen to fixes since 2026-12-22. This is a large feature on a site that is still collecting its
> first real listings. The danger is a request that reaches few agencies and gets no answer, which looks
> worse than having no feature. The owner chose to go ahead (2026-12-30); the switch and its test mode
> exist so that it opens only when enough agencies answer.

Today a customer can only buy a trip that an agency already published, on a date it already opened. Somebody
with a fixed date, small children, or two cities in mind leaves without a word, and nobody learns why.

The forces:

- **Bookings are built around a trip and a date.** A booking row points to both, and seats, refunds, payouts,
  emails, and reviews read them. Bookings and payments are never deleted.
- **Published means public.** About twenty database functions and rules treat `published` as "anyone may read this".
- **The owner wants losing offers deleted**, not hidden.
- **Private data (rule 3).** An agency must not learn who the customer is before a paid booking.
- **Email is scarce.** Resend's free plan sends 100 a day, and every one was already promised.
- **Two tabs exist.** A customer can open two offers and pay for both.

## Options considered

### Option 1: an offer is a trip from the start

Each offer is a row in `trips` with a hidden flag, using the existing drafts, photo boxes, and dates.

**Pros**:
- Least new code. The form, photos, and page work as they are.

**Cons**:
- Every place that reads trips must remember to leave offers out. One miss shows a customer's private offer to the public.
- Many rows that are created only to be deleted, in the table that search and the sitemap read.
- The photo check and publish rules of spec 0031 would need exceptions throughout.

### Option 2: offers in their own tables, a private trip at Book (chosen)

Offers live apart. When the customer taps Book, the server copies the offer into a trip with the new status `private`, and the normal checkout takes over.

**Pros**:
- An offer cannot leak, because public code never looks at its tables.
- Losing offers are really deleted, since almost none ever had a booking.
- A new status is left out by every existing `published` check without touching it.

**Cons**:
- The offer is copied once, so the copy must be right and is tested.
- The form's code must serve two kinds of owner, a trip and an offer.

### Option 3: a request board, and agencies publish a normal trip

Agencies see requests, publish an ordinary public trip that fits, and send its link.

**Pros**:
- Very small build: one form, one list, one email.

**Cons**:
- A trip for one family would be public, and strangers could take its seats.
- The photo check delays every answer.
- It is not what the owner asked for: no private offers, no comparing, nothing deleted.

## Rationale

Option 2 costs one careful copy step and buys the two things that matter most here: offers that cannot leak
and losing offers that can truly be deleted. Option 1 looks cheaper, but its safety would depend on every
present and future query remembering a filter. Option 3 fails the request.

**Why the trip is created at Book, not at payment.** The hold, the total, and the refund path all need a trip
and a date before XPay is called. Creating them later would mean a second payment path, which rule 4 exists to avoid.

**Why deletion runs just after the confirmation.** Deleting several offers inside the transaction that confirms
a payment would lock other dates while the payment waits, and two tabs could block each other. The request
becomes `BOOKED` inside that transaction, which already closes every other offer. The deletion follows in
seconds, and the hourly job repeats it if it failed.

**Why each version gets its own frozen copy.** Updating one trip in place would mix two versions: an old payment could
confirm new content at an old price. A frozen copy per version, with its date cancelled when the offer changes, lets the
refund rule that already exists do the work.

**Why wishes can be changed and facts cannot.** Date, group, city, length, and places define the trip. Activities
and place to sleep are preferences: locking them would leave a customer without offers when one activity is
not possible that week. The page says plainly where an offer differs.

**Why own activities get a yes or no.** Spec 0031 keeps agency free text off every page. The customer's own words
can come back to that same customer, so the agency only answers "in the price", "extra", or "not possible".

**Why the checkout email is fixed.** My bookings finds bookings by the account's email. A different address typed at
checkout would make the paid trip vanish from the place the owner asked for.

**Group price.** It is stored as its own column instead of dividing by the number of people, because 7,000 for three
travelers has no exact price per person, and rule 2 forbids showing an invented one.

**Unchecked photos.** The recommendation was to reuse approved photos. The owner chose speed. The risk is limited to
one customer at a time, since these photos can never reach a public trip.

**Email room.** The recommendation was the paid Resend plan at switch on. The owner chose to take the room from sign
in codes. It holds at pilot size; the warning at 15 codes a day says when it no longer does.

## Cross check (2026-12-30)

A second model read the draft against the code and found 21 gaps, 13 of them serious. All are now in the spec with the
recommended fix (owner: "Apply the recommended fixes"). The largest: late payments for ended offers, agencies able to edit a
booked trip, booked trips missing from the portal, the offer's missing trip fields, and the form's limits on solo travelers,
several places, own activities, and group prices. The owner also decided that reviews show publicly as "Custom trip".
