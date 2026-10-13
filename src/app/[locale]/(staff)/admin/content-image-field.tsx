"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useId, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import { useActionError } from "./use-action-error";
import type { ActionResult } from "@/lib/actions/result";
import {
  prepareContentImageUpload,
  setDestinationImage,
  setHeroImage,
} from "@/lib/content/actions";
import {
  checkPhoto,
  MediaError,
  type MediaProblem,
  PHOTO_PICK_TYPES,
  shrinkPhoto,
} from "@/lib/media/browser";
import { createClient } from "@/lib/supabase/client";
import { mediaUrl } from "@/lib/trips/media-url";

// Spec 0005 AC-13: upload, replace, or remove the home hero image or a destination image. The
// browser shrinks the picture to JPEG, the server hands out a fresh path, the browser uploads with
// the admin's own session, and the save action lets the database guard check the file. A refused
// save removes the new upload; a replaced image's old file is removed after the save.

const ONE_YEAR_SECONDS = String(365 * 24 * 60 * 60);

const PROBLEM_KEYS: Partial<Record<MediaProblem, string>> = {
  unsupported_photo: "unsupportedPhoto",
  photo_too_big: "photoTooBig",
  photo_unreadable: "photoUnreadable",
};

type Feedback = { tone: "error" | "success" | "info"; text: string };

export type ContentImageFieldProps =
  | { target: "hero"; imagePath: string | null; maxEdge: number }
  | { target: "destination"; destinationId: string; imagePath: string | null; maxEdge: number };

export function ContentImageField(props: ContentImageFieldProps) {
  const { target, imagePath, maxEdge } = props;
  const t = useTranslations("admin.contentImage");
  const message = useActionError();
  const router = useRouter();
  const hydrated = useHydrated();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const destinationId = props.target === "destination" ? props.destinationId : undefined;

  function save(path: string | null): Promise<ActionResult> {
    return props.target === "hero"
      ? setHeroImage({ path })
      : setDestinationImage({ id: props.destinationId, path });
  }

  function problemText(problem: MediaProblem): string {
    return t(PROBLEM_KEYS[problem] ?? "photoUnreadable");
  }

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = checkPhoto(file);
    if (problem) {
      setFeedback({ tone: "error", text: problemText(problem) });
      return;
    }

    setBusy(true);
    setFeedback({ tone: "info", text: t("uploading") });
    try {
      const shrunk = await shrinkPhoto(file, maxEdge);
      const prepared = await prepareContentImageUpload({
        target,
        id: destinationId,
        contentType: "image/jpeg",
        byteSize: shrunk.blob.size,
      });
      if (!prepared.ok) {
        setFeedback({ tone: "error", text: message(prepared.code) });
        return;
      }
      const { error } = await createClient()
        .storage.from("media")
        .upload(prepared.data.path, shrunk.blob, {
          contentType: "image/jpeg",
          cacheControl: ONE_YEAR_SECONDS,
          upsert: false,
        });
      if (error) {
        setFeedback({ tone: "error", text: t("uploadFailed") });
        return;
      }
      const result = await save(prepared.data.path);
      if (!result.ok) {
        setFeedback({ tone: "error", text: message(result.code) });
        return;
      }
      setFeedback({ tone: "success", text: t("saved") });
      router.refresh();
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof MediaError ? problemText(error.problem) : t("uploadFailed"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    setBusy(true);
    try {
      const result = await save(null);
      setFeedback(
        result.ok
          ? { tone: "success", text: t("removed") }
          : { tone: "error", text: message(result.code) },
      );
      if (result.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-card bg-bg">
        {imagePath ? (
          <Image
            src={mediaUrl(imagePath)}
            alt={t("currentAlt")}
            fill
            sizes="448px"
            className="object-cover"
          />
        ) : (
          <p className="flex h-full items-center justify-center text-small text-ink-muted">
            {t("none")}
          </p>
        )}
      </div>
      {feedback && (
        <Notice tone={feedback.tone} className="max-w-md">
          {feedback.text}
        </Notice>
      )}
      <div className="flex flex-wrap gap-3">
        <label
          htmlFor={inputId}
          aria-disabled={!hydrated || busy}
          className={buttonClasses(
            "secondary",
            "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
          )}
        >
          <UploadIcon className="size-5" />
          {imagePath ? t("replace") : t("upload")}
          <input
            id={inputId}
            type="file"
            accept={PHOTO_PICK_TYPES.join(",")}
            className="sr-only"
            disabled={!hydrated || busy}
            onChange={onPick}
          />
        </label>
        {imagePath && (
          <Button variant="secondary" disabled={!hydrated || busy} onClick={onRemove}>
            {t("remove")}
          </Button>
        )}
      </div>
      <p className="text-small text-ink-muted">{t("hint", { edge: maxEdge })}</p>
    </div>
  );
}
