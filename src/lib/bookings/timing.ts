// Timing settings of the checkout flow (spec 0004 configuration). Slice 05 adds the payment flow's
// constants here.

/**
 * Abandoned checkout details are erased this many days after their hold ended (AC-17). The database
 * owns the job: the number is written in the `checkout_holds` migration's pg_cron call, and
 * timing.test.ts keeps the two equal.
 */
export const ABANDONED_DETAILS_RETENTION_DAYS = 7;
