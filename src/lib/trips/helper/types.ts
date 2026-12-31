import type { AnswerId, Answers, Meal, Stop } from "@/lib/trips/standard/answers";

/** One thing the text says (spec 0038). It goes into the draft at once, unless it changes an answer. */
export type Proposal = {
  key: string;
  /** The agency's own words it came from. */
  said: string[];
} & (
  | { kind: "answer"; id: AnswerId; given: Answers }
  | { kind: "stop"; stop: Stop }
  | { kind: "meal"; meal: Meal }
  | {
      /** An activity's own price, apart from the activity: another text may change only the price. */
      kind: "activityPrice";
      /** `placeKey` of its stop, and the activity's words. */
      place: string;
      activity: string;
      egp: number;
      /** Set when Egyptians and everyone else pay different prices. */
      foreignEgp?: number;
    }
);

/** A text is read in two halves at once: the short answers, and the plan with its meals. */
export const PARTS = ["answers", "plan"] as const;
export type Part = (typeof PARTS)[number];

export type Reading = {
  proposals: Proposal[];
  /** Questions the text answers in two ways: nothing is proposed, the agency is asked. */
  unclear: AnswerId[];
  /** The half that could not be read this time, so the chat says so and offers to try it again. */
  missed: Part | null;
};
