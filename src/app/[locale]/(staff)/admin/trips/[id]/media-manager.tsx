"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ArrowDownIcon, ArrowUpIcon, PlayIcon, UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import {
  checkPhoto,
  checkVideo,
  MediaError,
  type MediaProblem,
  PHOTO_PICK_TYPES,
  readVideo,
  shrinkPhoto,
  VIDEO_TYPE,
} from "@/lib/media/browser";
import { createClient } from "@/lib/supabase/client";
import {
  addTripMedia,
  deleteTripMedia,
  moveTripMedia,
  prepareMediaUpload,
  updateMediaCaption,
} from "@/lib/trips/media-actions";
import { mediaUrl } from "@/lib/trips/media-url";
import type { TripMedia } from "@/lib/trips/queries";
import { CAPTION_MAX, MEDIA_LIMITS } from "@/lib/trips/schemas";
import { useActionError } from "../../use-action-error";

const ONE_YEAR_SECONDS = String(365 * 24 * 60 * 60);

type Feedback = { tone: "error" | "success" | "info"; text: string };

const PROBLEM_KEYS: Record<MediaProblem, string> = {
  unsupported_photo: "unsupportedPhoto",
  photo_too_big: "photoTooBig",
  photo_unreadable: "photoUnreadable",
  unsupported_video: "unsupportedVideo",
  video_too_big: "videoTooBig",
  video_too_long: "videoTooLong",
  video_unreadable: "videoUnreadable",
};

/** Uploads straight from the browser to the `media` bucket with the admin's own session. */
async function uploadFile(path: string, body: Blob, contentType: string): Promise<boolean> {
  const { error } = await createClient()
    .storage.from("media")
    .upload(path, body, { contentType, cacheControl: ONE_YEAR_SECONDS, upsert: false });
  return !error;
}

async function removeUploaded(paths: string[]) {
  await createClient().storage.from("media").remove(paths);
}

// AC-5: add photos (shrunk to 2400px JPEG in the browser) and videos (MP4 with a poster), caption,
// reorder, delete. The first photo is the cover. Limits and file checks are enforced again by the
// server action, the bucket, and the database.
export function MediaManager({
  tripId,
  title,
  media,
  coverId,
}: {
  tripId: string;
  title: string;
  media: TripMedia[];
  coverId: string | null;
}) {
  const t = useTranslations("admin.trips.media");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const photoInput = useId();
  const videoInput = useId();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const photos = media.filter((item) => item.kind === "photo").length;
  const videos = media.length - photos;

  const problem = (name: string, error: unknown) =>
    error instanceof MediaError
      ? t(PROBLEM_KEYS[error.problem], { name })
      : message("upload_failed");

  async function uploadPhoto(file: File): Promise<Feedback> {
    const refused = checkPhoto(file);
    if (refused) return { tone: "error", text: t(PROBLEM_KEYS[refused], { name: file.name }) };
    let shrunk;
    try {
      shrunk = await shrinkPhoto(file);
    } catch (error) {
      return { tone: "error", text: problem(file.name, error) };
    }
    const prepared = await prepareMediaUpload({
      target: "trip",
      id: tripId,
      kind: "photo",
      contentType: "image/jpeg",
      byteSize: shrunk.blob.size,
    });
    if (!prepared.ok) return { tone: "error", text: `${file.name}: ${message(prepared.code)}` };
    if (!(await uploadFile(prepared.data.path, shrunk.blob, "image/jpeg"))) {
      return { tone: "error", text: `${file.name}: ${message("upload_failed")}` };
    }
    const added = await addTripMedia({
      tripId,
      kind: "photo",
      path: prepared.data.path,
      width: shrunk.width,
      height: shrunk.height,
    });
    if (!added.ok) return { tone: "error", text: `${file.name}: ${message(added.code)}` };
    return { tone: "success", text: `${file.name}: ${t("uploaded")}` };
  }

  async function uploadVideo(file: File): Promise<Feedback> {
    const refused = checkVideo(file);
    if (refused) return { tone: "error", text: t(PROBLEM_KEYS[refused], { name: file.name }) };
    let read;
    try {
      read = await readVideo(file);
    } catch (error) {
      return { tone: "error", text: problem(file.name, error) };
    }
    const prepared = await prepareMediaUpload({
      target: "trip",
      id: tripId,
      kind: "video",
      contentType: VIDEO_TYPE,
      byteSize: file.size,
    });
    if (!prepared.ok) return { tone: "error", text: `${file.name}: ${message(prepared.code)}` };
    const { path, posterPath } = prepared.data;
    if (!posterPath) return { tone: "error", text: message("unexpected") };
    if (!(await uploadFile(path, file, VIDEO_TYPE))) {
      return { tone: "error", text: `${file.name}: ${message("upload_failed")}` };
    }
    if (!(await uploadFile(posterPath, read.poster, "image/jpeg"))) {
      await removeUploaded([path]);
      return { tone: "error", text: `${file.name}: ${message("upload_failed")}` };
    }
    const added = await addTripMedia({
      tripId,
      kind: "video",
      path,
      posterPath,
      width: read.width,
      height: read.height,
    });
    if (!added.ok) return { tone: "error", text: `${file.name}: ${message(added.code)}` };
    return { tone: "success", text: `${file.name}: ${t("uploaded")}` };
  }

  async function onPick(event: ChangeEvent<HTMLInputElement>, kind: "photo" | "video") {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) return;
    setBusy(true);
    const results: Feedback[] = [];
    try {
      for (const file of files) {
        setFeedback([...results, { tone: "info", text: t("uploading", { name: file.name }) }]);
        try {
          results.push(kind === "photo" ? await uploadPhoto(file) : await uploadVideo(file));
        } catch {
          // An unexpected server error: report it for this file and carry on with the next one.
          results.push({ tone: "error", text: `${file.name}: ${message("upload_failed")}` });
        }
      }
    } finally {
      setFeedback(results);
      setBusy(false);
      router.refresh();
    }
  }

  const pickerClass =
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control px-5 text-body font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary";
  const photosFull = photos >= MEDIA_LIMITS.photo;
  const videosFull = videos >= MEDIA_LIMITS.video;

  return (
    <section
      aria-labelledby="media"
      aria-busy={busy || undefined}
      className="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="media" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("title")}
          </h2>
          <p className="mt-1 max-w-2xl text-small text-ink-muted">{t("intro")}</p>
          <p className="mt-2 text-small font-semibold text-ink">
            {t("counts", {
              photos,
              videos,
              maxPhotos: MEDIA_LIMITS.photo,
              maxVideos: MEDIA_LIMITS.video,
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <label
            htmlFor={photoInput}
            aria-disabled={!ready || busy || photosFull || undefined}
            className={`${pickerClass} bg-primary text-surface hover:bg-primary/90 aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
          >
            <UploadIcon />
            {t("addPhotos")}
            <input
              id={photoInput}
              type="file"
              accept={PHOTO_PICK_TYPES.join(",")}
              multiple
              disabled={!ready || busy || photosFull}
              onChange={(event) => onPick(event, "photo")}
              className="sr-only"
            />
          </label>
          <label
            htmlFor={videoInput}
            aria-disabled={!ready || busy || videosFull || undefined}
            className={`${pickerClass} border border-primary bg-surface text-primary hover:bg-primary hover:text-surface aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
          >
            <UploadIcon />
            {t("addVideo")}
            <input
              id={videoInput}
              type="file"
              accept={VIDEO_TYPE}
              disabled={!ready || busy || videosFull}
              onChange={(event) => onPick(event, "video")}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {feedback.length > 0 && (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {feedback.map((item, index) => (
            <li key={index}>
              <Notice tone={item.tone}>{item.text}</Notice>
            </li>
          ))}
        </ul>
      )}

      {media.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-bg p-6 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {media.map((item, index) => (
            <MediaCard
              key={item.id}
              item={item}
              title={title}
              isCover={item.id === coverId}
              first={index === 0}
              last={index === media.length - 1}
              photoNumber={
                media.slice(0, index + 1).filter((other) => other.kind === "photo").length
              }
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function MediaCard({
  item,
  title,
  isCover,
  first,
  last,
  photoNumber,
}: {
  item: TripMedia;
  title: string;
  isCover: boolean;
  first: boolean;
  last: boolean;
  photoNumber: number;
}) {
  const t = useTranslations("admin.trips.media");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const captionId = useId();
  const [caption, setCaption] = useState(item.caption ?? "");
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, startTransition] = useTransition();
  const label = item.kind === "photo" ? t("photo", { number: photoNumber }) : t("video");
  const thumbnail = item.kind === "photo" ? item.storage_path : item.poster_path;

  function run(action: () => Promise<{ ok: boolean; code?: string }>, success: string | null) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setFeedback(success ? { tone: "success", text: success } : null);
        router.refresh();
      } else {
        setFeedback({ tone: "error", text: message(result.code ?? "unexpected") });
      }
    });
  }

  return (
    <li className="flex flex-col overflow-hidden rounded-card border border-ink-muted/20 bg-surface">
      <div className="relative aspect-[4/3] bg-bg">
        {thumbnail && (
          <Image
            src={mediaUrl(thumbnail)}
            alt={item.caption ?? (item.kind === "photo" ? `${title}, ${label}` : label)}
            fill
            sizes="(min-width: 1280px) 20rem, (min-width: 640px) 45vw, 100vw"
            className="object-cover"
          />
        )}
        <div className="absolute start-2 top-2 flex gap-2">
          {isCover && (
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-small font-semibold text-surface">
              {t("cover")}
            </span>
          )}
          {item.kind === "video" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink/80 px-2.5 py-0.5 text-small font-semibold text-surface">
              <PlayIcon className="size-4" />
              {t("video")}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-3">
        <p className="text-small font-semibold text-ink">{label}</p>
        {item.kind === "photo" && (
          <form
            method="post"
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              run(() => updateMediaCaption({ mediaId: item.id, caption }), t("captionSaved"));
            }}
          >
            <label htmlFor={captionId} className="text-small font-semibold text-ink">
              {t("caption")}
            </label>
            <input
              id={captionId}
              value={caption}
              maxLength={CAPTION_MAX}
              lang="en"
              onChange={(event) => setCaption(event.target.value)}
              aria-describedby={`${captionId}-hint`}
              className="min-h-11 w-full rounded-control border border-ink-muted bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            />
            <p id={`${captionId}-hint`} className="text-small text-ink-muted">
              {t("captionHint")}
            </p>
            <div>
              <Button
                type="submit"
                variant="secondary"
                disabled={!ready || pending || caption === (item.caption ?? "")}
              >
                {t("saveCaption")}
              </Button>
            </div>
          </form>
        )}
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-ink-muted/10 pt-3">
          <button
            type="button"
            disabled={!ready || pending || first}
            aria-label={`${t("moveUp")}: ${label}`}
            onClick={() => run(() => moveTripMedia({ mediaId: item.id, direction: "up" }), null)}
            className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            disabled={!ready || pending || last}
            aria-label={`${t("moveDown")}: ${label}`}
            onClick={() => run(() => moveTripMedia({ mediaId: item.id, direction: "down" }), null)}
            className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
          >
            <ArrowDownIcon />
          </button>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {confirming ? (
              <>
                <span className="text-small text-ink">{t("deleteConfirm")}</span>
                <Button
                  variant="destructive"
                  pending={pending}
                  disabled={!ready}
                  onClick={() => run(() => deleteTripMedia({ mediaId: item.id }), null)}
                >
                  {t("delete")}
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  {t("cancel")}
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                disabled={!ready || pending}
                aria-label={`${t("delete")}: ${label}`}
                onClick={() => setConfirming(true)}
              >
                {t("delete")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
