"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";
import { useRefusalText } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/config/brand";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatNumber, localeTag } from "@/lib/trips/format";
import { saveTripDraft, submitTripForm } from "@/lib/trips/standard/actions";
import type { Answers } from "@/lib/trips/standard/answers";
import { sameAnswers } from "@/lib/trips/standard/edit";
import { boxWords, PHOTO_RULES, type TripOptions } from "@/lib/trips/standard/lists";
import type { HeldBack } from "@/lib/trips/standard/load";
import { type FormMedia, photoState } from "@/lib/trips/standard/photos";
import { isComplete, withoutUnasked } from "@/lib/trips/standard/questions";
import type { TripFormMessages } from "@/lib/trips/standard/words";
import { useTripForm } from "./context";
import { FormFrame, type FormState } from "./form-frame";
import { PhotoStrip } from "./photo-strip";
import { PhotosChapter } from "./photos-chapter";
import { startTalk, TripChat } from "./trip-chat";

// The standard trip form (spec 0031): nine short steps of follow up questions with closed answers, then
// one page to check and publish. Shared by the agency portal and Admin. Every answer saves by itself.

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
  /** Spec 0034: the live trip's dates box, drawn in the Pricing step. */
  datesPanel?: ReactNode;
  /** Spec 0038: "Paste your trip and we fill it in". */
  helper: boolean;
};

export function TripForm(props: TripFormProps) {
  const { tripId, messages, options, media, viewer } = props;
  const locale = useLocale() as AppLocale;
  // Kept here, so the chat goes on where it was after a look at the steps.
  const [talk, setTalk] = useState(startTalk);
  return (
    <FormFrame
      tripId={tripId}
      messages={messages}
      options={options}
      stored={props.answers}
      storedVersion={props.version}
      saveDraft={(answers, version) => saveTripDraft({ tripId, answers, version })}
      canAsk={viewer === "agency"}
      photosDone={(asked) => photoState(asked, media).complete}
      photoGaps={(asked, w) => {
        const photos = photoState(asked, media);
        if (photos.missing.length > 0) {
          const boxes = photos.missing.map((box) =>
            w(`boxes.${boxWords(box).key}.label`, boxWords(box).values),
          );
          return [w("form.photosMissing", { boxes: boxes.join(" · ") })];
        }
        return photos.complete
          ? []
          : [w("form.photosFew", { min: formatNumber(PHOTO_RULES.min, locale) })];
      }}
      photosStep={({ onBusy }) => (
        <PhotosChapter media={media} standard={props.standard} onBusy={onBusy} />
      )}
      photoStrip={
        <PhotoStrip
          photos={media.flatMap(({ id, kind, slot, path, review }) =>
            kind === "photo" && slot !== null
              ? [{ id, path, box: slot, refused: review === "rejected" }]
              : [],
          )}
        />
      }
      status={(form) => <StatusLines {...props} {...form} />}
      finish={(form) => <Publish {...props} {...form} />}
      datesPanel={props.datesPanel}
      helper={
        props.helper
          ? (chat) => <TripChat tripId={tripId} talk={talk} setTalk={setTalk} {...chat} />
          : undefined
      }
    />
  );
}

// ------------------------------------------------------------------------------ publishing

type StatusProps = Omit<TripFormProps, "answers"> & FormState<string>;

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
}: StatusProps) {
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
