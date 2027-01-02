import { type Answers, type Doing, type Stop, type Typed, typedKey } from "./answers";
import { DAY_PLAN, LIMITS } from "./lists";

// Spec 0035 (owner, 2026-12-31): a public trip's answers in the shape the form asks for now. Drafts and
// live trips written before keep working: they open with the same meaning in the new questions, and
// nothing in the database is rewritten until the agency saves or publishes. An offer keeps its shape.

/** The words of an entry ticket that an older public trip asked as its own question. */
export const ENTRY_TICKET = "Entry ticket";
export const ENTRY_TICKET_GATE = "Entry ticket at the gate";

/**
 * A public trip's answers, older ones read in today's questions:
 * - one departure city and meeting point become the first of a list;
 * - "the trip is mainly about this place" is no longer asked, and the plan's order leads instead;
 * - an entry ticket paid at the gate becomes an activity every traveler pays for when booking, and a
 *   ticket in the price or a free entry is no longer said (owner: the activities say it now);
 * - a priced activity says it is optional, as it was, and whether Egyptians pay what everyone pays.
 * Running it twice changes nothing.
 */
export function upgradeAnswers(answers: Answers): Answers {
  const next: Answers = { ...answers };
  if (next.city !== undefined) {
    next.cities ??= [next.city];
    delete next.city;
  }
  if (next.meetingPoint !== undefined) {
    next.meetingPoints ??= [next.meetingPoint];
    delete next.meetingPoint;
  }
  if (next.stops) next.stops = asDays(next.stops.map(upgradeStop), next.length === "overnight");
  // Spec 0040: a public trip no longer asks about a shop or the drinks.
  delete next.shopping;
  delete next.drinks;
  return next;
}

/**
 * Spec 0040 (owner 2027-01-02): a public trip's plan has no places. The places of each day become that
 * day's one stop, with their activities in the plan's order: listed ones, then the agency's own.
 */
function asDays(stops: Stop[], overnight: boolean): Stop[] {
  if (stops.every((stop) => stop.place === DAY_PLAN)) return stops;
  const days = [...new Set(stops.map((stop) => (overnight ? (stop.day ?? 1) : 1)))].sort(
    (x, y) => x - y,
  );
  return days.map((day) => {
    const on = stops.filter((stop) => (overnight ? (stop.day ?? 1) : 1) === day);
    const doing: Doing[] = [];
    const typed: Typed[] = [];
    for (const stop of on) {
      for (const item of stop.doing) {
        if (!doing.some((other) => other.id === item.id) && doing.length < LIMITS.doing) {
          doing.push(item);
        }
      }
      for (const item of stop.typed ?? []) {
        const taken = typed.some((other) => typedKey(other.text) === typedKey(item.text));
        if (!taken && typed.length < LIMITS.typed) typed.push(item);
      }
    }
    return {
      place: DAY_PLAN,
      ...(overnight ? { day } : {}),
      doing,
      ...(typed.length > 0 ? { typed } : {}),
    };
  });
}

function upgradeStop(stop: Stop): Stop {
  const rest = { ...stop };
  const { ticket, ticketEgp } = stop;
  delete rest.main;
  delete rest.ticket;
  delete rest.ticketEgp;
  let typed: Typed[] = (rest.typed ?? []).map(upgradePrice);
  // Before spec 0035 a stop had at most 3 typed activities, so the ticket always fits; where the
  // agency had typed an "Entry ticket" already, the gate ticket keeps a name of its own.
  if (ticket === "extra" && ticketEgp !== undefined && typed.length < LIMITS.typed) {
    const taken = (text: string) => typed.some((item) => typedKey(item.text) === typedKey(text));
    const text = taken(ENTRY_TICKET) ? ENTRY_TICKET_GATE : ENTRY_TICKET;
    if (!taken(text)) {
      typed = [...typed, { text, cost: "extra", optional: "no", samePrice: "yes", egp: ticketEgp }];
    }
  }
  return {
    ...rest,
    doing: rest.doing.map(upgradePrice),
    ...(typed.length > 0 ? { typed } : {}),
  };
}

/**
 * Before spec 0035 every priced activity was one travelers chose, and an empty second price meant one.
 * Only an item with a price and neither answer is that old: today's form and the trip helper (spec
 * 0038) ask who pays a price before they keep it, and what is not answered yet stays a question.
 */
function upgradePrice<T extends Doing | Typed>(item: T): T {
  const old =
    item.cost === "extra" &&
    item.egp !== undefined &&
    item.optional === undefined &&
    item.samePrice === undefined;
  if (!old) return item;
  const next: T = { ...item, optional: "yes" };
  const same = next.foreignEgp === undefined || next.foreignEgp === next.egp;
  next.samePrice = same ? "yes" : "no";
  if (same) delete next.foreignEgp;
  return next;
}
