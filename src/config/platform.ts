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
  /** Agency settlement becomes eligible this long before departure. */
  settlementEligibleHoursBeforeDeparture: 24,
} as const;
