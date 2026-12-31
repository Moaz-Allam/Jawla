"use client";

import {
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { ArrowUpIcon, ChatIcon, CheckIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { readTripText } from "@/lib/trips/helper/actions";
import { formatUnits } from "@/lib/fx/convert";
import {
  type Gap,
  type GapPrice,
  gapItem,
  gapKey,
  needsWholePlan,
  planGaps,
  withGap,
} from "@/lib/trips/helper/gaps";
import { HELPER_TEXT } from "@/lib/trips/helper/limits";
import { applied, fill, joined, standingOf, taken } from "@/lib/trips/helper/merge";
import { leftToAsk, nextToAsk } from "@/lib/trips/helper/next";
import {
  typedChoice,
  typedChoices,
  typedMinutes,
  typedNumber,
  typedPrice,
  typedTime,
} from "@/lib/trips/helper/typed";
import type { Part, Proposal, Reading } from "@/lib/trips/helper/types";
import { formatNumber } from "@/lib/trips/format";
import {
  type AnswerId,
  type Answers,
  answersSchema,
  typedText,
} from "@/lib/trips/standard/answers";
import { applyAnswer, toggled } from "@/lib/trips/standard/edit";
import { COSTS, JOINS, LIMITS, YES_NO } from "@/lib/trips/standard/lists";
import {
  askedQuestions,
  isAnswered,
  QUESTIONS,
  shownClashes,
  suggestedBring,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { useAnswerText } from "./answer-text";
import { useClashText } from "./check-page";
import { useLabel, useTripForm } from "./context";
import { type Choice, DurationInput, NumberInput } from "./controls";
import type { HelperProps } from "./form-frame";
import { LISTS, NUMBERS, QuestionCard, useQuestionText } from "./question-card";

// The trip helper (spec 0038), a chat like any other: the agency writes or pastes, the bot thinks, puts
// what it read into the form at once, and asks for the rest, one thing at a time. Every answer goes
// through the form's own `set`, so the chat and the nine steps share one draft. The form's rules choose
// the questions; nothing here sends the trip. The agency reads everything on the check page at the end.

/** One message, as it was said. */
type Line = {
  by: "bot" | "me";
  text: string;
  /** What was put into the form. */
  filled?: { title: string; text: string }[];
  /** Said under the message. */
  notes?: string[];
  bad?: true;
  /** Offers to read the half of the last text that failed. */
  again?: true;
  /** It was on the screen already, as the question that is now answered. */
  still?: true;
};

export type Talk = {
  lines: Line[];
  /** The greeting is over: the chat asks. */
  begun: boolean;
  /** Read, but it would change a given answer or needs another one first. */
  waiting: Proposal[];
  /** What is typed in the box. */
  text: string;
  /** The text being read now. */
  sent: string | null;
  /** The last reading, until it is in the form. */
  got: { text: string; reading: Reading } | null;
  /** The half of the last text that could not be read. */
  missed: { text: string; part: Part } | null;
  /** The question on the screen (`Ask.key`). It stays, whatever is typed, until it is answered. */
  asked: string | null;
  /** To ask although the draft may have an answer: the text gave two, or it was only begun. */
  again: AnswerId[];
  /** The question asked last, and what was skipped in this round. */
  last: AnswerId | null;
  skipped: string[];
};

export const startTalk = (): Talk => ({
  lines: [],
  begun: false,
  waiting: [],
  text: "",
  sent: null,
  got: null,
  missed: null,
  asked: null,
  again: [],
  last: null,
  skipped: [],
});

/** One question of the form, or one thing its plan still lacks. */
type Ask = { key: string; id: AnswerId; gap?: Gap };

const isolated = (words: string) => `\u2068${words}\u2069`;

export function TripChat({
  tripId,
  talk,
  setTalk,
  heading,
  photoGaps,
  onGo,
}: {
  tripId: string;
  talk: Talk;
  setTalk: Dispatch<SetStateAction<Talk>>;
} & HelperProps) {
  const { answers, set, options, w, locale } = useTripForm();
  const { answerText, proposalText, proposalTitle } = useAnswerText();
  const askText = useAskText();
  const choicesOf = useChoices();
  const message = useActionError();
  const number = (value: number) => formatNumber(value, locale);
  // What was said before the chat was opened again does not move a second time.
  const [old] = useState(talk.lines.length);
  const [live, setLive] = useState(false);
  /** The last move came from the text box, so the focus stays in it. */
  const typing = useRef(false);
  /** Says the next question after a typed message. It is always there, or a screen reader misses it. */
  const voice = useRef<HTMLParagraphElement>(null);

  const update = (change: (before: Talk) => Partial<Talk>) => {
    setLive(true);
    setTalk((before) => ({ ...before, ...change(before) }));
  };
  const say = (...lines: Line[]) => update((before) => ({ lines: [...before.lines, ...lines] }));

  // ---------------------------------------------------------------- what to ask

  const asks = asksOf(answers, options);
  const pinned = asks.known.find(({ key }) => key === talk.asked);
  // Against the draft as it is now: the agency may have been in the steps.
  const conflict = talk.waiting.find((item) => standingOf(item, answers, options) === "change");
  const asking = pinned ?? (conflict ? null : asks.next(talk));
  const stage = !talk.begun
    ? "hello"
    : asking
      ? asking.key
      : conflict
        ? `one-${conflict.key}`
        : "end";
  const askingKey = asking?.key ?? null;
  useEffect(() => {
    if (talk.begun && talk.sent === null && talk.got === null && talk.asked !== askingKey) {
      setTalk((before) => ({ ...before, asked: askingKey }));
    }
  }, [askingKey, setTalk, talk.asked, talk.begun, talk.got, talk.sent]);

  // ---------------------------------------------------------------- what was read goes in the form

  const listed = (done: ReturnType<typeof fill>["done"], after: Answers) => {
    // A priced activity shows its price with its stop when both came in together.
    const stops = new Set(
      done.flatMap(({ proposal }) => (proposal.kind === "stop" ? [proposal.key] : [])),
    );
    // Prices and the plan first: they matter most, and a long list is cut.
    const weight = ({ change }: (typeof done)[number]) =>
      change.id === "price" || change.id === "childPrice" ? 0 : change.id === "stops" ? 1 : 2;
    return [...done]
      .sort((a, b) => weight(a) - weight(b))
      .filter(
        ({ proposal }) => proposal.kind !== "activityPrice" || !stops.has(`stop:${proposal.place}`),
      )
      .map(({ proposal }) => ({
        title: proposalTitle(proposal, after),
        text: proposalText(proposal, after),
      }));
  };
  const { got } = talk;
  useEffect(() => {
    // Here and not where the text is sent: the agency may have changed the draft in the meantime.
    // Not while the plan's own card is being filled in: a new message would move it away.
    if (!got && pinned?.id === "stops" && !pinned.gap) return;
    const ready = got
      ? fill(joined(talk.waiting, got.reading.proposals), answers, options)
      : fill(talk.waiting, answers, options);
    if (!got && ready.done.length === 0) return;
    for (const { change } of ready.done) set(change.id, change.value as never);
    const filled = listed(ready.done, ready.answers);
    const { unclear = [], missed = null } = got?.reading ?? {};
    const later = ready.waiting.flatMap((item) =>
      item.kind === "activityPrice" && standingOf(item, ready.answers, options) === "later"
        ? [item.activity]
        : [],
    );
    const notes = [
      ...(got && later.length > 0
        ? [w("helper.later", { activities: later.map(isolated).join(" · ") })]
        : []),
      ...(got && ready.unfit.length > 0
        ? [
            w("helper.unfit", {
              words: ready.unfit.map(({ said }) => isolated(said.join(" … "))).join(" … "),
            }),
          ]
        : []),
      ...(unclear.length > 0
        ? [w("helper.unclear", { questions: unclear.map((id) => askText({ id }).ask).join(" ") })]
        : []),
      ...(missed ? [w(`helper.missed.${missed}`)] : []),
    ];
    const line: Line = {
      by: "bot",
      text:
        filled.length > 0
          ? w("helper.filled", { count: filled.length, n: number(filled.length) })
          : got && ready.waiting.length > later.length
            ? w("helper.differs")
            : (notes.shift() ?? w("helper.foundNothing")),
      ...(filled.length > 0 ? { filled } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      ...(missed ? { again: true as const } : {}),
    };
    setTalk((before) => {
      // Run twice by React in development: the second time there is nothing left to do.
      if (before.got !== got || before.waiting !== talk.waiting) return before;
      const waiting = ready.waiting;
      if (!got) return { ...before, waiting, lines: [...before.lines, line] };
      const open = QUESTIONS.find(({ id }) => id === before.asked);
      return {
        ...before,
        got: null,
        waiting,
        missed: missed ? { text: got.text, part: missed } : null,
        asked: null,
        // A price waits for them, so they are worth asking once more.
        skipped:
          later.length > 0
            ? before.skipped.filter((key) => !/:(?:optional|samePrice)$/.test(key))
            : before.skipped,
        again: [
          ...new Set([
            // Its answer was only begun, so it is asked again.
            ...(open && answers[open.id] !== undefined ? [open.id] : []),
            ...before.again,
            ...unclear,
          ]),
        ],
        lines: [...before.lines, { by: "me", text: got.text }, line],
      };
    });
  });

  // ---------------------------------------------------------------- answering

  /** One answer from a button, a box, or a short message: it is saved, and the chat goes on. */
  const answer = (ask: Ask, value: unknown): void => {
    const saved = ask.gap ? withGap(answers, ask.gap, value as string | number | GapPrice) : value;
    set(ask.id, saved as never);
    finish(ask, applyAnswer(answers, ask.id, saved as never, options));
  };
  /** The question is over, unless what was answered does not fit the rest of the trip. */
  const finish = (ask: Ask, now: Answers): void => {
    if (clashesOf(ask.id, now, options).length > 0 && !ask.gap) return;
    const text = ask.gap ? gapText(ask.gap, now) : answerText(ask.id, now);
    update((before) => ({
      asked: null,
      last: ask.id,
      again: before.again.filter((id) => id !== ask.id),
      lines: [
        ...before.lines,
        { by: "bot", text: askText(ask, answers).ask, still: true },
        { by: "me", text: text || w("form.done") },
      ],
    }));
  };
  const gapText = (gap: Gap, now: Answers): string => {
    const stop = now.stops?.[gap.stop];
    const value = "list" in gap ? gapItem(now, gap)?.[gap.is] : stop?.[gap.is];
    const label = choicesOf({ id: "stops", gap }).find((item) => item.value === String(value));
    if (label) return label.label;
    if (typeof value !== "number") return "";
    if (gap.is === "minutes") return answerText("driveMinutes", { driveMinutes: value });
    // Spec 0039: a price in dollars or euros says so.
    const item = "list" in gap ? gapItem(now, gap) : undefined;
    const currency = gap.is === "egp" ? item?.currency : item?.foreignCurrency;
    if (currency && currency !== "EGP") return formatUnits(value, currency, locale);
    return answerText("price", { price: value });
  };
  const skip = (ask: Ask) =>
    update((before) => ({
      asked: null,
      last: ask.id,
      again: before.again.filter((id) => id !== ask.id),
      skipped: [...before.skipped, ask.key],
      lines: [
        ...before.lines,
        { by: "bot", text: askText(ask).ask, still: true },
        { by: "me", text: w("helper.skip") },
      ],
    }));
  const settle = (proposal: Proposal, take: boolean) => {
    const change = applied(proposal, answers, options);
    const after = change
      ? applyAnswer(answers, change.id, change.value as never, options)
      : answers;
    const now = take ? taken(proposal, answers, options) : null;
    if (now) set(now.change.id, now.change.value as never);
    const text = proposalText(proposal, take ? after : answers) || w("helper.empty");
    update((before) => ({
      waiting: now?.later ? before.waiting : before.waiting.filter((item) => item !== proposal),
      lines: [
        ...before.lines,
        {
          by: "bot",
          text: w("helper.conflict", { question: proposalTitle(proposal, after) }),
          still: true,
        },
        { by: "me", text },
      ],
    }));
  };

  /** A short message that answers the question on the screen, read by our own code. */
  const typedAnswer = (ask: Ask, text: string): unknown => {
    const kind = kindOf(ask);
    // Spec 0039: an activity's price may be in dollars or euros: "60 USD".
    if (ask.gap?.is === "egp" || ask.gap?.is === "foreignEgp") {
      return typedPrice(text, LIMITS.egp);
    }
    if (kind.is === "number") return typedNumber(text, kind.range);
    if (kind.is === "minutes") return typedMinutes(text, kind.range);
    if (kind.is === "time") return typedTime(text);
    if (kind.is === "text") {
      const own = typedText(text);
      return answersSchema.safeParse({ [ask.id]: own }).success ? own : null;
    }
    const choices = choicesOf(ask);
    if (kind.is === "pick") {
      const value = typedChoice(text, choices);
      return value !== null && ask.gap?.is === "day" ? Number(value) : value;
    }
    if (kind.is === "several") {
      const found = typedChoices(text, choices);
      const before = (answers[ask.id] as readonly string[] | undefined) ?? [];
      return (
        found?.reduce<readonly string[]>(
          (list, item) => (list.includes(item) ? list : toggled(ask.id, list, item)),
          before,
        ) ?? null
      );
    }
    return null;
  };

  const read = async (text: string, only?: Part) => {
    update(() => ({ sent: text, text: "", missed: null, begun: true }));
    const result = await readTripText({ tripId, text, ...(only ? { only } : {}) }).catch(() => ({
      ok: false as const,
      code: "helper_failed",
    }));
    if (result.ok) return update(() => ({ sent: null, got: { text, reading: result.data } }));
    const { code } = result;
    update((before) => ({
      sent: null,
      // Nobody writes it twice. The half that failed again keeps its button.
      text: before.text || (only ? "" : text),
      missed: only ? { text, part: only } : null,
      lines: [
        ...before.lines,
        {
          by: "bot",
          bad: true,
          text: OWN_ERRORS.has(code) ? w(`helper.errors.${code}`) : message(code),
        },
      ],
    }));
  };

  const send = () => {
    const text = talk.text.trim();
    if (!text || text.length > HELPER_TEXT.max || talk.sent !== null) return;
    typing.current = true;
    if (talk.begun && asking) {
      const value = typedAnswer(asking, text);
      if (value !== null) {
        setTalk((before) => ({ ...before, text: "" }));
        return answer(asking, value);
      }
    }
    if (text.length >= HELPER_TEXT.min) return void read(text);
    setTalk((before) => ({ ...before, text: "" }));
    say(
      { by: "me", text },
      {
        by: "bot",
        text:
          talk.begun && asking
            ? w("helper.notUnderstood")
            : talk.begun && conflict
              ? w("helper.pickOne")
              : w("helper.tooShort", { min: number(HELPER_TEXT.min) }),
      },
    );
  };
  /** A button in the chat: the next question takes the focus. */
  const press = (act: () => void) => () => {
    typing.current = false;
    act();
  };

  // ---------------------------------------------------------------- the screen

  const left = leftToAsk(answers, options).length;
  const busy = talk.sent !== null || got !== null;
  const label =
    stage === "hello"
      ? w("helper.hello")
      : asking
        ? askText(asking).ask
        : conflict
          ? w("helper.conflict", { question: proposalTitle(conflict, answers) })
          : left > 0
            ? w("helper.stillOpen", { count: left, n: number(left) })
            : w("helper.allAnswered");
  return (
    // The agency's own words stand all over the chat, in names of buttons too: analytics leaves it alone.
    <section
      aria-labelledby="trip-chat"
      className="ph-no-capture flex h-[calc(100dvh-1.5rem)] max-h-[52rem] min-h-[30rem] flex-col overflow-hidden rounded-card bg-surface shadow-card"
    >
      <header className="flex items-center gap-3 border-b border-ink-muted/20 px-4 py-3 md:px-5">
        <Avatar />
        <div className="min-w-0 flex-1">
          <h2
            ref={heading}
            id="trip-chat"
            tabIndex={-1}
            className="scroll-mt-3 text-body font-bold text-ink outline-none"
          >
            {w("helper.name")}
          </h2>
          <p className="text-small text-ink-muted">
            {left > 0
              ? w("helper.openLeft", { count: left, n: number(left) })
              : w("helper.allAnswered")}
          </p>
        </div>
        <Button variant="secondary" className="shrink-0" onClick={() => onGo("check")}>
          {w("helper.preview")}
        </Button>
      </header>

      <div
        data-chat-area=""
        className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain bg-bg px-4 py-5 md:px-5"
      >
        <div role="log" aria-label={w("helper.log")} className="flex flex-col gap-4">
          <Bubble by="bot" moves={talk.lines.length === 0} text={w("helper.hello")}>
            <p className="mt-2">{w("helper.helloEnd")}</p>
          </Bubble>
          {talk.lines.map((line, index) => (
            <Bubble
              key={index}
              by={line.by}
              text={line.text}
              bad={line.bad}
              moves={index >= old && !line.still}
            >
              {line.filled && <Filled items={line.filled} />}
              {line.notes?.map((note) => (
                <p key={note} className="mt-3">
                  {note}
                </p>
              ))}
              {line.again && talk.missed && !busy && index === lastAgain(talk.lines) && (
                <Button
                  variant="secondary"
                  className="mt-3"
                  onClick={press(() => void read(talk.missed!.text, talk.missed!.part))}
                >
                  {w("helper.readAgain")}
                </Button>
              )}
            </Bubble>
          ))}
          {talk.sent !== null && <Bubble by="me" moves text={talk.sent} />}
          {busy && <Thinking reading />}
        </div>

        {!busy && (
          <Turn
            key={`${stage}-${talk.lines.length}`}
            label={label}
            live={live}
            typing={typing}
            voice={voice}
            wait={live && stage !== "hello"}
          >
            {stage === "hello" ? (
              <Chips
                choices={[{ value: "ask", label: w("helper.justAsk") }]}
                onPick={press(() =>
                  update((before) => ({
                    begun: true,
                    lines: [...before.lines, { by: "me", text: w("helper.justAsk") }],
                  })),
                )}
              />
            ) : asking ? (
              <AskOne
                ask={asking}
                moves={live}
                onAnswer={(value) => press(() => answer(asking, value))()}
                onDone={press(() => finish(asking, answers))}
                onSkip={press(() => skip(asking))}
              />
            ) : conflict ? (
              <Conflict
                proposal={conflict}
                text={label}
                moves={live}
                onSettle={(take) => press(() => settle(conflict, take))()}
              />
            ) : (
              <End
                text={label}
                moves={live}
                photoGaps={photoGaps}
                onGo={onGo}
                onAskAgain={press(() =>
                  update((before) => ({
                    skipped: [],
                    asked: null,
                    last: null,
                    lines: [...before.lines, { by: "me", text: w("helper.askAgain") }],
                  })),
                )}
              />
            )}
          </Turn>
        )}
      </div>

      <p ref={voice} aria-live="polite" className="sr-only" />
      <Composer
        text={talk.text}
        busy={busy}
        asking={talk.begun && asking !== null}
        onText={(text) => setTalk((before) => ({ ...before, text }))}
        onSend={send}
      />
    </section>
  );
}

const OWN_ERRORS = new Set([
  "helper_off",
  "helper_limit",
  "helper_used_up",
  "helper_failed",
  "helper_text",
  "helper_live",
]);
const lastAgain = (lines: readonly Line[]) => lines.findLastIndex((line) => line.again);

// ------------------------------------------------------------------------------ which question

type Options = ReturnType<typeof useTripForm>["options"];

const clashesOf = (id: AnswerId, answers: Answers, options: Options) =>
  shownClashes(withoutUnasked(answers, options), options).filter((clash) => clash.question === id);

function asksOf(answers: Answers, options: Options) {
  const asked = askedQuestions(answers, options);
  const gaps = needsWholePlan(answers) ? [] : planGaps(answers, options);
  const gapAsks = gaps.map((gap): Ask => ({ key: gapKey(gap), id: "stops", gap }));
  const known: Ask[] = [...asked.map(({ id }): Ask => ({ key: id, id })), ...gapAsks];
  return {
    known,
    next: ({ again, last, skipped }: Talk): Ask | null => {
      const openGap = gapAsks.find(({ key }) => !skipped.includes(key));
      const passed = new Set(asked.map(({ id }) => id).filter((id) => skipped.includes(id)));
      // The plan is passed once each thing it lacks is.
      if (gapAsks.length > 0 && !openGap) passed.add("stops");
      const twice = again.find((id) => asked.some((question) => question.id === id));
      // The plan is finished before the next question, wherever it was begun.
      const id =
        twice ??
        (last === "stops" && openGap && !passed.has("stops")
          ? "stops"
          : nextToAsk(answers, options, last, passed)?.id);
      if (!id) return null;
      return id === "stops" && openGap ? openGap : { key: id, id };
    },
  };
}

type Range = { min: number; max: number };
type Kind =
  | { is: "pick" | "several" | "time" | "text" | "card" }
  | { is: "number" | "minutes"; range: Range };

/** How a question is answered: `pick` with buttons, `card` with the form's own control only. */
function kindOf({ id, gap }: Ask): Kind {
  if (gap) {
    if (gap.is === "minutes") return { is: "minutes", range: LIMITS.stopMinutes };
    if (gap.is === "egp" || gap.is === "foreignEgp") return { is: "number", range: LIMITS.egp };
    return { is: "pick" };
  }
  const { kind } = QUESTIONS.find((question) => question.id === id)!;
  if (NUMBERS[id]) return { is: "number", range: NUMBERS[id].range };
  if (kind === "duration") return { is: "minutes", range: LIMITS.driveMinutes };
  if (kind === "time" || kind === "text") return { is: kind };
  if (kind === "several" && LISTS[id]) return { is: "several" };
  return { is: kind === "pick" && (id === "join" || LISTS[id]) ? "pick" : "card" };
}

/** What the bot says when it asks this. */
function useAskText() {
  const { answers, options, w } = useTripForm();
  const label = useLabel();
  const { proposalTitle } = useAnswerText();
  const questionText = useQuestionText();
  return (
    { id, gap }: Pick<Ask, "id" | "gap">,
    at: Answers = answers,
  ): { ask: string; why: string } => {
    if (!gap) return questionText(id);
    const stop = at.stops?.[gap.stop];
    const place = stop ? proposalTitle({ kind: "stop", key: "", said: [], stop }, at) : "";
    if (!("list" in gap)) {
      return { ask: w(`helper.gaps.${gap.is}`, { place: isolated(place) }), why: "" };
    }
    const item = gapItem(at, gap);
    const name =
      item && "text" in item
        ? item.text
        : label(options.activities.find(({ code }) => item && "id" in item && code === item.id));
    const activity = isolated(name);
    const two = item?.samePrice === "no";
    const ask = {
      cost: "form.activityCost",
      optional: "form.activityOptional",
      samePrice: "form.activitySamePrice",
      egp: two ? "form.activityPriceEgyptian" : "form.activityPrice",
      foreignEgp: "form.activityPriceForeign",
    }[gap.is];
    return {
      ask: w(ask, { activity }),
      why:
        gap.is === "optional"
          ? w("form.activityAddOnHint")
          : gap.is === "egp" || gap.is === "foreignEgp"
            ? w("helper.priceCurrency")
            : "",
    };
  };
}

/** The buttons that answer a question, in the form's own words. */
function useChoices() {
  const { answers, w, locale } = useTripForm();
  return ({ id, gap }: Pick<Ask, "id" | "gap">): Choice[] => {
    const list = (values: readonly string[], words: (value: string) => string) =>
      values.map((value) => ({ value, label: w(words(value)) }));
    if (gap?.is === "day") {
      return Array.from({ length: (answers.nights ?? 1) + 1 }, (_, day) => ({
        value: String(day + 1),
        label: w("form.dayN", { n: formatNumber(day + 1, locale) }),
      }));
    }
    if (gap?.is === "cost") return list(COSTS, (value) => `lists.costs.${value}`);
    if (gap?.is === "optional" || gap?.is === "samePrice") {
      return list(YES_NO, (value) => `lists.${gap.is}.${value}`);
    }
    if (gap) return [];
    if (id === "join") return list(JOINS, (value) => `lists.joins.${value}`);
    const own = LISTS[id];
    return own ? list(own.ids, own.words) : [];
  };
}

// ------------------------------------------------------------------------------ what is said

const Avatar = () => (
  <span
    aria-hidden="true"
    className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-surface"
  >
    <ChatIcon className="size-5" />
  </span>
);

/** Shows the newest message: its start, or the end of the chat when all of it fits. */
function reveal(element: HTMLElement | null, smooth: boolean) {
  const area = element?.closest<HTMLElement>("[data-chat-area]");
  if (!element || !area) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  area.scrollTo({ top: element.offsetTop - 16, behavior: smooth && !calm ? "smooth" : "instant" });
}

const WORD_MS = 30;
/** However long the text, it is all there after a second. */
const ALL_WORDS_MS = 900;
const pace = (text: string) =>
  Math.min(WORD_MS, ALL_WORDS_MS / Math.max(1, text.split(/\s+/).length));

/** The text comes in word by word. All of it is in the page from the start, for a screen reader. */
function Words({ text, moves }: { text: string; moves: boolean }) {
  if (!moves) return text;
  const step = pace(text);
  return text.split(/(\s+)/).map((word, index) =>
    index % 2 === 1 ? (
      word
    ) : (
      <span
        key={index}
        className="chat-word"
        style={{ "--after": `${Math.round((index / 2) * step)}ms` } as CSSProperties}
      >
        {word}
      </span>
    ),
  );
}

/** Comes in once the words before it are there. */
const afterWords = (text: string) =>
  ({ "--after": `${Math.round(text.split(/\s+/).length * pace(text))}ms` }) as CSSProperties;

function Bubble({
  by,
  text,
  moves = false,
  bad = false,
  children,
}: {
  by: "bot" | "me";
  text: string;
  moves?: boolean;
  bad?: boolean;
  children?: ReactNode;
}) {
  const { w } = useTripForm();
  if (by === "me") {
    return (
      <div
        className={`ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-primary px-4 py-2.5 text-body text-surface ${moves ? "chat-in" : ""}`}
      >
        <span className="sr-only">{w("helper.you")}: </span>
        <p dir="auto" className="line-clamp-[12] break-words whitespace-pre-line">
          {text}
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5">
      <Avatar />
      <div
        className={`min-w-0 max-w-[85%] rounded-2xl rounded-ss-md border bg-surface px-4 py-2.5 text-body break-words ${bad ? "border-danger/40 text-danger" : "border-ink-muted/15 text-ink"} ${moves ? "chat-in" : ""}`}
      >
        <p className="whitespace-pre-line">
          <Words text={text} moves={moves} />
        </p>
        {children && (
          <div className={moves ? "chat-in" : ""} style={moves ? afterWords(text) : undefined}>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

/** Three dots while the bot reads, and for a moment before it asks. */
function Thinking({ reading = false }: { reading?: boolean }) {
  const { w } = useTripForm();
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useEffect(() => {
    reveal(box.current, true);
    if (!reading) return;
    const timer = setTimeout(() => setLong(true), 8000);
    return () => clearTimeout(timer);
  }, [reading]);
  return (
    <div ref={box} className="chat-in flex items-start gap-2.5">
      <Avatar />
      <div className="flex min-h-11 items-center gap-3 rounded-2xl rounded-ss-md border border-ink-muted/15 bg-surface px-4 py-2.5 text-small text-ink-muted">
        <span aria-hidden="true" className="flex gap-1">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="chat-dot size-2 rounded-full bg-primary"
              style={{ "--after": `${dot * 160}ms` } as CSSProperties}
            />
          ))}
        </span>
        <span className={reading ? "" : "sr-only"}>
          {w(long ? "helper.readingLong" : reading ? "helper.reading" : "helper.thinking")}
        </span>
      </div>
    </div>
  );
}

const FEW = 6;
/** What was put into the form, short enough to see the next question under it. */
function Filled({ items }: { items: { title: string; text: string }[] }) {
  const { w, locale } = useTripForm();
  const [all, setAll] = useState(items.length <= FEW + 1);
  return (
    <div className="mt-3 flex flex-col gap-3">
      <ul className="flex flex-col gap-2.5">
        {(all ? items : items.slice(0, FEW)).map(({ title, text }, index) => (
          <li key={index} className="flex gap-2">
            <CheckIcon className="mt-0.5 size-5 text-success" />
            <div className="min-w-0">
              <p className="text-small text-ink-muted">{title}</p>
              {text && (
                <p className="font-semibold whitespace-pre-line">
                  <bdi>{text}</bdi>
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!all && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="inline-flex min-h-11 items-center self-start rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {w("helper.showAll", { n: formatNumber(items.length, locale) })}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------ the bot's turn

/** How long the bot "thinks" before it asks. */
const THINK_MS = 600;

function Turn({
  wait,
  ...shown
}: {
  wait: boolean;
  label: string;
  live: boolean;
  typing: RefObject<boolean>;
  voice: RefObject<HTMLParagraphElement | null>;
  children: ReactNode;
}) {
  const [here, setHere] = useState(!wait);
  useEffect(() => {
    if (here) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setHere(true), calm ? 0 : THINK_MS);
    return () => clearTimeout(timer);
  }, [here]);
  return here ? <Shown {...shown} /> : <Thinking />;
}

/**
 * Each new question takes the focus, so a keyboard and a screen reader go on from it. After a typed
 * message the focus stays in the box, and the question is announced instead.
 */
function Shown({
  label,
  live,
  typing,
  voice,
  children,
}: {
  label: string;
  live: boolean;
  typing: RefObject<boolean>;
  voice: RefObject<HTMLParagraphElement | null>;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    reveal(box.current, live);
    if (!live) return;
    if (typing.current) voice.current?.replaceChildren(label);
    else box.current?.focus({ preventScroll: true });
    // Once, when it comes: the label may change while the question is being answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      tabIndex={-1}
      className="flex flex-col gap-3 outline-none"
    >
      {children}
    </div>
  );
}

const chip =
  "inline-flex min-h-11 items-center rounded-full border border-primary bg-surface px-4 py-2 text-start text-body font-semibold text-primary transition-colors hover:bg-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:bg-primary/10";

function Chips({
  choices,
  value,
  onPick,
}: {
  choices: Choice[];
  value?: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          aria-pressed={value === choice.value || undefined}
          onClick={() => onPick(choice.value)}
          className={chip}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

function AskOne({
  ask,
  moves,
  onAnswer,
  onDone,
  onSkip,
}: {
  ask: Ask;
  moves: boolean;
  onAnswer: (value: unknown) => void;
  onDone: () => void;
  onSkip: () => void;
}) {
  const { answers, set, options, w } = useTripForm();
  const clashText = useClashText();
  const text = useAskText()(ask);
  const choices = useChoices()(ask);
  const [tried, setTried] = useState(false);
  const { id, gap } = ask;
  const kind = kindOf(ask);
  const question = QUESTIONS.find((item) => item.id === id)!;
  const wrong = gap ? [] : clashesOf(id, answers, options);
  // What the plan still lacks after its own card is asked one thing at a time.
  const ready =
    id === "stops" && !options.offer
      ? !needsWholePlan(answers)
      : isAnswered(question, answers, options);

  // The packing list starts with what the plan needs, ticked, as in its step.
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || id !== "bring" || answers.bring !== undefined) return;
    filled.current = true;
    set("bring", suggestedBring(answers, options));
  }, [answers, id, options, set]);

  return (
    <>
      <Bubble by="bot" text={text.ask} moves={moves}>
        {text.why && <p className="mt-1 text-small text-ink-muted">{text.why}</p>}
      </Bubble>
      <div
        className={`flex flex-col gap-3 md:ps-11.5 ${moves ? "chat-in" : ""}`}
        style={moves ? afterWords(text.ask) : undefined}
      >
        {kind.is === "pick" ? (
          <Chips
            choices={choices}
            value={gap ? undefined : (answers[id] as string | undefined)}
            onPick={(value) => onAnswer(gap?.is === "day" ? Number(value) : value)}
          />
        ) : gap ? (
          <GapBox key={ask.key} gap={gap} label={text.ask} onAnswer={onAnswer} />
        ) : (
          <div className="rounded-card border border-ink-muted/15 bg-surface p-4 [&_[data-ask]]:sr-only">
            <QuestionCard question={question} />
          </div>
        )}
        {wrong.map((clash, at) => (
          <Notice key={`${clash.id}-${at}`} tone="error">
            {clashText(clash)}
          </Notice>
        ))}
        {tried && !ready && wrong.length === 0 && (
          <Notice tone="error">{w("helper.answerFirst")}</Notice>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {kind.is !== "pick" && !gap && (
            <Button
              onClick={() => {
                setTried(true);
                if (ready) onDone();
              }}
            >
              {w("helper.done")}
            </Button>
          )}
          {(gap || kind.is === "pick" || !ready || wrong.length > 0) && (
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex min-h-11 items-center rounded-control px-2 text-small font-semibold text-ink-muted underline underline-offset-4 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {w("helper.skip")}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** One number the plan lacks: it goes into the plan on Done, so the question stays while it is typed. */
function GapBox({
  gap,
  label,
  onAnswer,
}: {
  gap: Gap;
  label: string;
  onAnswer: (value: number) => void;
}) {
  const { w } = useTripForm();
  const [value, setValue] = useState<number>();
  const [tried, setTried] = useState(false);
  return (
    <>
      <div className="rounded-card border border-ink-muted/15 bg-surface p-4 [&_[data-ask]]:sr-only">
        {gap.is === "minutes" ? (
          <DurationInput
            label={label}
            value={value}
            range={LIMITS.stopMinutes}
            onChange={setValue}
          />
        ) : (
          <NumberInput
            label={label}
            unit={w("form.unitEgp")}
            value={value}
            range={LIMITS.egp}
            onChange={setValue}
          />
        )}
      </div>
      {tried && value === undefined && <Notice tone="error">{w("helper.answerFirst")}</Notice>}
      <div>
        <Button
          onClick={() => {
            setTried(true);
            if (value !== undefined) onAnswer(value);
          }}
        >
          {w("helper.done")}
        </Button>
      </div>
    </>
  );
}

/** The text disagrees with an answer already given: both are shown, and the agency picks. */
function Conflict({
  proposal,
  text,
  moves,
  onSettle,
}: {
  proposal: Proposal;
  text: string;
  moves: boolean;
  onSettle: (take: boolean) => void;
}) {
  const { answers, options, w } = useTripForm();
  const { proposalText } = useAnswerText();
  const change = applied(proposal, answers, options);
  const after = change ? applyAnswer(answers, change.id, change.value as never, options) : answers;
  return (
    <>
      <Bubble by="bot" text={text} moves={moves} />
      <div
        className={`grid grid-cols-1 gap-2 sm:grid-cols-2 md:ps-11.5 ${moves ? "chat-in" : ""}`}
        style={moves ? afterWords(text) : undefined}
      >
        {[false, true].map((take) => (
          <button
            key={String(take)}
            type="button"
            onClick={() => onSettle(take)}
            className="flex min-h-11 flex-col gap-1 rounded-card border border-primary bg-surface p-3.5 text-start text-ink transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span className="text-small font-semibold text-primary">
              {w(take ? "helper.takeNew" : "helper.keepMine")}
            </span>
            <span className="text-body font-bold break-words whitespace-pre-line">
              <bdi>{proposalText(proposal, take ? after : answers) || w("helper.empty")}</bdi>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function End({
  text,
  moves,
  photoGaps,
  onGo,
  onAskAgain,
}: {
  text: string;
  moves: boolean;
  photoGaps: string[];
  onGo: HelperProps["onGo"];
  onAskAgain: () => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const left = leftToAsk(answers, options);
  const open = left.length > 0;
  return (
    <>
      <Bubble by="bot" text={text} moves={moves}>
        {open && (
          <ul className="mt-2 list-disc ps-5">
            {left.slice(0, left.length > 5 ? 4 : 5).map(({ id }) => (
              <li key={id}>{w(`questions.${id}.ask`)}</li>
            ))}
            {left.length > 5 && (
              <li>{w("helper.more", { n: formatNumber(left.length - 4, locale) })}</li>
            )}
          </ul>
        )}
        <p className="mt-3">{w("helper.end")}</p>
        {photoGaps.length > 0 ? (
          photoGaps.map((gap) => (
            <p key={gap} className="mt-3 font-semibold">
              {gap}
            </p>
          ))
        ) : (
          <p className="mt-3 font-semibold text-success">{w("helper.photosReady")}</p>
        )}
      </Bubble>
      <div
        className={`flex flex-wrap gap-3 md:ps-11.5 ${moves ? "chat-in" : ""}`}
        style={moves ? afterWords(text) : undefined}
      >
        {open && <Button onClick={onAskAgain}>{w("helper.askAgain")}</Button>}
        <Button
          variant={!open && photoGaps.length > 0 ? "primary" : "secondary"}
          onClick={() => onGo("photos")}
        >
          {w("helper.toPhotos")}
        </Button>
        <Button
          variant={!open && photoGaps.length === 0 ? "primary" : "secondary"}
          onClick={() => onGo("check")}
        >
          {w("helper.toPreview")}
        </Button>
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------ the text box

function Composer({
  text,
  busy,
  asking,
  onText,
  onSend,
}: {
  text: string;
  busy: boolean;
  asking: boolean;
  onText: (text: string) => void;
  onSend: () => void;
}) {
  const { w, locale } = useTripForm();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const length = text.trim().length;
  const tooLong = length > HELPER_TEXT.max;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        // The button is off once the box is empty, and would drop the focus.
        box.current?.focus({ preventScroll: true });
        onSend();
      }}
      className="flex flex-col gap-1.5 border-t border-ink-muted/20 bg-surface px-3 pt-3 pb-2.5 md:px-4"
    >
      {tooLong && (
        <p id={`${id}-wrong`} role="alert" className="text-small font-semibold text-danger">
          {w("helper.tooLong", {
            n: formatNumber(length, locale),
            max: formatNumber(HELPER_TEXT.max, locale),
          })}
        </p>
      )}
      <div className="flex items-end gap-2 rounded-3xl border border-ink-muted bg-surface p-1.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-primary has-aria-invalid:border-danger">
        <label htmlFor={id} className="sr-only">
          {w("helper.box")}
        </label>
        <textarea
          ref={box}
          id={id}
          dir="auto"
          rows={Math.min(6, text.split("\n").length)}
          value={text}
          readOnly={busy}
          placeholder={w(asking ? "helper.boxAsk" : "helper.boxStart")}
          aria-invalid={tooLong || undefined}
          aria-describedby={`${id}-hint${tooLong ? ` ${id}-wrong` : ""}`}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            // As in any chat: Enter sends, Shift and Enter starts a line. A phone has its own button.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            if (window.matchMedia("(pointer: coarse)").matches) return;
            event.preventDefault();
            onSend();
          }}
          className="field-sizing-content max-h-44 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-body text-ink outline-none placeholder:text-ink-muted"
        />
        <button
          type="submit"
          aria-label={w("helper.send")}
          disabled={busy || length === 0 || tooLong}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
        >
          <ArrowUpIcon />
        </button>
      </div>
      <p id={`${id}-hint`} className="px-2 text-small text-ink-muted">
        {w("helper.boxHint")}
      </p>
    </form>
  );
}
