// Spec 0013 round 4, AC-14: what the phone sticky bar's single button says and does. It never
// reserves by itself: before a date it opens the booking sheet ("Check availability"), after a date it
// opens the sheet again so the tourist confirms there ("Continue"), and with no bookable dates it is off.

export type BookingBarState = "none" | "choose" | "continue";

export function bookingBarState(input: {
  departures: number;
  dateChosen: boolean;
}): BookingBarState {
  if (input.departures === 0) return "none";
  return input.dateChosen ? "continue" : "choose";
}

/** The message key under `trip.booking` for each state. */
export const BOOKING_BAR_LABEL: Record<
  BookingBarState,
  "noDates" | "checkAvailability" | "continue"
> = {
  none: "noDates",
  choose: "checkAvailability",
  continue: "continue",
};

/** How many date buttons show before "Show more dates" (AC-16). */
export const DATES_SHOWN_FIRST = 8;
