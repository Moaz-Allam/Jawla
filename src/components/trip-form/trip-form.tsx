"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useActionError, useRefusalText } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { brand } from "@/config/brand";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatNumber, localeTag } from "@/lib/trips/format";
import { submitTripForm } from "@/lib/trips/standard/actions";
import type { Answers } from "@/lib/trips/standard/answers";
import type { Words } from "@/lib/trips/standard/compose";
import { sameAnswers } from "@/lib/trips/standard/edit";
import type { TripOptions } from "@/lib/trips/standard/lists";
import type { HeldBack } from "@/lib/trips/standard/load";
import { type FormMedia, photoState } from "@/lib/trips/standard/photos";
import {
  askedQuestions,
  CHAPTERS,
  type Chapter,
  clashes,
  shownClashes,
  isComplete,
  openQuestions,
  suggestedBring,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { type TripFormMessages, wordsOver } from "@/lib/trips/standard/words";
import { CheckPage, useClashText } from "./check-page";
import { TripFormProvider, useTripForm } from "./context";
import { PhotosChapter } from "./photos-chapter";
import { PagePreview } from "./preview";
import { QuestionCard } from "./question-card";
import { type SaveState, useDraft } from "./use-draft";

// The standard trip form (spec 0031): nine short steps of follow up questions with closed answers, the
// instructions beside each question, and the page's own sentences under them; then one page to check
// and publish. Shared by the agency portal and Admin. Every answer saves by itself.

type View = Chapter | "check";

export type TripFormProps = {
  tripId: string;
  messages: TripFormMessages;
  options: TripOptions;
  /** The saved answers, and when they were saved (null: nothing saved yet). */
  answers: Answers;
  version: string | null;
  /** The answers behind the live page. */
  live: Answers | null;
  published: boolean;
  firstPublished: boolean;
  /** False for a trip from before the form. */
  standard: boolean;
  waiting: boolean;
  /** Why the trip did not go live after its photos passed. */
  heldBack: HeldBack | null;
  /** Leaving times of dates still to come (Egypt time, HH:MM), each once. */
  dateTimes?: string[];
  hiddenByAdmin: boolean;
  media: FormMedia[];
  viewer: "agency" | "admin";
};

export function TripForm(props: TripFormProps) {
  const { tripId, messages, options, media, viewer } = props;
  const locale = useLocale() as AppLocale;
  const w = useMemo<Words>(() => {
    const words = wordsOver(messages, locale);
    return (key, values) => words(key, { brand: brand.name[locale], ...values });
  }, [messages, locale]);

  const [view, setView] = useState<View>(() => firstView(props.answers, options, media));
  const [initial] = useState(() => withBring(props.answers, options, view));
  const { answers, set, state, save, version, readVersion } = useDraft({
    tripId,
    initial,
    stored: props.answers,
    storedVersion: props.version,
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

  const value = { tripId, locale, options, answers, set, w, canAsk: viewer === "agency" };
  return (
    <TripFormProvider value={value}>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <Steps view={view} media={media} disabled={uploading} onGo={go} />
        <div className="flex min-w-0 flex-col gap-6">
          <StatusLines {...props} answers={answers} unchanged={version === props.version} />
          <SaveLine state={state} onRetry={() => void save()} />
          {view === "check" ? (
            <>
              <div className="flex flex-col gap-2">
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="scroll-mt-6 text-h2 font-bold text-ink outline-none md:text-h2-lg"
                >
                  {w("form.checkTitle")}
                </h2>
                <p className="max-w-prose text-body text-ink-muted">{w("form.checkIntro")}</p>
              </div>
              <CheckPage media={media} onEdit={go} />
              <Publish
                {...props}
                answers={answers}
                unchanged={version === props.version}
                save={save}
                readVersion={readVersion}
              />
            </>
          ) : (
            <Step
              key={view}
              chapter={view}
              media={media}
              standard={props.standard}
              heading={heading}
              uploading={uploading}
              onBusy={setUploading}
              onGo={go}
            />
          )}
        </div>
      </div>
    </TripFormProvider>
  );
}

/** Opens where the agency left off: the first step with something open, else the check page. */
function firstView(answers: Answers, options: TripOptions, media: FormMedia[]): View {
  const open = openQuestions(answers, options)[0];
  if (open) return open.chapter;
  return photoState(withoutUnasked(answers, options), media).complete ? "check" : "photos";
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
  media: FormMedia[],
): boolean {
  const asked = withoutUnasked(answers, options);
  if (chapter === "photos") return photoState(asked, media).complete;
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
  media,
  disabled,
  onGo,
}: {
  view: View;
  media: FormMedia[];
  disabled: boolean;
  onGo: (view: View) => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const ready = useHydrated();
  const done = CHAPTERS.filter((chapter) => chapterDone(chapter, answers, options, media));
  const items: { id: View; name: string; done: boolean }[] = [
    ...CHAPTERS.map((chapter) => ({
      id: chapter,
      name: w(`chapters.${chapter}`),
      done: done.includes(chapter),
    })),
    { id: "check", name: w("form.checkTitle"), done: false },
  ];
  return (
    <nav
      aria-label={w("form.steps")}
      className="rounded-card bg-surface p-4 shadow-card lg:sticky lg:top-6"
    >
      <div aria-hidden="true" className="mb-3 h-2 overflow-hidden rounded-full bg-bg">
        <div
          className="h-full rounded-full bg-success transition-[width]"
          style={{ width: `${(done.length / CHAPTERS.length) * 100}%` }}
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
  media,
  standard,
  heading,
  uploading,
  onBusy,
  onGo,
}: {
  chapter: Chapter;
  media: FormMedia[];
  standard: boolean;
  heading: React.RefObject<HTMLHeadingElement | null>;
  uploading: boolean;
  onBusy: (busy: boolean) => void;
  onGo: (view: View) => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const clashText = useClashText();
  const ready = useHydrated();
  const index = CHAPTERS.indexOf(chapter);
  const previous = CHAPTERS[index - 1];
  const next = CHAPTERS[index + 1] ?? "check";
  const questions = askedQuestions(answers, options).filter((item) => item.chapter === chapter);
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
            total: formatNumber(CHAPTERS.length, locale),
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
          <PhotosChapter media={media} standard={standard} onBusy={onBusy} />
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

// ------------------------------------------------------------------------------ publishing

type StatusProps = TripFormProps & {
  /** Nothing was saved since the page loaded, so what the server said then still holds. */
  unchanged: boolean;
};

function StatusLines({
  standard,
  published,
  waiting,
  heldBack,
  unchanged,
  hiddenByAdmin,
  viewer,
  answers,
  media,
}: StatusProps) {
  const { options, w } = useTripForm();
  const t = useTranslations("admin.trips.readiness");
  const refusalText = useRefusalText();
  const locale = useLocale() as AppLocale;
  const photos = photoState(withoutUnasked(answers, options), media);
  // Sent, but a photo it needs came back or was removed: the next move is the agency's.
  const cameBack = !photos.complete;
  return (
    <>
      {hiddenByAdmin && viewer === "agency" && (
        <Notice tone="error">{t("hiddenAgency", { brand: brand.name[locale] })}</Notice>
      )}
      {!standard && (
        <Notice tone="info">
          <p>{w("form.oldTripTitle")}</p>
          <p className="mt-1 font-normal">
            {published ? w("form.oldTripText") : w("form.checkIntro")}
          </p>
        </Notice>
      )}
      {heldBack && unchanged && (
        <Notice tone="error">
          <p>{w("form.heldBackTitle")}</p>
          <p className="mt-1 font-normal">
            {w("form.heldBackText", { reason: refusalText(heldBack) })}
          </p>
        </Notice>
      )}
      {waiting && unchanged && !photos.approved && (
        <Notice tone={cameBack ? "error" : "info"}>
          <p>{w(cameBack ? "form.photoBackTitle" : "form.waitingTitle")}</p>
          <p className="mt-1 font-normal">
            {w(cameBack ? "form.photoBackText" : "form.waitingText")}
          </p>
        </Notice>
      )}
    </>
  );
}

function Publish({
  tripId,
  answers,
  live,
  published,
  firstPublished,
  standard,
  waiting,
  hiddenByAdmin,
  dateTimes = [],
  unchanged,
  media,
  viewer,
  save,
  readVersion,
}: StatusProps & {
  save: () => Promise<boolean>;
  readVersion: () => string | null;
}) {
  const { options, w, locale } = useTripForm();
  const refusalText = useRefusalText();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  const asked = withoutUnasked(answers, options);
  const photos = photoState(asked, media);
  const ready = isComplete(asked, options) && photos.complete;
  const current = published && standard && sameAnswers(asked, live);
  // Once every photo has passed there is nothing left to wait for: the button is back.
  const sent = waiting && unchanged && !photos.approved;
  const otherTimes = asked.start ? dateTimes.filter((time) => time !== asked.start) : [];

  const submit = () =>
    startTransition(async () => {
      setFailure(null);
      if (!(await save())) return;
      const version = readVersion();
      if (version === null) return;
      const result = await submitTripForm({ tripId, version });
      if (!result.ok) {
        setFailure(refusalText(result));
      }
      router.refresh();
    });

  // Dates sold before keep their time, so the agency hears when the page says another one.
  const datesNote = otherTimes.length > 0 && (
    <Notice tone="info">
      {w("form.datesOtherTime", {
        times: new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(otherTimes),
        start: asked.start ?? "",
      })}
    </Notice>
  );
  if (current) {
    return (
      <>
        <Notice tone="success">
          <p>{w("form.liveTitle")}</p>
          <p className="mt-1 font-normal">{w("form.liveUpdated")}</p>
        </Notice>
        {datesNote}
      </>
    );
  }
  const sends = ready && !photos.approved;
  const label = sends
    ? "form.send"
    : published
      ? "form.update"
      : firstPublished
        ? "form.publishAgain"
        : "form.publish";
  return (
    <section className="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-card md:p-6">
      {ready && <p className="text-body font-semibold text-success">{w("form.allDone")}</p>}
      {published && standard && (
        <p className="text-body font-semibold text-ink">{w("form.unsentChanges")}</p>
      )}
      {datesNote}
      {failure && <Notice tone="error">{failure}</Notice>}
      {!sent && (
        <Button
          disabled={!ready || (hiddenByAdmin && viewer === "agency")}
          pending={pending}
          pendingLabel={w("form.publishing")}
          onClick={submit}
        >
          {w(label)}
        </Button>
      )}
      {sent ? (
        <p className="text-body text-ink">
          {w(photos.complete ? "form.waitingText" : "form.photoBackText")}
        </p>
      ) : (
        <p className="max-w-prose text-small text-ink-muted">
          {sends ? w("form.sendHint") : published ? w("form.updateHint") : null}
        </p>
      )}
    </section>
  );
}
