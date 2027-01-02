"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { type ChangeEvent, type ReactNode, useId, useState } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { CrossCircleIcon, PlayIcon, UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import { type MediaProblem, PHOTO_PICK_TYPES, VIDEO_TYPE } from "@/lib/media/browser";
import { type SendResult, sendPhoto, sendVideo } from "@/lib/media/send";
import { formatNumber } from "@/lib/trips/format";
import { addTripMedia, deleteTripMedia, prepareMediaUpload } from "@/lib/trips/media-actions";
import { mediaUrl } from "@/lib/trips/media-url";
import { MEDIA_LIMITS } from "@/lib/trips/schemas";
import { boxWords, boxDay, PHOTO_RULES, type PhotoBox } from "@/lib/trips/standard/lists";
import {
  boxPhoto,
  dayPhotos,
  type FormMedia,
  isOutdated,
  photoState,
} from "@/lib/trips/standard/photos";
import { photoBoxes, withoutUnasked } from "@/lib/trips/standard/questions";
import { useTripForm } from "./context";
import { questionClass } from "./controls";

// The photos step (spec 0031, owner 2026-12-28): one box per picture a traveler looks for, each with a
// drawing of what belongs there, and the rules beside them. The form checks the shape and the size; a
// person at Leal looks at every photo before travelers see it.

const MORE_MAX = 7;

export function PhotosChapter({
  media,
  standard,
  onBusy,
}: {
  media: FormMedia[];
  standard: boolean;
  /** An upload is running, so the page must stay open. */
  onBusy: (busy: boolean) => void;
}) {
  const { tripId, answers, options, w, locale } = useTripForm();
  const tMedia = useTranslations("admin.trips.media");
  const message = useActionError();
  const router = useRouter();
  const [working, setWorking] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ at: string; text: string } | null>(null);

  const asked = withoutUnasked(answers, options);
  // Spec 0040 (owner 2027-01-02): the cover, then the photos of each day of the plan, day by day.
  const allBoxes = photoBoxes(asked);
  const boxes = allBoxes.filter((box) => boxDay(box) === null);
  const dayBoxes = allBoxes.filter((box) => boxDay(box) !== null);
  const state = photoState(asked, media);
  const extra = media.filter((item) => item.slot === "more");
  const videos = media.filter((item) => item.kind === "video");
  const old = media.filter((item) => item.kind === "photo" && item.slot === null).length;

  async function run(at: string, work: () => Promise<string | null>) {
    setFailure(null);
    setWorking(at);
    onBusy(true);
    let text: string | null;
    try {
      text = await work();
    } catch {
      text = message("upload_failed");
    }
    onBusy(false);
    setWorking(null);
    if (text) setFailure({ at, text });
    router.refresh();
  }
  const refusal = (result: SendResult, name: string): string | null =>
    result.ok
      ? null
      : "problem" in result
        ? tMedia(PROBLEMS[result.problem], { name })
        : message(result.code);
  const prepare = (
    kind: "photo" | "video",
    contentType: string,
    byteSize: number,
    posterBytes?: number,
  ) =>
    prepareMediaUpload({
      target: "trip",
      id: tripId,
      kind,
      contentType,
      byteSize,
      posterBytes,
      boxed: kind === "photo",
    });

  const addPhotos = (slot: PhotoBox, files: File[]) =>
    run(slot, async () => {
      for (const file of files) {
        const result = await sendPhoto(
          {
            prepare,
            add: (item) => addTripMedia({ tripId, slot, ...item }),
            // Spec 0035 (owner 2026-12-31): any shape, at least minWidth wide.
            refuse: ({ width }) => (width < PHOTO_RULES.minWidth ? "photo_too_small" : null),
          },
          file,
        );
        const text = refusal(result, file.name);
        if (text) return files.length > 1 ? `${file.name}: ${text}` : text;
      }
      return null;
    });
  const addVideo = (file: File) =>
    run("video", async () =>
      refusal(
        await sendVideo({ prepare, add: (item) => addTripMedia({ tripId, ...item }) }, file),
        file.name,
      ),
    );
  const remove = (at: string, mediaId: string) =>
    run(at, async () => {
      const result = await deleteTripMedia({ mediaId });
      return result.ok ? null : message(result.code);
    });

  const failed = (at: string) => failure?.at === at && <Notice tone="error">{failure.text}</Notice>;

  return (
    <div className="flex flex-col gap-6">
      <PhotoRules />
      <p className="text-body font-semibold text-ink" aria-live="polite">
        {w("form.photosCount", {
          count: state.count,
          n: formatNumber(state.count, locale),
          min: formatNumber(PHOTO_RULES.min, locale),
          goal: formatNumber(PHOTO_RULES.goal, locale),
        })}
      </p>
      {!standard && old > 0 && (
        <Notice tone="info">
          {w("form.photoOld", { count: old, n: formatNumber(old, locale) })}
        </Notice>
      )}
      <ul className="grid gap-5 sm:grid-cols-2">
        {boxes.map((box) => {
          const photo = boxPhoto(media, box);
          // The page shows it until its replacement passes.
          const live = media.some((item) => item.slot === box && item.onPage);
          const name = w(`boxes.${boxWords(box).key}.label`, boxWords(box).values);
          return (
            <li
              key={box}
              className="flex flex-col gap-3 rounded-card border border-ink-muted/25 bg-surface p-4"
            >
              <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-bg">
                {photo ? (
                  <Image
                    src={mediaUrl(photo.path)}
                    alt={name}
                    fill
                    sizes="(min-width: 640px) 24rem, 90vw"
                    className="object-cover"
                  />
                ) : (
                  <Image
                    src={`/images/photo-guide/${box}.svg`}
                    alt=""
                    fill
                    unoptimized
                    className="object-cover opacity-80"
                  />
                )}
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="text-body font-bold text-ink">{name}</h3>
                <p className="text-small text-ink-muted">
                  {w(`boxes.${boxWords(box).key}.hint`, boxWords(box).values)}
                </p>
              </div>
              {photo && (
                <ReviewLine
                  item={photo}
                  keepsOld={live && !photo.onPage}
                  outdated={isOutdated(asked, photo)}
                />
              )}
              {failed(box)}
              <div className="mt-auto flex flex-wrap gap-2">
                <FileButton
                  accept={PHOTO_PICK_TYPES.join(",")}
                  label={w(photo ? "form.photoReplace" : "form.photoAddTo", { box: name })}
                  busy={working === box}
                  disabled={working !== null}
                  secondary={photo !== null}
                  onFiles={(files) => void addPhotos(box, files.slice(0, 1))}
                >
                  {working === box
                    ? w("form.photoUploading")
                    : w(photo ? "form.replace" : "form.photoAdd")}
                </FileButton>
                {photo && (
                  <Button
                    variant="secondary"
                    aria-label={w("form.photoRemove", { box: name })}
                    disabled={working !== null}
                    onClick={() => void remove(box, photo.id)}
                  >
                    {w("form.remove")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {dayBoxes.map((box) => {
        const day = boxDay(box)!;
        const photos = dayPhotos(media, box);
        const stop = (asked.stops ?? []).find(
          (item) => (asked.length === "overnight" ? (item.day ?? 1) : 1) === day,
        );
        const things = [
          ...(stop?.doing ?? []).map(
            (item) => options.activities.find((activity) => activity.code === item.id)?.label ?? "",
          ),
          ...(stop?.typed ?? []).map((item) => item.text),
        ].filter(Boolean);
        const name =
          asked.length === "overnight"
            ? w("form.dayPhotos", { n: formatNumber(day, locale) })
            : w("form.theDayPhotos");
        // Up to 5 a day, and 15 on the page in all (the trip's photo limit).
        const left = Math.min(PHOTO_RULES.dayMax - photos.length, PHOTO_RULES.max - state.count);
        return (
          <section
            key={box}
            aria-labelledby={`photos-${box}`}
            className="flex flex-col gap-3 rounded-card border border-ink-muted/25 bg-surface p-4"
          >
            <h3 id={`photos-${box}`} className="text-body font-bold text-ink">
              {name}
            </h3>
            {things.length > 0 && (
              <p className="text-small text-ink-muted" dir="auto">
                {things.join(" · ")}
              </p>
            )}
            <p className="text-small text-ink-muted">
              {w("form.dayPhotosHint", { max: formatNumber(PHOTO_RULES.dayMax, locale) })}
            </p>
            {photos.length > 0 && (
              <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
                {photos.map((photo, index) => {
                  const label = `${name} ${formatNumber(index + 1, locale)}`;
                  return (
                    <li key={photo.id} className="flex flex-col gap-2">
                      <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-bg">
                        <Image
                          src={mediaUrl(photo.path)}
                          alt={label}
                          fill
                          sizes="(min-width: 768px) 16rem, 45vw"
                          className="object-cover"
                        />
                      </div>
                      <ReviewLine item={photo} outdated={isOutdated(asked, photo)} />
                      <RemoveButton
                        label={w("form.photoRemove", { box: label })}
                        disabled={working !== null}
                        onClick={() => void remove(box, photo.id)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {failed(box)}
            {left > 0 && (
              <FileButton
                accept={PHOTO_PICK_TYPES.join(",")}
                multiple
                label={w("form.photoAddTo", { box: name })}
                busy={working === box}
                disabled={working !== null}
                secondary={photos.length > 0}
                onFiles={(files) => void addPhotos(box, files.slice(0, left))}
              >
                {working === box ? w("form.photoUploading") : w("form.photoAdd")}
              </FileButton>
            )}
          </section>
        );
      })}

      {dayBoxes.length === 0 && (
        <section aria-labelledby="more-photos" className="flex flex-col gap-3">
          <h3 id="more-photos" className={questionClass}>
            {w("boxes.more.label")}
            {state.missing.length > 0 || state.count >= PHOTO_RULES.min ? (
              <span className="ms-2 text-small font-normal text-ink-muted">
                {w("form.optional")}
              </span>
            ) : null}
          </h3>
          <p className="text-small text-ink-muted">{w("boxes.more.hint")}</p>
          {extra.length > 0 && (
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
              {extra.map((photo, index) => {
                const name = `${w("boxes.more.label")} ${formatNumber(index + 1, locale)}`;
                return (
                  <li key={photo.id} className="flex flex-col gap-2">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-bg">
                      <Image
                        src={mediaUrl(photo.path)}
                        alt={name}
                        fill
                        sizes="(min-width: 768px) 16rem, 45vw"
                        className="object-cover"
                      />
                    </div>
                    <ReviewLine item={photo} outdated={isOutdated(asked, photo)} />
                    <RemoveButton
                      label={w("form.photoRemove", { box: name })}
                      disabled={working !== null}
                      onClick={() => void remove("more", photo.id)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {failed("more")}
          {extra.length < MORE_MAX && (
            <FileButton
              accept={PHOTO_PICK_TYPES.join(",")}
              multiple
              label={w("form.photoAddTo", { box: w("boxes.more.label") })}
              busy={working === "more"}
              disabled={working !== null}
              secondary
              onFiles={(files) => void addPhotos("more", files.slice(0, MORE_MAX - extra.length))}
            >
              {working === "more" ? w("form.photoUploading") : w("form.photoAdd")}
            </FileButton>
          )}
        </section>
      )}

      <section aria-labelledby="videos" className="flex flex-col gap-3">
        <h3 id="videos" className={questionClass}>
          {w("form.videoTitle")}
          <span className="ms-2 text-small font-normal text-ink-muted">{w("form.optional")}</span>
        </h3>
        <p className="text-small text-ink-muted">{w("form.videoHint")}</p>
        {videos.length > 0 && (
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {videos.map((video, index) => (
              <li key={video.id} className="flex flex-col gap-2">
                <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-control bg-bg">
                  {video.posterPath && (
                    <Image
                      src={mediaUrl(video.posterPath)}
                      alt={w("form.video", { n: formatNumber(index + 1, locale) })}
                      fill
                      sizes="(min-width: 768px) 16rem, 45vw"
                      className="object-cover"
                    />
                  )}
                  <PlayIcon className="relative size-10 rounded-full bg-ink/60 p-2 text-surface" />
                </div>
                <ReviewLine item={video} outdated={isOutdated(asked, video)} />
                <RemoveButton
                  label={w("form.videoRemove")}
                  disabled={working !== null}
                  onClick={() => void remove("video", video.id)}
                />
              </li>
            ))}
          </ul>
        )}
        {failed("video")}
        {videos.length < MEDIA_LIMITS.video && (
          <FileButton
            accept={VIDEO_TYPE}
            label={w("form.videoAdd")}
            busy={working === "video"}
            disabled={working !== null}
            secondary
            onFiles={(files) => files[0] && void addVideo(files[0])}
          >
            {working === "video" ? w("form.photoUploading") : w("form.videoAdd")}
          </FileButton>
        )}
      </section>
    </div>
  );
}

export const PROBLEMS: Record<MediaProblem, string> = {
  unsupported_photo: "unsupportedPhoto",
  photo_too_big: "photoTooBig",
  photo_unreadable: "photoUnreadable",
  unsupported_video: "unsupportedVideo",
  video_too_big: "videoTooBig",
  video_too_long: "videoTooLong",
  video_unreadable: "videoUnreadable",
};

/**
 * Spec 0040 (owner 2027-01-02, notes from Taye3): one rule only, that a photo carries no details in
 * writing. `checked`: Leal looks at each photo first.
 */
export function PhotoRules({ checked = true }: { checked?: boolean }) {
  const { w } = useTripForm();
  return (
    <section
      aria-labelledby="photo-rules"
      className="flex flex-col gap-2 rounded-card border border-ink-muted/25 bg-bg p-4 md:p-5"
    >
      <h3 id="photo-rules" className="flex items-start gap-2 text-body font-bold text-ink">
        <CrossCircleIcon className="mt-0.5 size-5 shrink-0 text-danger" />
        {w("photoRules.only")}
      </h3>
      <p className="text-small text-ink-muted">
        {w(checked ? "photoRules.checked" : "offer.photosChecked")}
      </p>
    </section>
  );
}

function ReviewLine({
  item,
  keepsOld = false,
  outdated,
}: {
  item: FormMedia;
  keepsOld?: boolean;
  /** Approved for a plan the trip no longer has. */
  outdated: boolean;
}) {
  const { w } = useTripForm();
  if (outdated) {
    return <p className="text-small font-semibold text-danger">{w("form.photoOutdated")}</p>;
  }
  if (item.review === "rejected") {
    return (
      <p className="text-small font-semibold text-danger">
        {w("form.photoRejected")}
        {item.rejectReason && <>: {w(`lists.reject.${item.rejectReason}`)}</>}
      </p>
    );
  }
  if (item.review === "approved") {
    return <p className="text-small font-semibold text-success">{w("form.photoApproved")}</p>;
  }
  return (
    <p className="text-small text-ink">
      <span className="font-semibold">{w("form.photoPending")}</span>
      {keepsOld && <span className="block text-ink-muted">{w("form.photoLive")}</span>}
    </p>
  );
}

export function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const { w } = useTripForm();
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex min-h-11 items-center self-start rounded-control px-2 text-small font-semibold text-danger hover:bg-danger/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-60"
    >
      {w("form.remove")}
    </button>
  );
}

export function FileButton({
  accept,
  label,
  multiple = false,
  busy,
  disabled,
  secondary,
  onFiles,
  children,
}: {
  accept: string;
  /** Says which box, for people who hear the page. */
  label: string;
  multiple?: boolean;
  busy: boolean;
  disabled: boolean;
  secondary: boolean;
  onFiles: (files: File[]) => void;
  children: ReactNode;
}) {
  const id = useId();
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    // The same file can be picked again after a refusal.
    event.target.value = "";
    if (files.length > 0) onFiles(files);
  };
  const look = secondary
    ? "border border-primary bg-surface text-primary hover:bg-primary hover:text-surface"
    : "bg-primary text-surface hover:bg-primary/90";
  return (
    <div className="relative self-start">
      <input
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-label={label}
        onChange={pick}
        className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-flex min-h-11 items-center gap-2 rounded-control px-5 text-body font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary ${look} ${disabled && !busy ? "opacity-60" : ""}`}
      >
        <UploadIcon className="size-5" />
        {children}
      </span>
    </div>
  );
}
