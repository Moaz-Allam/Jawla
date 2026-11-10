import type { PiasterBounds } from "@/lib/discovery/listing";
import { egpBounds } from "@/lib/discovery/listing";
import type { ListingState } from "@/lib/discovery/params";
import { type ChosenCurrency, type DisplayCurrency, piasterBounds } from "./convert";

// Spec 0005 slice 06b, AC-24: the listing's price filter in a display currency. The URL's `cur`
// decides how `min` and `max` are read; without `cur` they are EGP. A `cur` with no fresh rate drops
// the price filter (and the page says so). The form's currency is the URL's `cur` when it applies,
// EGP while EGP bounds are set, else the visitor's chosen currency when it has a fresh rate.

export type PriceFilter = {
  /** The state the page shows: the price filter removed when it was dropped. */
  state: ListingState;
  bounds: PiasterBounds;
  dropped: boolean;
  /** The currency the price fields, chips, and hint use, and its rate (null for EGP). */
  form: { currency: ChosenCurrency; rateE10: bigint | null };
};

export function priceFilter(
  state: ListingState,
  fresh: Partial<Record<DisplayCurrency, { rateE10: bigint }>>,
  chosen: ChosenCurrency,
): PriceFilter {
  if (state.cur !== null) {
    const rate = fresh[state.cur];
    if (!rate) {
      return {
        state: { ...state, min: null, max: null, cur: null },
        bounds: { min: null, max: null },
        dropped: true,
        form: formFor(chosen, fresh),
      };
    }
    return {
      state,
      bounds: piasterBounds(state.min, state.max, rate.rateE10),
      dropped: false,
      form: { currency: state.cur, rateE10: rate.rateE10 },
    };
  }
  const hasEgpBounds = state.min !== null || state.max !== null;
  return {
    state,
    bounds: egpBounds(state),
    dropped: false,
    form: hasEgpBounds ? { currency: "EGP", rateE10: null } : formFor(chosen, fresh),
  };
}

function formFor(
  chosen: ChosenCurrency,
  fresh: Partial<Record<DisplayCurrency, { rateE10: bigint }>>,
): PriceFilter["form"] {
  if (chosen === "EGP") return { currency: "EGP", rateE10: null };
  const rate = fresh[chosen];
  return rate ? { currency: chosen, rateE10: rate.rateE10 } : { currency: "EGP", rateE10: null };
}
