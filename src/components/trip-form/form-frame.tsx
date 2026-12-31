"use client";

import { useLocale } from "next-intl";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { ChatIcon, CheckIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { formatNumber } from "@/lib/trips/format";
import type { Answers } from "@/lib/trips/standard/answers";
import type { Words } from "@/lib/trips/standard/compose";
import type { TripOptions } from "@/lib/trips/standard/lists";
import {
  askedQuestions,
  type Chapter,
  chaptersOf,
  clashes,
  openQuestions,
  shownClashes,
  shownQuestions,
  suggestedBring,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { type TripFormMessages, wordsOver } from "@/lib/trips/standard/words";
import { CheckPage, useClashText } from "./check-page";
import { TripFormProvider, useTripForm } from "./context";
import { PagePreview } from "./preview";
import { QuestionCard } from "./question-card";
import { type SaveDraft, type SaveState, useDraft } from "./use-draft";

// The frame of the standard form (spec 0031): its steps, each with the instructions beside the question
// and the page's own sentences under it, then one page to check. A public trip (`TripForm`) and an offer
// for a custom trip request (`OfferForm`, spec 0033) bring their own photos step, saving, and last button.

/** `chat`: the trip helper (spec 0038), only on a form that has one. */
export type View = Chapter | "check" | "chat";
type PhotosDone = (asked: Answers) => boolean;

/** What the last page needs to publish or send. */
export type FormState<Version> = {
  answers: Answers;
  /** Nothing was saved since the page loaded, so what the server said then still holds. */
  unchanged: boolean;
  /** Saves now; false when it could not. */
  save: () => Promise<boolean>;
  readVersion: () => Version | null;
};

export function FormFrame<Version extends string | number>({
  tripId,
  messages,
  options,
  stored,
  storedVersion,
  saveDraft,
  canAsk,
  photosDone,
  photoGaps,
  photosStep,
  photoStrip,
  status,
  finish,
  datesPanel,
  helper,
}: {
  /** Spec 0034: the live trip's dates box, shown in the Pricing step. */
  datesPanel?: ReactNode;
  /** The trip a missing list item is asked for; an offer has none. */
  tripId: string;
  messages: TripFormMessages;
  options: TripOptions;
  /** The saved answers, and their version (null: nothing saved yet). */
  stored: Answers;
  storedVersion: Version | null;
  saveDraft: SaveDraft<Version>;
  /** Shows "Not in the list?". */
  canAsk: boolean;
  photosDone: PhotosDone;
  /** What the photos still lack, in words. */
  photoGaps: (asked: Answers, w: Words) => string[];
  photosStep: (form: {
    onBusy: (busy: boolean) => void;
    save: () => Promise<boolean>;
  }) => ReactNode;
  photoStrip: ReactNode;
  status: (form: FormState<Version>) => ReactNode;
  finish: (form: FormState<Version>) => ReactNode;
  /** Spec 0038: the trip helper, shown in place of a step; an offer has none. */
  helper?: (chat: HelperProps) => ReactNode;
}) {
  const locale = useLocale() as AppLocale;
  const w = useMemo<Words>(() => {
    const words = wordsOver(messages, locale);
    return (key, values) => words(key, { brand: brand.name[locale], ...values });
  }, [messages, locale]);

  const [view, setView] = useState<View>(() => firstView(stored, options, photosDone));
  const [initial] = useState(() => withBring(stored, options, view));
  const { answers, set, state, save, version, readVersion } = useDraft({
    saveDraft,
    initial,
    stored,
    storedVersion,
    options,
  });
  const [uploading, setUploading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // A new step starts at its heading, for eyes and for screen readers.
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, [view]);

  function go(next: View) {
    const filled = withBring(answers, options, next);
    if (filled !== answers) set("bring", filled.bring);
    void save();
    moved.current = true;
    setView(next);
  }

  const form = { answers, unchanged: version === storedVersion, save, readVersion };
  const words = options.offer ? "offer" : "form";
  const value = { tripId, locale, options, answers, set, w, canAsk, datesPanel };
  return (
    <TripFormProvider value={value}>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <Steps view={view} photosDone={photosDone} disabled={uploading} onGo={go} />
        <div className="flex min-w-0 flex-col gap-6">
          {helper && view !== "chat" && (
            <HelperCard disabled={uploading} onOpen={() => go("chat")} />
          )}
          {status(form)}
          <SaveLine state={state} onRetry={() => void save()} />
          {view === "chat" ? (
            <>
              <div className="flex flex-col gap-2">
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="scroll-mt-6 text-h2 font-bold text-ink outline-none md:text-h2-lg"
                >
                  {w("helper.title")}
                </h2>
                <p className="max-w-prose text-body text-ink-muted">{w("helper.intro")}</p>
              </div>
              {helper && (
                <HelperView
                  draw={helper}
                  photoGaps={photoGaps(withoutUnasked(answers, options), w)}
                  onGo={go}
                />
              )}
            </>
          ) : view === "check" ? (
            <>
              <div className="flex flex-col gap-2">
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="scroll-mt-6 text-h2 font-bold text-ink outline-none md:text-h2-lg"
                >
                  {w(`${words}.checkTitle`)}
                </h2>
                <p className="max-w-prose text-body text-ink-muted">{w(`${words}.checkIntro`)}</p>
              </div>
              <CheckPage photoGaps={photoGaps} photoStrip={photoStrip} onEdit={go} />
              {finish(form)}
            </>
          ) : (
            <Step
              key={view}
              chapter={view}
              photos={photosStep({ onBusy: setUploading, save })}
              heading={heading}
              uploading={uploading}
              onGo={go}
            />
          )}
        </div>
      </div>
    </TripFormProvider>
  );
}

/** Opens where the agency left off: the first step with something open, else the check page. */
function firstView(answers: Answers, options: TripOptions, photosDone: PhotosDone): View {
  const open = openQuestions(answers, options)[0];
  if (open) return open.chapter;
  return photosDone(withoutUnasked(answers, options)) ? "check" : "photos";
}

/** The packing list starts with what the plan needs, ticked. */
function withBring(answers: Answers, options: TripOptions, view: View): Answers {
  return view === "prepare" && answers.bring === undefined
    ? { ...answers, bring: suggestedBring(answers, options) }
    : answers;
}

function chapterDone(
  chapter: Chapter,
  answers: Answers,
  options: TripOptions,
  photosDone: PhotosDone,
): boolean {
  const asked = withoutUnasked(answers, options);
  if (chapter === "photos") return photosDone(asked);
  const questions = askedQuestions(answers, options).filter((item) => item.chapter === chapter);
  const wrong = clashes(asked, options);
  return (
    !openQuestions(answers, options).some((item) => item.chapter === chapter) &&
    !questions.some((item) => wrong.some((clash) => clash.question === item.id))
  );
}

// ------------------------------------------------------------------------------ the frame

function Steps({
  view,
  photosDone,
  disabled,
  onGo,
}: {
  view: View;
  photosDone: PhotosDone;
  disabled: boolean;
  onGo: (view: View) => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const ready = useHydrated();
  const chapters = chaptersOf(options);
  const done = chapters.filter((chapter) => chapterDone(chapter, answers, options, photosDone));
  const items: { id: View; name: string; done: boolean }[] = [
    ...chapters.map((chapter) => ({
      id: chapter,
      name: w(`chapters.${chapter}`),
      done: done.includes(chapter),
    })),
    { id: "check", name: w(options.offer ? "offer.checkTitle" : "form.checkTitle"), done: false },
  ];
  return (
    <nav
      aria-label={w("form.steps")}
      className="rounded-card bg-surface p-4 shadow-card lg:sticky lg:top-6"
    >
      <div aria-hidden="true" className="mb-3 h-2 overflow-hidden rounded-full bg-bg">
        <div
          className="h-full rounded-full bg-success transition-[width]"
          style={{ width: `${(done.length / chapters.length) * 100}%` }}
        />
      </div>
      <ol className="relative flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        {items.map((item, index) => {
          const current = item.id === view;
          return (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                disabled={!ready || disabled}
                aria-current={current ? "step" : undefined}
                onClick={() => onGo(item.id)}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-control px-2.5 text-start text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 ${current ? "bg-primary text-surface" : "text-ink hover:bg-bg"}`}
              >
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full border text-small ${current ? "border-surface" : item.done ? "border-success bg-success text-surface" : "border-ink-muted/50"}`}
                >
                  {item.done && !current ? (
                    <CheckIcon className="size-4" />
                  ) : (
                    <span aria-hidden="true">{formatNumber(index + 1, locale)}</span>
                  )}
                </span>
                <span className="whitespace-nowrap lg:whitespace-normal">
                  {item.name}
                  {item.done && <span className="sr-only"> ({w("form.done")})</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type HelperProps = { photoGaps: string[]; onGo: (view: View) => void };
const HelperView = ({ draw, ...chat }: HelperProps & { draw: (chat: HelperProps) => ReactNode }) =>
  draw(chat);

/** Spec 0038: the way into the trip helper, above every step. */
function HelperCard({ disabled, onOpen }: { disabled: boolean; onOpen: () => void }) {
  const { w } = useTripForm();
  const ready = useHydrated();
  return (
    <section
      aria-labelledby="helper-card"
      className="flex flex-col items-start gap-3 rounded-card border border-primary/40 bg-primary/5 p-5 md:p-6"
    >
      <h2 id="helper-card" className="flex items-center gap-2 text-h3 font-bold text-primary">
        <ChatIcon className="size-6 shrink-0" />
        {w("helper.title")}
      </h2>
      <p className="max-w-prose text-body text-ink">{w("helper.card")}</p>
      <Button disabled={!ready || disabled} onClick={onOpen}>
        {w("helper.open")}
      </Button>
    </section>
  );
}

function SaveLine({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const { w } = useTripForm();
  const message = useActionError();
  if (state.is === "changed") {
    return (
      <Notice tone="error" className="flex flex-col items-start gap-3">
        <p>{w("form.changedElsewhere")}</p>
        <Button variant="secondary" onClick={() => window.location.reload()}>
          {w("form.reload")}
        </Button>
      </Notice>
    );
  }
  if (state.is === "unsaved" && state.code) {
    return (
      <Notice tone="error" className="flex flex-wrap items-center gap-3">
        <span>
          {w("form.notSaved")}. {message(state.code)}
        </span>
        <Button variant="secondary" onClick={onRetry}>
          {w("form.tryAgain")}
        </Button>
      </Notice>
    );
  }
  return (
    <p className="text-small text-ink-muted" role="status">
      {state.is === "saved" ? `${w("form.saved")}. ${w("form.leave")}` : w("form.saving")}
    </p>
  );
}

// ------------------------------------------------------------------------------ one step

function Step({
  chapter,
  photos,
  heading,
  uploading,
  onGo,
}: {
  chapter: Chapter;
  /** The photos step, which each kind of form draws itself. */
  photos: ReactNode;
  heading: React.RefObject<HTMLHeadingElement | null>;
  uploading: boolean;
  onGo: (view: View) => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const clashText = useClashText();
  const ready = useHydrated();
  const chapters = chaptersOf(options);
  const index = chapters.indexOf(chapter);
  const previous = chapters[index - 1];
  const next = chapters[index + 1] ?? "check";
  const questions = shownQuestions(answers, options).filter((item) => item.chapter === chapter);
  const wrong = shownClashes(withoutUnasked(answers, options), options);
  const open =
    chapter === "photos"
      ? 0
      : openQuestions(answers, options).filter((item) => item.chapter === chapter).length;

  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="text-small font-semibold text-ink-muted">
          {w("form.step", {
            n: formatNumber(index + 1, locale),
            total: formatNumber(chapters.length, locale),
          })}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-6 text-h2 font-bold text-ink outline-none md:text-h2-lg"
        >
          {w(`chapters.${chapter}`)}
        </h2>
      </div>
      {/* Answers given before React runs would be lost, so the controls wait for it. */}
      <fieldset disabled={!ready} className="contents">
        {chapter === "photos" ? (
          photos
        ) : (
          <div className="flex flex-col gap-4">
            {questions.map((question) => (
              <div
                key={question.id}
                className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
              >
                <QuestionCard question={question} />
                {wrong
                  .filter((clash) => clash.question === question.id)
                  .map((clash, at) => (
                    <Notice key={`${clash.id}-${at}`} tone="error">
                      {clashText(clash)}
                    </Notice>
                  ))}
              </div>
            ))}
          </div>
        )}
      </fieldset>
      {chapter !== "photos" && (
        <section
          aria-labelledby="preview-title"
          className="flex flex-col gap-4 rounded-card border border-dashed border-primary/40 bg-primary/5 p-5 md:p-6"
        >
          <h3 id="preview-title" className="text-small font-bold text-primary">
            {w("form.preview")}
          </h3>
          <PagePreview chapter={chapter} />
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {previous && (
          <Button variant="secondary" disabled={!ready || uploading} onClick={() => onGo(previous)}>
            {w("form.back")}
          </Button>
        )}
        <Button disabled={!ready || uploading} onClick={() => onGo(next)}>
          {w(next === "check" ? "form.toCheck" : "form.next")}
        </Button>
        {open > 0 && (
          <p className="text-small text-ink-muted">
            {w("form.openHere", { count: open, n: formatNumber(open, locale) })}
          </p>
        )}
      </div>
    </>
  );
}
