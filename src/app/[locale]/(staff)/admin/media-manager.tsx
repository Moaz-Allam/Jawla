"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ArrowDownIcon, ArrowUpIcon, PlayIcon, UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/actions/result";
import {
  addAgencyMedia,
  deleteAgencyMedia,
  moveAgencyMedia,
  prepareAgencyMediaUpload,
  updateAgencyMediaCaption,
} from "@/lib/agencies/actions";
import { AGENCY_MEDIA_LIMITS } from "@/lib/agencies/schemas";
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
import { discardUploads } from "@/lib/media/actions";
import type { MediaOwner, MediaRow, PreparedUpload } from "@/lib/media/types";
import { putUpload } from "@/lib/media/upload";
import {
  addTripMedia,
  deleteTripMedia,
  moveTripMedia,
  prepareMediaUpload,
  updateMediaCaption,
} from "@/lib/trips/media-actions";
import { mediaUrl } from "@/lib/trips/media-url";
import { CAPTION_MAX, MEDIA_LIMITS, type MediaKind } from "@/lib/trips/schemas";
import { useActionError } from "./use-action-error";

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

type Registered = {
  kind: MediaKind;
  path: string;
  posterPath?: string | null;
  width: number;
  height: number;
};

/** The server actions for one owner's media, with the owner's id bound in. */
type MediaActions = {
  limits: { photo: number; video: number };
  prepare: (
    kind: MediaKind,
    contentType: string,
    byteSize: number,
    posterBytes?: number,
  ) => Promise<ActionResult<PreparedUpload>>;
  add: (media: Registered) => Promise<ActionResult<{ id: string }>>;
  caption: (mediaId: string, caption: string) => Promise<ActionResult>;
  move: (mediaId: string, direction: "up" | "down") => Promise<ActionResult<{ order: string[] }>>;
  remove: (mediaId: string) => Promise<ActionResult>;
};

function actionsFor(owner: MediaOwner): MediaActions {
  if (owner.kind === "trip") {
    return {
      limits: MEDIA_LIMITS,
      prepare: (kind, contentType, byteSize, posterBytes) =>
        prepareMediaUpload({
          target: "trip",
          id: owner.id,
          kind,
          contentType,
          byteSize,
          posterBytes,
        }),
      add: (media) => addTripMedia({ tripId: owner.id, ...media }),
      caption: (mediaId, caption) => updateMediaCaption({ mediaId, caption }),
      move: (mediaId, direction) => moveTripMedia({ mediaId, direction }),
      remove: (mediaId) => deleteTripMedia({ mediaId }),
    };
  }
  return {
    limits: AGENCY_MEDIA_LIMITS,
    prepare: (kind, contentType, byteSize, posterBytes) =>
      prepareAgencyMediaUpload({ agencyId: owner.id, kind, contentType, byteSize, posterBytes }),
    add: (media) => addAgencyMedia({ agencyId: owner.id, ...media }),
    caption: (mediaId, caption) => updateAgencyMediaCaption({ mediaId, caption }),
    move: (mediaId, direction) => moveAgencyMedia({ mediaId, direction }),
    remove: (mediaId) => deleteAgencyMedia({ mediaId }),
  };
}

/** Hands back uploads the browser could not finish; the server removes only unused files. */
async function discard(paths: string[]) {
  await discardUploads({ paths }).catch(() => undefined);
}

// Spec 0003 AC-5 (trips) and spec 0006 AC-8 (agencies): add photos (shrunk to 2400px JPEG in the
// browser) and videos (MP4 with a poster), caption, reorder, delete. A trip's first photo is its
// cover. Limits and file checks are enforced again by the server action, the signed upload (spec
// 0027: straight to Cloudflare R2), and the database.
export function MediaManager({
  owner,
  title,
  media,
  coverId,
}: {
  owner: MediaOwner;
  /** The trip's title or the agency's name, for thumbnail alt text. */
  title: string;
  media: MediaRow[];
  coverId: string | null;
}) {
  const t = useTranslations("admin.trips.media");
  // The heading, intro, and empty text say whose media this is; everything else is shared.
  const tOwner = useTranslations(
    owner.kind === "trip" ? "admin.trips.media" : "admin.agency.media",
  );
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const photoInput = useId();
  const videoInput = useId();
  const headingId = `${owner.kind}-media`;
  const actions = actionsFor(owner);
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
    const prepared = await actions.prepare("photo", "image/jpeg", shrunk.blob.size);
    if (!prepared.ok) return { tone: "error", text: `${file.name}: ${message(prepared.code)}` };
    const upload = prepared.data.file;
    if (!(await putUpload(upload, shrunk.blob))) {
      await discard([upload.path]);
      return { tone: "error", text: `${file.name}: ${message("upload_failed")}` };
    }
    const added = await actions.add({
      kind: "photo",
      path: upload.path,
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
    const prepared = await actions.prepare("video", VIDEO_TYPE, file.size, read.poster.size);
    if (!prepared.ok) return { tone: "error", text: `${file.name}: ${message(prepared.code)}` };
    const { file: video, poster } = prepared.data;
    if (!poster) {
      await discard([video.path]);
      return { tone: "error", text: message("unexpected") };
    }
    // The small poster first, so both uploads start well within the 5 minutes their URLs live.
    if (!(await putUpload(poster, read.poster)) || !(await putUpload(video, file))) {
      await discard([video.path, poster.path]);
      return { tone: "error", text: `${file.name}: ${message("upload_failed")}` };
    }
    const added = await actions.add({
      kind: "video",
      path: video.path,
      posterPath: poster.path,
      width: read.width,
      height: read.height,
    });
    if (!added.ok) return { tone: "error", text: `${file.name}: ${message(added.code)}` };
    return { tone: "success", text: `${file.name}: ${t("uploaded")}` };
  }

  async function onPick(event: ChangeEvent<HTMLInputElement>, kind: MediaKind) {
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
  const photosFull = photos >= actions.limits.photo;
  const videosFull = videos >= actions.limits.video;

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      className="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id={headingId} className="text-h2 font-bold text-ink md:text-h2-lg">
            {tOwner("title")}
          </h2>
          <p className="mt-1 max-w-2xl text-small text-ink-muted">{tOwner("intro")}</p>
          <p className="mt-2 text-small font-semibold text-ink">
            {t("counts", {
              photos,
              videos,
              maxPhotos: actions.limits.photo,
              maxVideos: actions.limits.video,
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
          {tOwner("empty")}
        </p>
      ) : (
        <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {media.map((item, index) => (
            <MediaCard
              key={item.id}
              item={item}
              title={title}
              actions={actions}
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
  actions,
  isCover,
  first,
  last,
  photoNumber,
}: {
  item: MediaRow;
  title: string;
  actions: MediaActions;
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
              run(() => actions.caption(item.id, caption), t("captionSaved"));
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
            onClick={() => run(() => actions.move(item.id, "up"), null)}
            className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
          >
            <ArrowUpIcon />
          </button>
          <button
            type="button"
            disabled={!ready || pending || last}
            aria-label={`${t("moveDown")}: ${label}`}
            onClick={() => run(() => actions.move(item.id, "down"), null)}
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
                  onClick={() => run(() => actions.remove(item.id), null)}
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
