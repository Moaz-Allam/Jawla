"use client";

import {
  type Dispatch,
  type MouseEvent,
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
import { CheckIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { readTripText } from "@/lib/trips/helper/actions";
import { HELPER_TEXT } from "@/lib/trips/helper/limits";
import {
  applied,
  joined,
  outlook,
  priceTarget,
  questionOf,
  standingOf,
} from "@/lib/trips/helper/merge";
import { leftToAsk, nextToAsk } from "@/lib/trips/helper/next";
import { isMoney, type Proposal } from "@/lib/trips/helper/types";
import { formatNumber } from "@/lib/trips/format";
import type { AnswerId, Answers, Typed } from "@/lib/trips/standard/answers";
import { applyAnswer } from "@/lib/trips/standard/edit";
import { LIMITS, YES_NO } from "@/lib/trips/standard/lists";
import {
  askedQuestions,
  QUESTIONS,
  shownClashes,
  suggestedBring,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { useAnswerText } from "./answer-text";
import { useClashText } from "./check-page";
import { TripFormProvider, useTripForm } from "./context";
import { NumberInput, PickOne } from "./controls";
import type { View } from "./form-frame";
import { QuestionCard } from "./question-card";

// The trip helper (spec 0038): the agency pastes its trip, checks what was read, and is asked for the
// rest, one question at a time. Every answer goes through the form's own `set`, so the chat and the
// nine steps share one draft. The form's rules choose the questions; nothing here sends the trip.

type Said =
  | { is: "pasted"; text: string }
  | { is: "read"; found: number; unclear: AnswerId[]; unfit: string[] }
  | { is: "kept" | "leftOut"; items: { title: string; text: string }[] }
  /** `text` is read from the draft, so a later change shows here too. */
  | { is: "answered" | "skipped"; id: AnswerId };

export type Talk = {
  log: Said[];
  /** Found in a text, not decided yet. */
  waiting: Proposal[];
  /** The text box is open. */
  pasting: boolean;
  text: string;
  reading: boolean;
  /** Why the last text could not be read. */
  failure: string | null;
  /** The question on the screen. It stays there, whatever is typed, until Next or Skip. */
  asked: AnswerId | null;
  /** To ask although the draft may have an answer: the text gave two, or it was only begun. */
  again: AnswerId[];
  /** The question asked last, and those skipped in this round. */
  last: AnswerId | null;
  skipped: AnswerId[];
  /** Counts the questions, so the next one starts fresh. */
  round: number;
};

export const startTalk = (): Talk => ({
  log: [],
  waiting: [],
  pasting: true,
  text: "",
  reading: false,
  failure: null,
  asked: null,
  again: [],
  last: null,
  skipped: [],
  round: 0,
});

const card = "flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card md:p-6";
const titleClass = "scroll-mt-6 text-h3 font-bold text-ink outline-none";

export function TripChat({
  tripId,
  talk,
  setTalk,
  photoGaps,
  onGo,
}: {
  tripId: string;
  talk: Talk;
  setTalk: Dispatch<SetStateAction<Talk>>;
  photoGaps: string[];
  onGo: (view: View) => void;
}) {
  const { answers, set, options, w } = useTripForm();
  const { proposalText, proposalTitle } = useAnswerText();
  const active = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const update = (change: (before: Talk) => Partial<Talk>) => {
    moved.current = true;
    setTalk((before) => ({ ...before, ...change(before) }));
  };

  // What still counts, against the draft as it is now: the agency may have been in the steps.
  const live = talk.waiting.flatMap((proposal) => {
    const standing = standingOf(proposal, answers, options);
    return standing === "new" || standing === "change" ? [{ proposal, standing }] : [];
  });
  const together = live
    .filter(({ proposal, standing }) => standing === "new" && !isMoney(proposal))
    .map(({ proposal }) => proposal);
  const alone = live.find(({ standing }) => standing === "change") ?? live[0];
  // What was found is shown between two questions, never in the middle of one.
  const askable = new Set(askedQuestions(answers, options).map((question) => question.id));
  const pinned = talk.asked !== null && askable.has(talk.asked) ? talk.asked : null;
  const asking =
    pinned ??
    (live.length > 0
      ? null
      : (talk.again.find((id) => askable.has(id)) ??
        nextToAsk(answers, options, talk.last, new Set(talk.skipped))?.id ??
        null));
  const stage = talk.reading
    ? "reading"
    : talk.pasting
      ? "paste"
      : asking !== null
        ? `ask-${asking}-${talk.round}`
        : together.length > 0
          ? "check"
          : alone
            ? `one-${alone.proposal.key}`
            : `end-${talk.round}`;
  const busy = talk.reading || talk.pasting;
  useEffect(() => {
    if (!busy && asking !== talk.asked) setTalk((before) => ({ ...before, asked: asking }));
  }, [asking, busy, setTalk, talk.asked]);

  // Each new message takes the focus, so a keyboard and a screen reader go on from it.
  useEffect(() => {
    if (!moved.current) return;
    active.current?.focus({ preventScroll: true });
    active.current?.scrollIntoView({ block: "nearest" });
  }, [stage]);

  const read = async () => {
    const text = talk.text.trim();
    update(() => ({ reading: true, failure: null }));
    const result = await readTripText({ tripId, text }).catch(() => ({
      ok: false as const,
      code: "helper_failed",
    }));
    if (!result.ok) {
      // The text stays in the box: nobody writes it twice.
      update(() => ({ reading: false, pasting: true, failure: result.code }));
      return;
    }
    const { proposals, unclear } = result.data;
    const { shown, unfit } = outlook(proposals, answers, options);
    update((before) => ({
      reading: false,
      pasting: false,
      text: "",
      waiting: joined(before.waiting, proposals),
      asked: null,
      again: [
        ...new Set([
          ...(before.asked !== null && answers[before.asked] !== undefined ? [before.asked] : []),
          ...before.again,
          ...unclear,
        ]),
      ],
      log: [
        ...before.log,
        { is: "pasted", text },
        { is: "read", found: shown, unclear, unfit: unfit.map((item) => item.said.join(" … ")) },
      ],
    }));
  };

  const decide = (done: readonly Proposal[], log: Said[]) => {
    const keys = new Set(done.map((proposal) => proposal.key));
    update((before) => ({
      waiting: before.waiting.filter((proposal) => !keys.has(proposal.key)),
      log: [...before.log, ...log],
    }));
  };
  const accept = (proposals: readonly Proposal[]) => {
    let now = answers;
    const items: { title: string; text: string }[] = [];
    for (const proposal of proposals) {
      const change = applied(proposal, now, options);
      if (!change) continue;
      set(change.id, change.value as never);
      now = applyAnswer(now, change.id, change.value as never, options);
      items.push({ title: proposalTitle(proposal, now), text: proposalText(proposal, now) });
    }
    decide(proposals, items.length > 0 ? [{ is: "kept", items }] : []);
  };
  const leaveOut = (proposal: Proposal) =>
    decide(
      [proposal],
      [{ is: "leftOut", items: [{ title: proposalTitle(proposal, answers), text: "" }] }],
    );
  /** The agency's own version, given in the form's control. */
  const correct = (proposal: Proposal, changed: Answers) => {
    const id = questionOf(proposal);
    set(id, changed[id] as never);
    const text = proposalText(proposal, changed);
    decide(
      [proposal],
      [{ is: "kept", items: [{ title: proposalTitle(proposal, changed), text }] }],
    );
  };
  const goOn = () => update(() => ({ pasting: false, failure: null }));

  return (
    // The agency's own words stand all over the chat, in names of buttons too: analytics leaves it alone.
    <div className="ph-no-capture flex flex-col gap-5">
      <Log said={talk.log} />

      {talk.reading ? (
        <div className={card}>
          <h3 ref={active} tabIndex={-1} className="text-body font-semibold text-ink outline-none">
            {w("helper.reading")}
          </h3>
        </div>
      ) : talk.pasting ? (
        <PasteBox
          title={active}
          talk={talk}
          onText={(text) => setTalk((before) => ({ ...before, text }))}
          onRead={() => void read()}
          onSkip={goOn}
        />
      ) : asking !== null ? (
        <AskOne
          key={`${asking}-${talk.round}`}
          title={active}
          id={asking}
          onDone={(is) =>
            update((before) => ({
              asked: null,
              again: before.again.filter((id) => id !== asking),
              last: asking,
              round: before.round + 1,
              skipped: is === "skipped" ? [...before.skipped, asking] : before.skipped,
              log: [...before.log, { is, id: asking }],
            }))
          }
        />
      ) : together.length > 0 ? (
        <CheckTogether
          title={active}
          proposals={together}
          onAccept={accept}
          onCorrect={correct}
          onLeaveOut={leaveOut}
        />
      ) : alone ? (
        <CheckOne
          key={alone.proposal.key}
          title={active}
          proposal={alone.proposal}
          change={alone.standing === "change"}
          onAccept={() => accept([alone.proposal])}
          onCorrect={(changed) => correct(alone.proposal, changed)}
          onLeaveOut={() => leaveOut(alone.proposal)}
        />
      ) : (
        <End
          title={active}
          photoGaps={photoGaps}
          onGo={onGo}
          onAskAgain={() =>
            update((before) => ({ skipped: [], asked: null, last: null, round: before.round + 1 }))
          }
        />
      )}

      {!talk.reading && !talk.pasting && (
        <div>
          <Button
            variant="secondary"
            onClick={() => update(() => ({ pasting: true, failure: null }))}
          >
            {w("helper.pasteMore")}
          </Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------ what was said

function Log({ said }: { said: readonly Said[] }) {
  const { answers, w, locale } = useTripForm();
  const { answerText } = useAnswerText();
  const mine = "ms-auto bg-primary/10";
  const theirs = "me-auto bg-surface shadow-card";
  return (
    <div role="log" aria-label={w("helper.log")} className={said.length === 0 ? "sr-only" : ""}>
      <ol className="flex flex-col gap-3">
        {said.map((item, index) => {
          const bubble = (from: string, children: ReactNode) => (
            <li
              key={index}
              className={`flex max-w-[92%] flex-col gap-1 rounded-card px-4 py-3 text-body text-ink ${from}`}
            >
              {children}
            </li>
          );
          if (item.is === "pasted") {
            return bubble(
              mine,
              <>
                <p className="text-small font-semibold text-ink-muted">{w("helper.pasted")}</p>
                <p
                  dir="auto"
                  className="ph-no-capture line-clamp-6 break-words whitespace-pre-line"
                >
                  {item.text}
                </p>
              </>,
            );
          }
          if (item.is === "read") {
            return bubble(
              theirs,
              <>
                <p>
                  {item.found > 0
                    ? w("helper.found", { count: item.found, n: formatNumber(item.found, locale) })
                    : w("helper.foundNothing")}
                </p>
                {item.unfit.length > 0 && (
                  <p className="ph-no-capture">
                    {w("helper.unfit", {
                      words: item.unfit.map((words) => `\u2068${words}\u2069`).join(" … "),
                    })}
                  </p>
                )}
                {item.unclear.length > 0 && (
                  <p>
                    {w("helper.unclear", {
                      questions: item.unclear.map((id) => w(`questions.${id}.ask`)).join(" "),
                    })}
                  </p>
                )}
              </>,
            );
          }
          const asked = "id" in item;
          const items = asked
            ? [{ title: w(`questions.${item.id}.ask`), text: answerText(item.id, answers) }]
            : item.items;
          const done = item.is === "answered" || item.is === "kept";
          return bubble(
            mine,
            <>
              {items.map(({ title, text }, at) => (
                <div key={at}>
                  <p className="text-small text-ink-muted">{title}</p>
                  {text !== "" && (
                    <p className="font-semibold break-words whitespace-pre-line">
                      <bdi>{text}</bdi>
                    </p>
                  )}
                </div>
              ))}
              <p
                className={`flex items-center gap-1.5 text-small font-semibold ${done ? "text-success" : "text-ink-muted"}`}
              >
                {done && <CheckIcon className="size-4" />}
                {w(
                  done
                    ? "helper.kept"
                    : item.is === "skipped"
                      ? "helper.skipped"
                      : "helper.leftOut",
                )}
              </p>
            </>,
          );
        })}
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------------------ the text box

const OWN_ERRORS = new Set([
  "helper_off",
  "helper_limit",
  "helper_used_up",
  "helper_failed",
  "helper_text",
  "helper_live",
]);

type Title = RefObject<HTMLHeadingElement | null>;

function PasteBox({
  title,
  talk,
  onText,
  onRead,
  onSkip,
}: {
  title: Title;
  talk: Talk;
  onText: (text: string) => void;
  onRead: () => void;
  onSkip: () => void;
}) {
  const { w, locale } = useTripForm();
  const message = useActionError();
  const id = useId();
  const [tried, setTried] = useState(false);
  const length = talk.text.trim().length;
  const number = (value: number) => formatNumber(value, locale);
  const wrong =
    length > HELPER_TEXT.max
      ? w("helper.tooLong", { max: number(HELPER_TEXT.max) })
      : tried && length < HELPER_TEXT.min
        ? w("helper.tooShort", { min: number(HELPER_TEXT.min) })
        : null;
  const { failure } = talk;
  return (
    <div className={card}>
      {failure && (
        <Notice tone="error">
          {OWN_ERRORS.has(failure) ? w(`helper.errors.${failure}`) : message(failure)}
        </Notice>
      )}
      <div className="flex flex-col gap-2">
        <h3 ref={title} tabIndex={-1} className={titleClass}>
          <label htmlFor={id}>{w("helper.box")}</label>
        </h3>
        <p id={`${id}-hint`} className="text-small text-ink-muted">
          {w("helper.boxHint")}
        </p>
        <textarea
          id={id}
          dir="auto"
          rows={10}
          value={talk.text}
          onChange={(event) => onText(event.target.value)}
          aria-invalid={wrong !== null}
          aria-describedby={`${id}-hint ${id}-length${wrong ? ` ${id}-wrong` : ""}`}
          className="ph-no-capture min-h-48 w-full rounded-field border border-ink-muted bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger"
        />
        <p id={`${id}-length`} className="text-small text-ink-muted">
          {w("helper.length", { n: number(length), max: number(HELPER_TEXT.max) })}
        </p>
        {wrong && (
          <p id={`${id}-wrong`} role="alert" className="text-small font-semibold text-danger">
            {wrong}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          onClick={() => {
            setTried(true);
            if (length >= HELPER_TEXT.min && length <= HELPER_TEXT.max) onRead();
          }}
        >
          {w("helper.read")}
        </Button>
        <Button variant="secondary" onClick={onSkip}>
          {w(talk.log.length === 0 && !failure ? "helper.justAsk" : "helper.goOn")}
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------ checking answers

/** The answers with this proposal in them, for showing it and for changing it. */
function useWith(proposal: Proposal): Answers {
  const { answers, options } = useTripForm();
  const change = applied(proposal, answers, options);
  return change ? applyAnswer(answers, change.id, change.value as never, options) : answers;
}

function Quotes({ said }: { said: readonly string[] }) {
  const { w } = useTripForm();
  return (
    <p className="ph-no-capture text-small break-words text-ink-muted">
      {w("helper.fromText", { words: said.map((words) => `\u2068${words}\u2069`).join(" … ") })}
    </p>
  );
}

function CheckTogether({
  title,
  proposals,
  onAccept,
  onCorrect,
  onLeaveOut,
}: {
  title: Title;
  proposals: readonly Proposal[];
  onAccept: (proposals: readonly Proposal[]) => void;
  onCorrect: (proposal: Proposal, changed: Answers) => void;
  onLeaveOut: (proposal: Proposal) => void;
}) {
  const { w, locale } = useTripForm();
  const [editing, setEditing] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const decided = useRef<number | null>(null);
  // One decided: the next one takes its place, and the focus.
  const keys = proposals.map((proposal) => proposal.key).join(" ");
  useEffect(() => {
    if (decided.current === null || editing !== null) return;
    const items = list.current?.children;
    (items?.[Math.min(decided.current, items.length - 1)] as HTMLElement | undefined)?.focus();
    decided.current = null;
  }, [keys, editing]);
  return (
    <div className={card}>
      <h3 ref={title} tabIndex={-1} className={titleClass}>
        {w("helper.checkAll", {
          count: proposals.length,
          n: formatNumber(proposals.length, locale),
        })}
      </h3>
      <ul ref={list} className="flex flex-col divide-y divide-ink-muted/20">
        {proposals.map((proposal, index) => (
          <li
            key={proposal.key}
            tabIndex={-1}
            onClickCapture={() => {
              decided.current = index;
            }}
            className="py-4 outline-none first:pt-0 last:pb-0"
          >
            <Found
              proposal={proposal}
              editing={editing === proposal.key}
              // A change starts from a copy of the answers: nothing else is saved until it ends.
              locked={editing !== null}
              onEdit={(open) => setEditing(open ? proposal.key : null)}
              onAccept={() => onAccept([proposal])}
              onCorrect={(changed) => {
                setEditing(null);
                onCorrect(proposal, changed);
              }}
              onLeaveOut={() => onLeaveOut(proposal)}
            />
          </li>
        ))}
      </ul>
      {proposals.length > 1 && editing === null && (
        <div>
          <Button onClick={() => onAccept(proposals)}>{w("helper.allRight")}</Button>
        </div>
      )}
    </div>
  );
}

function Found({
  proposal,
  editing,
  locked,
  onEdit,
  onAccept,
  onCorrect,
  onLeaveOut,
}: {
  proposal: Proposal;
  editing: boolean;
  locked: boolean;
  onEdit: (open: boolean) => void;
  onAccept: () => void;
  onCorrect: (changed: Answers) => void;
  onLeaveOut: () => void;
}) {
  const { w } = useTripForm();
  const { proposalText, proposalTitle } = useAnswerText();
  const after = useWith(proposal);
  const question = proposalTitle(proposal, after);
  if (editing) {
    return <Correct proposal={proposal} onSave={onCorrect} onCancel={() => onEdit(false)} />;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-small text-ink-muted">{question}</p>
      <p className="text-body font-bold break-words whitespace-pre-line text-ink">
        <bdi>{proposalText(proposal, after)}</bdi>
      </p>
      <Quotes said={proposal.said} />
      <div className={locked ? "hidden" : "flex flex-wrap gap-2"}>
        <Button
          variant="secondary"
          aria-label={w("helper.rightItem", { question })}
          onClick={once(onAccept)}
        >
          {w("helper.right")}
        </Button>
        <Button
          variant="secondary"
          aria-label={w("helper.changeItem", { question })}
          onClick={() => onEdit(true)}
        >
          {w("helper.change")}
        </Button>
        <Button
          variant="secondary"
          aria-label={w("helper.leaveOutItem", { question })}
          onClick={onLeaveOut}
        >
          {w("helper.leaveOut")}
        </Button>
      </div>
    </div>
  );
}

/** The second click of a double click never confirms whatever took the first one's place. */
const once = (act: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) act();
};

/** A price, or an answer that would replace the agency's own: each gets its own message. */
function CheckOne({
  title,
  proposal,
  change,
  onAccept,
  onCorrect,
  onLeaveOut,
}: {
  title: Title;
  proposal: Proposal;
  change: boolean;
  onAccept: () => void;
  onCorrect: (changed: Answers) => void;
  onLeaveOut: () => void;
}) {
  const { answers, w } = useTripForm();
  const { proposalText, proposalTitle } = useAnswerText();
  const after = useWith(proposal);
  const [editing, setEditing] = useState(false);
  // One price for an activity: whether Egyptians pay it too is asked with it, never assumed.
  const target = proposal.kind === "activityPrice" ? priceTarget(proposal, answers) : null;
  const before = target ? answers.stops?.[target.stop]?.typed?.[target.activity] : undefined;
  const askWho =
    proposal.kind === "activityPrice" &&
    proposal.foreignEgp === undefined &&
    before?.samePrice !== "yes";
  const text = "text-body font-bold break-words whitespace-pre-line text-ink";
  return (
    <div className={card}>
      <h3 ref={title} tabIndex={-1} className={titleClass}>
        {w(change ? "helper.conflict" : "helper.checkPrice")}
      </h3>
      {editing ? (
        <Correct
          proposal={proposal}
          onSave={onCorrect}
          onCancel={() => {
            setEditing(false);
            title.current?.focus({ preventScroll: true });
          }}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <p className="text-body text-ink">{proposalTitle(proposal, after)}</p>
            {change ? (
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(["now", "said"] as const).map((side) => (
                  <div key={side} className="flex flex-col gap-1 rounded-control bg-bg p-3">
                    <dt className="text-small text-ink-muted">{w(`helper.${side}`)}</dt>
                    <dd className={text}>
                      {proposalText(proposal, side === "now" ? answers : after) ||
                        w("helper.empty")}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className={text}>{proposalText(proposal, after)}</p>
            )}
            <Quotes said={proposal.said} />
            {askWho && <p className="text-body text-ink">{w("helper.priceWho")}</p>}
          </div>
          <div className="flex flex-wrap gap-3">
            {change && <Button onClick={onLeaveOut}>{w("helper.keepMine")}</Button>}
            <Button variant={change ? "secondary" : "primary"} onClick={once(onAccept)}>
              {w(askWho ? "helper.priceEveryone" : change ? "helper.takeNew" : "helper.priceRight")}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              {w("helper.change")}
            </Button>
            {!change && (
              <Button variant="secondary" onClick={onLeaveOut}>
                {w("helper.leaveOut")}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** The form's own control over a copy of the answers: the draft hears of it only on Save. */
function Correct({
  proposal,
  onSave,
  onCancel,
}: {
  proposal: Proposal;
  onSave: (changed: Answers) => void;
  onCancel: () => void;
}) {
  const form = useTripForm();
  const { options, w } = form;
  const { proposalTitle } = useAnswerText();
  const [copy, setCopy] = useState(useWith(proposal));
  const latest = useRef(copy);
  const box = useRef<HTMLDivElement>(null);
  const id = questionOf(proposal);
  const set: typeof form.set = (key, value) => {
    latest.current = applyAnswer(latest.current, key, value, options);
    setCopy(latest.current);
  };
  useEffect(() => box.current?.focus({ preventScroll: true }), []);

  const target = proposal.kind === "activityPrice" ? priceTarget(proposal, copy) : null;
  const priced = target ? copy.stops?.[target.stop]?.typed?.[target.activity] : undefined;
  const setPriced = (patch: Partial<Typed>) =>
    set(
      "stops",
      (copy.stops ?? []).map((stop, index) =>
        index !== target?.stop
          ? stop
          : {
              ...stop,
              typed: (stop.typed ?? []).map((item, at) => {
                if (at !== target.activity) return item;
                const next: Typed = { ...item, ...patch };
                if (next.egp === undefined) delete next.egp;
                if (next.foreignEgp === undefined || next.samePrice !== "no") {
                  delete next.foreignEgp;
                }
                return next;
              }),
            },
      ),
    );
  const ready =
    proposal.kind === "activityPrice"
      ? priced?.egp !== undefined && (priced.samePrice !== "no" || priced.foreignEgp !== undefined)
      : copy[id] !== undefined;
  const question = QUESTIONS.find((item) => item.id === id)!;
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {target && priced ? (
        <>
          <PickOne
            small
            label={w("form.activitySamePrice", { activity: priced.text })}
            choices={YES_NO.map((value) => ({ value, label: w(`lists.samePrice.${value}`) }))}
            value={priced.samePrice}
            onChange={(value) => setPriced({ samePrice: value as "yes" | "no" })}
          />
          <NumberInput
            label={
              priced.samePrice === "no"
                ? w("form.activityPriceEgyptian", { activity: priced.text })
                : proposalTitle(proposal, copy)
            }
            unit={w("form.unitEgp")}
            value={priced.egp}
            range={LIMITS.egp}
            onChange={(egp) => setPriced({ egp })}
          />
          {priced.samePrice === "no" && (
            <NumberInput
              label={w("form.activityPriceForeign", { activity: priced.text })}
              unit={w("form.unitEgp")}
              value={priced.foreignEgp}
              range={LIMITS.egp}
              onChange={(foreignEgp) => setPriced({ foreignEgp })}
            />
          )}
        </>
      ) : (
        <TripFormProvider value={{ ...form, answers: copy, set }}>
          <QuestionCard question={question} />
        </TripFormProvider>
      )}
      <Quotes said={proposal.said} />
      <div className="flex flex-wrap gap-3">
        <Button disabled={!ready} onClick={() => onSave(latest.current)}>
          {w("helper.save")}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {w("form.cancel")}
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------ the questions

function AskOne({
  title,
  id,
  onDone,
}: {
  title: Title;
  id: AnswerId;
  onDone: (is: "answered" | "skipped") => void;
}) {
  const { answers, set, options, w, locale } = useTripForm();
  const clashText = useClashText();
  const [tried, setTried] = useState(false);
  const question = QUESTIONS.find((item) => item.id === id)!;
  const left = leftToAsk(answers, options);
  const done = !left.some((item) => item.id === id);
  const wrong = shownClashes(withoutUnasked(answers, options), options).filter(
    (clash) => clash.question === id,
  );

  // The packing list starts with what the plan needs, ticked, as in its step.
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || id !== "bring" || answers.bring !== undefined) return;
    filled.current = true;
    set("bring", suggestedBring(answers, options));
  }, [answers, id, options, set]);

  return (
    <div className={card}>
      <h3 ref={title} tabIndex={-1} className="text-small font-bold text-primary outline-none">
        {w("helper.ask")}
        {left.length > 0 && (
          <span className="ms-2 font-semibold text-ink-muted">
            {w("helper.openLeft", { count: left.length, n: formatNumber(left.length, locale) })}
          </span>
        )}
      </h3>
      <QuestionCard question={question} />
      {wrong.map((clash, at) => (
        <Notice key={`${clash.id}-${at}`} tone="error">
          {clashText(clash)}
        </Notice>
      ))}
      {tried && !done && wrong.length === 0 && (
        <Notice tone="error">{w("helper.answerFirst")}</Notice>
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => (done ? onDone("answered") : setTried(true))}>
          {w("helper.next")}
        </Button>
        {!done && (
          <Button variant="secondary" onClick={() => onDone("skipped")}>
            {w("helper.skip")}
          </Button>
        )}
      </div>
    </div>
  );
}

function End({
  title,
  photoGaps,
  onGo,
  onAskAgain,
}: {
  title: Title;
  photoGaps: string[];
  onGo: (view: View) => void;
  onAskAgain: () => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const left = leftToAsk(answers, options);
  const open = left.length > 0;
  return (
    <div className={card}>
      <h3 ref={title} tabIndex={-1} className={titleClass}>
        {open
          ? w("helper.stillOpen", { count: left.length, n: formatNumber(left.length, locale) })
          : w("helper.allAnswered")}
      </h3>
      {open && (
        <>
          <ul className="list-disc ps-5 text-body text-ink">
            {left.map((question) => (
              <li key={question.id}>{w(`questions.${question.id}.ask`)}</li>
            ))}
          </ul>
          <div>
            <Button onClick={onAskAgain}>{w("helper.askAgain")}</Button>
          </div>
        </>
      )}
      <p className="max-w-prose text-body text-ink">{w("helper.end")}</p>
      {photoGaps.length > 0 ? (
        <Notice tone="info">
          {photoGaps.map((gap) => (
            <p key={gap}>{gap}</p>
          ))}
        </Notice>
      ) : (
        <p className="text-body font-semibold text-success">{w("helper.photosReady")}</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          variant={photoGaps.length > 0 && !open ? "primary" : "secondary"}
          onClick={() => onGo("photos")}
        >
          {w("helper.toPhotos")}
        </Button>
        <Button
          variant={photoGaps.length === 0 && !open ? "primary" : "secondary"}
          onClick={() => onGo("check")}
        >
          {w("form.toCheck")}
        </Button>
      </div>
    </div>
  );
}
