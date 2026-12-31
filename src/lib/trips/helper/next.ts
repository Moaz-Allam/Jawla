import type { AnswerId, Answers } from "@/lib/trips/standard/answers";
import type { TripOptions } from "@/lib/trips/standard/lists";
import {
  askedQuestions,
  openQuestions,
  type Question,
  shownClashes,
  withoutUnasked,
} from "@/lib/trips/standard/questions";

// What the chat asks next (spec 0038 AC-4, AC-5). The form's own rules decide it, never the AI, so the
// chat and the nine steps always agree on what is missing.

/** Every question still to answer or to correct, in the form's order, open ones first. */
export function leftToAsk(answers: Answers, options: TripOptions): Question[] {
  const open = openQuestions(answers, options);
  const wrong = new Set(
    shownClashes(withoutUnasked(answers, options), options).map((clash) => clash.question),
  );
  const toCorrect = askedQuestions(answers, options).filter(
    (question) => wrong.has(question.id) && !open.includes(question),
  );
  return [...open, ...toCorrect];
}

/**
 * The question after `current`: the next open one in the form's order, then the ones before it, then
 * answers that clash. `passed`: skipped in this round, offered again at the end.
 */
export function nextToAsk(
  answers: Answers,
  options: TripOptions,
  current: AnswerId | null,
  passed: ReadonlySet<AnswerId>,
): Question | null {
  const open = openQuestions(answers, options).filter((question) => !passed.has(question.id));
  const order = askedQuestions(answers, options).map((question) => question.id);
  const from = current === null ? -1 : order.indexOf(current);
  return (
    open.find((question) => order.indexOf(question.id) > from) ??
    open[0] ??
    leftToAsk(answers, options).find((question) => !passed.has(question.id)) ??
    null
  );
}
