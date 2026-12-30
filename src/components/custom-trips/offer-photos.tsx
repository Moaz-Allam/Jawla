"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { useTripForm } from "@/components/trip-form/context";
import {
  FileButton,
  PhotoRules,
  PROBLEMS,
  RemoveButton,
} from "@/components/trip-form/photos-chapter";
import { ArrowDownIcon, ArrowUpIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { platform } from "@/config/platform";
import { useRouter } from "@/i18n/navigation";
import {
  addOfferPhoto,
  moveOfferPhoto,
  prepareOfferPhoto,
  removeOfferPhoto,
} from "@/lib/custom-trips/offer-actions";
import type { OfferPhoto } from "@/lib/custom-trips/queries";
import { PHOTO_PICK_TYPES } from "@/lib/media/browser";
import { sendPhoto } from "@/lib/media/send";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

const LIMITS = platform.customTrips.offerPhotos;

/** An offer's photos (spec 0033 AC-10): 3 to 8, landscape, shown at once; the first is on the card. */
export function OfferPhotos({
  requestId,
  photos,
  sent,
  onBusy,
  save,
}: {
  requestId: string;
  photos: OfferPhoto[];
  sent: boolean;
  /** An upload is running, so the page must stay open. */
  onBusy: (busy: boolean) => void;
  /** Saves the answers, which also starts an offer that has none yet: its folder holds the photos. */
  save: () => Promise<boolean>;
}) {
  const { w, locale } = useTripForm();
  const tMedia = useTranslations("admin.trips.media");
  const message = useActionError();
  const router = useRouter();
  const [working, setWorking] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const number = (value: number) => formatNumber(value, locale);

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
    setFailure(text);
    router.refresh();
  }

  const add = (files: File[]) =>
    run("add", async () => {
      if (!(await save())) return message("upload_failed");
      for (const file of files) {
        const result = await sendPhoto(
          {
            prepare: (_kind, _type, byteSize) => prepareOfferPhoto({ requestId, byteSize }),
            add: ({ path, width, height }) => addOfferPhoto({ requestId, path, width, height }),
            refuse: ({ width, height }) =>
              width <= height
                ? "photo_not_landscape"
                : width < LIMITS.minWidth
                  ? "photo_too_small"
                  : null,
          },
          file,
        );
        if (result.ok) continue;
        const text =
          "problem" in result
            ? tMedia(PROBLEMS[result.problem], { name: file.name })
            : message(result.code);
        return files.length > 1 && !text.startsWith(file.name) ? `${file.name}: ${text}` : text;
      }
      return null;
    });
  const change = (id: string, work: () => Promise<{ ok: true } | { ok: false; code: string }>) =>
    run(id, async () => {
      const result = await work();
      return result.ok ? null : message(result.code);
    });

  const iconButton =
    "inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-bg hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";
  return (
    <div className="flex flex-col gap-6">
      <PhotoRules checked={false} />
      <section className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6">
        <p className="text-body font-semibold text-ink" role="status">
          {w("offer.photosCount", {
            count: photos.length,
            n: number(photos.length),
            min: number(LIMITS.min),
            max: number(LIMITS.max),
          })}
        </p>
        {sent && <p className="text-small text-ink-muted">{w("offer.photoLive")}</p>}
        {photos.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2">
            {photos.map((photo, index) => {
              const n = number(index + 1);
              return (
                <li key={photo.id} className="flex flex-col gap-1">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-control bg-bg">
                    <Image
                      src={mediaUrl(photo.path)}
                      alt={w("offer.photoName", { n })}
                      fill
                      sizes="(min-width: 640px) 20rem, 90vw"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-small font-semibold text-ink">
                      {w(index === 0 ? "offer.photoFirst" : "offer.photoName", { n })}
                    </p>
                    <div className="flex items-center">
                      <button
                        type="button"
                        disabled={index === 0 || working !== null}
                        aria-label={w("offer.photoEarlier", { n })}
                        onClick={() =>
                          void change(photo.id, () =>
                            moveOfferPhoto({ requestId, photoId: photo.id, direction: "up" }),
                          )
                        }
                        className={iconButton}
                      >
                        <ArrowUpIcon />
                      </button>
                      <button
                        type="button"
                        disabled={index === photos.length - 1 || working !== null}
                        aria-label={w("offer.photoLater", { n })}
                        onClick={() =>
                          void change(photo.id, () =>
                            moveOfferPhoto({ requestId, photoId: photo.id, direction: "down" }),
                          )
                        }
                        className={iconButton}
                      >
                        <ArrowDownIcon />
                      </button>
                      <RemoveButton
                        label={w("offer.photoRemove", { n })}
                        disabled={working !== null}
                        onClick={() =>
                          void change(photo.id, () =>
                            removeOfferPhoto({ requestId, photoId: photo.id }),
                          )
                        }
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {failure && <Notice tone="error">{failure}</Notice>}
        {photos.length < LIMITS.max && (
          <FileButton
            accept={PHOTO_PICK_TYPES.join(",")}
            label={w("offer.photosAdd")}
            multiple
            busy={working === "add"}
            disabled={working !== null}
            secondary={photos.length >= LIMITS.min}
            onFiles={(files) => void add(files.slice(0, LIMITS.max - photos.length))}
          >
            {working === "add" ? w("form.photoUploading") : w("offer.photosAdd")}
          </FileButton>
        )}
      </section>
    </div>
  );
}
