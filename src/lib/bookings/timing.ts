// Timing settings of the checkout flow (spec 0004 configuration).

/** The return page asks our server this often (AC-27). */
export const RETURN_POLL_MS = 2_000;
/** From this long after the return, a still pending payment is looked up at XPay (AC-27). */
export const RETURN_LOOKUP_AFTER_MS = 5_000;
/** At most one provider lookup per payment this often, whoever asks (AC-27). */
export const LOOKUP_MIN_INTERVAL_SECONDS = 5;
/** The return page stops waiting and says we will email (AC-27). */
export const RETURN_GIVE_UP_MS = 60_000;

/** The recheck asks about payments still pending this long after creation (AC-30). */
export const RECHECK_PENDING_AGE_MINUTES = 35;
/** The recheck asks about payments we failed ourselves this far back (AC-30). */
export const RECHECK_FAILED_LOOKBACK_HOURS = 48;
/**
 * XPay's integration rules forbid polling sessions (spec 0015). A PENDING payment is looked up once
 * after its session ended, then at most this often until it settles.
 */
export const RECHECK_PENDING_REPEAT_HOURS = 6;
/** A payment we failed ourselves gets one more lookup this long after it failed (spec 0015). */
export const RECHECK_FAILED_SECOND_LOOK_HOURS = 24;
/** Rows read per kind before choosing the ones due a lookup (spec 0015). */
export const RECHECK_SCAN = 500;
/** A refund request without an XPay id is retried after this long (AC-24, AC-30). */
export const REFUND_RETRY_AFTER_MINUTES = 5;
/** XPay keeps idempotency keys 24 hours: no retry with the same key after that (AC-24). */
export const REFUND_RETRY_WINDOW_HOURS = 24;
/** Unsent emails are retried for bookings confirmed or refunded this recently (AC-29). */
export const EMAIL_RETRY_DAYS = 3;
/** At most this many items of each kind per recheck run (AC-30). */
export const RECHECK_BATCH = 50;
/** A payment left CREATED this long is failed by the next attempt (AC-21, in the database too). */
export const STALE_CREATED_SECONDS = 60;

/**
 * Abandoned checkout details are erased this many days after their hold ended (AC-17). The database
 * owns the job: the number is written in the `checkout_holds` migration's pg_cron call, and
 * timing.test.ts keeps the two equal.
 */
export const ABANDONED_DETAILS_RETENTION_DAYS = 7;
