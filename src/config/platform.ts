// Pilot business settings (brief §1, §12, §19). The single source for these values in app code;
// rule 6: commission is read from here, never written as a literal where money is computed.
export const platform = {
  currency: "EGP",
  /** Platform commission in basis points (100 = 1%). 0% during the pilot, configurable later. */
  commissionBps: 0,
  /** Checkout seat hold duration. */
  holdTtlMinutes: 10,
  /** Tourist cancellation earlier than this before departure → 100% refund; later → 0%. */
  freeCancellationHoursBeforeDeparture: 24,
  /**
   * Agency settlement becomes eligible this long before departure. Display only: the database holds
   * the same 24 hours in the settlement guard (spec 0009; a unit test and pgTAP pin both).
   */
  settlementEligibleHoursBeforeDeparture: 24,
  /**
   * Spec 0028: how long admins see "changed" beside an agency's replaced payout details, so they
   * check a new number with the agency before paying it.
   */
  payoutChangeWarningDays: 14,
  /** "It can take up to N days" in the cancellation email (spec 0009 AC-13; XPay timing is Q24). */
  refundDaysEstimate: 14,
  /** Online sales for a departure close this long before it leaves (spec 0004 AC-7). */
  bookingCutoffHours: 24,
  /**
   * Cancellation requests a tourist may send per booking (spec 0019 AC-12, AC-13). The database
   * enforces the same number in `private.create_cancellation_request` (`too_many_requests`).
   */
  cancellationRequestsPerBooking: 3,
  /**
   * The checkout nationality select's "Most chosen" group, in this order (spec 0013 round 4, AC-18):
   * Egypt and its main tourist source markets. The owner may edit the list.
   */
  commonNationalities: ["EG", "SA", "DE", "GB", "IT", "RU", "US", "FR"],
  /** Travelers per booking, every person a seat (AC-9). */
  maxTravelersPerBooking: 10,
  /** Reserve Now limits per network address (AC-12). */
  holdRateLimit: { attempts: 5, windowMinutes: 10, maxActive: 2 },
  /** Payments per booking that reach the provider (AC-21). */
  maxPaymentAttempts: 3,
  /** A retry after the one hold extension needs at least this much hold left (AC-21). */
  minPayWindowMinutes: 3,
  /**
   * Payment starts per network address (G1 review 2026-10-11): on top of 3 per booking, this bounds
   * card testing across many bookings from one place (2 holds × 3 attempts fit).
   */
  paymentRateLimit: { attempts: 6, windowMinutes: 10 },
  /**
   * Spec 0032 (promo codes): code checks per network address, and wrong codes per booking, in a
   * window. Together they stop anyone guessing codes.
   */
  promoRateLimit: {
    address: { attempts: 10, windowMinutes: 10 },
    wrongPerBooking: { attempts: 5, windowMinutes: 10 },
  },
  /**
   * Spec 0038 (trip helper): texts the AI reads in a UTC day, for one agency and for all of them. The
   * total keeps us near Cloudflare's free amount, which starts again at the same hour.
   */
  tripHelperLimit: {
    agency: { attempts: 10, windowMinutes: 24 * 60 },
    everyone: { attempts: 40, windowMinutes: 24 * 60 },
  },
  /** Failed booking link checks per network address (AC-28). */
  bookingLinkFailureLimit: { attempts: 30, windowMinutes: 10 },
  /**
   * Spec 0022 (security review 2026-12-11): review posts, edits, and deletes per booking, counted
   * after the booking opened; the database also caps a booking at 3 reviews in all.
   */
  reviewWriteRateLimit: { attempts: 10, windowMinutes: 60 },
  /**
   * Tourist sign in (spec 0012 AC-3, AC-9): code requests per network address and per email in a
   * window, and the fixed time the generic answer takes, so it never depends on the email.
   * `cap` (AC-9b, owner 2026-12-06; 30 a day since 2026-12-30, spec 0033): sign in emails for everyone together, per clock hour and per UTC
   * day, with a team warning from `warnAt` in a day. Sized for Resend's free plan (100 emails a day
   * for all of Leal's mail, booking emails included); raise all three with a paid plan. The hourly
   * cap leaves the team about an hour between the warning and the daily cap.
   * `bookingLinkHours` (spec 0020, owner 2026-12-10): how long the confirmation email's "Sign in and
   * save my details" button works after the email is sent (once only). Whole hours, 1 to 24.
   */
  /** Spec 0037: "Continue with Google" starts per address (no email is sent, so no email cap). */
  googleSignIn: { attempts: 10, windowMinutes: 10 },
  touristSignIn: {
    request: { ip: 5, email: 3, windowMinutes: 10 },
    cap: { hour: 20, day: 30, warnAt: 15 },
    answerMs: 1500,
    bookingLinkHours: 1,
  },
  /**
   * Tourist passwords (spec 0029 part B). `signIn`: wrong passwords per email from one address, and
   * from all addresses, before password sign in locks for the rest of the window (the emailed code
   * keeps working), attempts per address, and the fixed time a wrong answer takes, so it never says
   * whether the email has an account. `codeMinutes`: how recently a code must have been typed to
   * add, change, or remove the password. `change`: changes per account.
   */
  touristPassword: {
    signIn: {
      failuresPerEmail: 5,
      failuresAllAddresses: 20,
      perAddress: 30,
      windowMinutes: 15,
      failureAnswerMs: 1000,
    },
    codeMinutes: 15,
    change: { attempts: 5, windowMinutes: 60 },
  },
  /**
   * Staff sign in (spec 0023 AC-3): failed attempts per email before its sign in locks for the rest
   * of the window, and attempts per network address. The authenticator protects admins elsewhere.
   */
  staffSignIn: {
    failuresPerEmail: 5,
    failuresAllAddresses: 50,
    perAddress: 30,
    windowMinutes: 15,
  },
  /**
   * Caps on staff emails sent through Resend (spec 0023 AC-12). Resend's free plan sends 100 a day:
   * the tourist sign in cap (`touristSignIn.cap.day`), these three, and `customTrips.emails` must stay at or
   * under 70 together, so 30 are always left for booking emails (unit tested). Notices (sign in paused, new device, security
   * change) and reset links count separately, so notices can never use up the reset links. Admins'
   * notices have their own budget, so strangers and agency logins can never drop an admin's new
   * device warning (security review, 2026-12-13); one admin gets at most 3 a day too, so 6 a day
   * covers two admins. One login gets at most 3 notices a day, so no single login can use up everyone's
   * notices. At most one "sign in paused" email a login a day.
   */
  staffEmails: {
    notices: { perHour: 4, perDay: 8, perLoginPerDay: 3 },
    adminNotices: { perHour: 3, perDay: 6 },
    resetLinks: { perHour: 3, perDay: 6 },
    lockedPerDay: 1,
  },
  /**
   * "Forgot password?" for staff (spec 0023 AC-4, AC-5): requests per address and per email in an
   * hour, the fixed time every accepted request is answered after, and how long the emailed link
   * works (Supabase Auth's email link expiry, `otp_expiry` = 600 seconds, also on the cloud project).
   */
  staffPasswordReset: {
    perAddress: 10,
    perEmail: 3,
    windowMinutes: 60,
    answerMs: 1500,
    linkMinutes: 10,
  },
  /** Trips per listing page (spec 0005 AC-1). */
  listingPageSize: 12,
  /**
   * The visible trips loader reads at most this many (spec 0005 AC-17); reaching it alerts, the sign
   * to move the listing into SQL before trips go missing.
   */
  listingLoadCap: 500,
  /** Home featured row: flagged trips first, then the newest (AC-10). */
  homeFeaturedCount: 6,
  /** Home destination tiles (AC-11); 20 since owner 2026-12-22 so every destination shows (16 now). */
  homeDestinationsMax: 20,
  /** Home agencies spotlight (spec 0013 round 4, AC-21; replaced the partner agencies row). */
  homeAgenciesMax: 6,
  /**
   * Agency photos and videos (spec 0006 AC-8; 25 and 5 since 2026-12-12, owner). The database refuses
   * more (`media_limit`): its numbers live in `private.media_limit()` (migration `media_limits`).
   */
  agencyMediaPhotosMax: 25,
  agencyMediaVideosMax: 5,
  /**
   * Trip photos and videos (spec 0003 AC-5; 15 and 3 since 2026-12-12, owner). The database refuses
   * more (`media_limit`): its numbers live in `private.media_limit()` (migration `media_limits`).
   */
  tripMediaPhotosMax: 15,
  tripMediaVideosMax: 3,
  /**
   * Agency verification (spec 0006 slice 08b, brief §8): one item per requirement, labels in
   * `messages` (`admin.verification.requirements`). Approved needs every one checked (amended
   * 2026-11-20), so the database holds the same list in `private.verification_requirements()`: must
   * be equal (pinned by a unit test and pgTAP 090), and changing it is a migration; adding one must
   * also demote Approved records. Items for a removed name stay stored.
   */
  verificationRequirements: [
    "tourism_license",
    "commercial_registration",
    "company_identity",
    "office_contact",
    "authorized_representative",
  ],
  /** A verification document's limit; must equal the `verification` bucket and the item guard. */
  verificationDocumentMaxBytes: 10 * 1024 * 1024,
  /** Lifetime of the signed link that opens a verification document (AC-17). */
  verificationSignedUrlSeconds: 60,
  /** Trip comparison (spec 0008): trips compared, and how much of each list the table shows. */
  compareMax: 3,
  compareDatesShown: 3,
  compareActivitiesShown: 5,
  compareInclusionsShown: 8,
  /** Agency portal lists (spec 0007 AC-5, AC-8) and the dashboard's two sections (AC-3). */
  portalPageSize: 25,
  portalDashboardItems: 5,
  /**
   * Days after departure that an agency still sees the lead traveler's name and phone (spec 0007
   * AC-9). Display text only: the database holds the real 168 hours in `api.agency_bookings`.
   */
  agencyContactDays: 7,
  /** Search text limits (AC-4). */
  searchMaxLength: 80,
  searchMaxWords: 6,
  /**
   * Guest display currencies (spec 0005 slice 06b, AC-20; 31 since spec 0016 AC-11): an estimate
   * under the EGP price, never charged. Must equal the `fx_rates.currency` check and the bounds in
   * `api.apply_fx_rates`; adding one is a migration. The Popular five come first, the rest are sorted
   * by name in the page's language.
   */
  displayCurrencies: [
    "USD",
    "EUR",
    "GBP",
    "SAR",
    "AED",
    "AUD",
    "BHD",
    "BRL",
    "CAD",
    "CHF",
    "CNY",
    "CZK",
    "DKK",
    "HUF",
    "INR",
    "JOD",
    "JPY",
    "KRW",
    "KWD",
    "KZT",
    "MAD",
    "NOK",
    "OMR",
    "PLN",
    "QAR",
    "RON",
    "RUB",
    "SEK",
    "TRY",
    "UAH",
    "ZAR",
  ],
  /** The currency window's Popular row after EGP (spec 0016 AC-10). */
  popularCurrencies: ["USD", "EUR", "GBP", "SAR", "AED"],
  /** Estimates hide when the feed's last update is older than this (AC-23). */
  ratesMaxAgeDays: 3,
  /**
   * Custom trips (spec 0033): what a customer may ask for. The database holds the same numbers
   * (migration `custom_trip_requests`; a unit test compares them), so changing one is a migration.
   * `openDays`: how long a request takes offers, never later than `closingDays` before the trip;
   * extending adds `openDays` once. `flexibleDays`: how far an offer's date may move when allowed.
   */
  customTrips: {
    maxPeople: 10,
    maxChildAge: 17,
    maxNights: 14,
    leadDays: 4,
    maxDaysAhead: 365,
    openDays: 7,
    closingDays: 2,
    flexibleDays: 3,
    requestsPerDay: 3,
    ownActivities: { max: 5, minLength: 2, maxLength: 60 },
    maxActivities: 20,
    budgetMax: 100_000_000,
    portalPageSize: 25,
    /** An offer's photos: how many, and the least width in pixels (any shape, spec 0035). */
    offerPhotos: { min: 3, max: 8, minWidth: 1280 },
    /**
     * Emails a UTC day through Resend (spec 0033 "Email budget"): new requests and summaries to agencies,
     * new offers to travelers. What does not fit waits for the next morning or the next hour with room.
     */
    emails: { agenciesPerDay: 14, travelersPerDay: 6 },
  },
} as const;
