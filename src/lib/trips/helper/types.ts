import type { AnswerId, Answers, Meal, Stop } from "@/lib/trips/standard/answers";

/** One thing the text says, for the agency to accept, change, or leave out (spec 0038). */
export type Proposal = {
  key: string;
  /** The agency's own words it came from. */
  said: string[];
} & (
  | { kind: "answer"; id: AnswerId; given: Answers }
  | { kind: "stop"; stop: Stop }
  | { kind: "meal"; meal: Meal }
  | {
      /** An activity's own price, confirmed apart from the activity. */
      kind: "activityPrice";
      /** `placeKey` of its stop, and the activity's words. */
      place: string;
      activity: string;
      egp: number;
      /** Set when Egyptians and everyone else pay different prices. */
      foreignEgp?: number;
    }
);

export type Reading = {
  proposals: Proposal[];
  /** Questions the text answers in two ways: nothing is proposed, the agency is asked. */
  unclear: AnswerId[];
};

const MONEY: readonly AnswerId[] = ["price", "childPrice"];
/** Prices are confirmed one by one (owner decision 3). */
export const isMoney = (proposal: Proposal): boolean =>
  proposal.kind === "activityPrice" || (proposal.kind === "answer" && MONEY.includes(proposal.id));
