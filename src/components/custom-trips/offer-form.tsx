"use client";

import { useState, useTransition } from "react";
import { useRefusalText } from "@/app/[locale]/(staff)/admin/use-action-error";
import { useTripForm } from "@/components/trip-form/context";
import { FormFrame, type FormState } from "@/components/trip-form/form-frame";
import { PhotoStrip } from "@/components/trip-form/photo-strip";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { platform } from "@/config/platform";
import { Link, useRouter } from "@/i18n/navigation";
import { saveOfferDraft, sendOffer } from "@/lib/custom-trips/offer-actions";
import type { OfferPhoto } from "@/lib/custom-trips/queries";
import { formatNumber } from "@/lib/trips/format";
import type { Answers } from "@/lib/trips/standard/answers";
import { sameAnswers } from "@/lib/trips/standard/edit";
import type { TripOptions } from "@/lib/trips/standard/lists";
import { isComplete, withoutUnasked } from "@/lib/trips/standard/questions";
import type { TripFormMessages } from "@/lib/trips/standard/words";
import { OfferPhotos } from "./offer-photos";

// The standard trip form as an offer for one request (spec 0033 AC-8 to AC-11): what the traveler fixed is
// not asked, the lists cover every place they named, and the last button sends the page to them.

export type OfferFormProps = {
  requestId: string;
  messages: TripFormMessages;
  /** The lists, with the request's rules (`offer`). */
  options: TripOptions;
  answers: Answers;
  /** Null: nothing saved yet. */
  version: number | null;
  /** What the traveler reads now; null until it is sent. */
  live: Answers | null;
  photos: OfferPhoto[];
  /** The agency told Leal how it is paid; without it nothing can be sent. */
  payoutReady: boolean;
};

const { min } = platform.customTrips.offerPhotos;

export function OfferForm(props: OfferFormProps) {
  const { requestId, photos, live } = props;
  return (
    <FormFrame
      tripId={requestId}
      messages={props.messages}
      options={props.options}
      stored={props.answers}
      storedVersion={props.version}
      saveDraft={(answers, version) => saveOfferDraft({ requestId, answers, version })}
      canAsk={false}
      photosDone={() => photos.length >= min}
      photoGaps={(_asked, w) =>
        photos.length >= min ? [] : [w("offer.photosMissing", { min: String(min) })]
      }
      photosStep={({ onBusy, save }) => (
        <OfferPhotos
          requestId={requestId}
          photos={photos}
          sent={live !== null}
          onBusy={onBusy}
          save={save}
        />
      )}
      photoStrip={<PhotoStrip photos={photos.map(({ id, path }) => ({ id, path, box: "more" }))} />}
      status={(form) => <Status {...props} {...form} />}
      finish={(form) => <Send {...props} {...form} />}
    />
  );
}

type StateProps = Omit<OfferFormProps, "answers"> & FormState<number>;

/** The traveler already reads exactly these answers. */
function useUpToDate(answers: Answers, live: Answers | null): boolean {
  const { options } = useTripForm();
  return (
    live !== null && sameAnswers(withoutUnasked(answers, options), withoutUnasked(live, options))
  );
}

function Status({ answers, live, payoutReady }: StateProps) {
  const { w } = useTripForm();
  const current = useUpToDate(answers, live);
  return (
    <>
      {!payoutReady && (
        <Notice tone="error" className="flex flex-col items-start gap-1">
          <p>{w("offer.payout")}</p>
          <Link href="/portal/payout" className="underline underline-offset-4">
            {w("offer.payoutLink")}
          </Link>
        </Notice>
      )}
      {live && (
        <Notice tone={current ? "success" : "info"}>
          <p>{w(current ? "offer.sentTitle" : "offer.unsent")}</p>
          <p className="mt-1 font-normal">{w(current ? "offer.sentText" : "offer.updateHint")}</p>
        </Notice>
      )}
    </>
  );
}

function Send({ requestId, answers, live, photos, payoutReady, save, readVersion }: StateProps) {
  const { options, w, locale } = useTripForm();
  const refusalText = useRefusalText();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const current = useUpToDate(answers, live);
  const ready = isComplete(withoutUnasked(answers, options), options) && photos.length >= min;
  // The notice above the form already says that the traveler has this offer.
  if (current && !failure) return null;

  const submit = () =>
    startTransition(async () => {
      setFailure(null);
      if (!(await save())) return;
      const version = readVersion();
      if (version === null) return;
      const result = await sendOffer({ requestId, version });
      if (!result.ok) {
        setFailure(
          result.code === "payout_details_required" ? w("offer.payout") : refusalText(result),
        );
      }
      router.refresh();
    });

  return (
    <section className="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-card md:p-6">
      {ready ? (
        <p className="text-body font-semibold text-success">{w("form.allDone")}</p>
      ) : (
        photos.length < min && (
          <p className="text-body text-ink">
            {w("offer.photosMissing", { min: formatNumber(min, locale) })}
          </p>
        )
      )}
      {failure && <Notice tone="error">{failure}</Notice>}
      <Button
        disabled={!ready || !payoutReady}
        pending={pending}
        pendingLabel={w("offer.sending")}
        onClick={submit}
      >
        {w(live ? "offer.update" : "offer.send")}
      </Button>
      <p className="max-w-prose text-small text-ink-muted">
        {w(live ? "offer.updateHint" : "offer.sendHint")}
      </p>
    </section>
  );
}
