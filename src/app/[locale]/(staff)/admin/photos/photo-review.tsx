"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import { mediaUrl } from "@/lib/trips/media-url";
import { reviewTripMedia } from "@/lib/trips/standard/actions";
import { REJECT_REASONS, type RejectReason } from "@/lib/trips/standard/lists";
import type { WaitingPhoto } from "@/lib/trips/standard/review-queries";
import { useActionError, useRefusalText } from "../use-action-error";

/** One waiting photo or video: what it should show, the picture, and the two answers. */
export function PhotoReview({
  photo,
  box,
  reasons,
}: {
  photo: WaitingPhoto;
  /** The box's name and what belongs in it. */
  box: { label: string; hint: string };
  reasons: Record<RejectReason, string>;
}) {
  const t = useTranslations("admin.photos");
  const message = useActionError();
  const refusalText = useRefusalText();
  const router = useRouter();
  const ready = useHydrated();
  const id = useId();
  const [reason, setReason] = useState<RejectReason | "">("");
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const src = mediaUrl(photo.kind === "video" ? (photo.posterPath ?? photo.path) : photo.path);

  const answer = (input: Parameters<typeof reviewTripMedia>[0]) =>
    startTransition(async () => {
      setFailure(null);
      const result = await reviewTripMedia(input);
      if (!result.ok) setFailure(message(result.code));
      else if (result.data.refused) {
        setFailure(t("notPublished", { reason: refusalText(result.data.refused) }));
      }
      router.refresh();
    });

  return (
    <li className="flex flex-col gap-3 rounded-card border border-ink-muted/20 bg-surface p-4">
      <a
        href={mediaUrl(photo.path)}
        target="_blank"
        rel="noopener noreferrer"
        className="overflow-hidden rounded-control bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Image
          src={src}
          alt={t("photoAlt", { box: box.label })}
          width={photo.width}
          height={photo.height}
          sizes="(min-width: 1280px) 30vw, (min-width: 768px) 45vw, 100vw"
          className="aspect-[3/2] w-full object-contain"
        />
      </a>
      <div>
        <h3 className="text-body font-semibold text-ink">{box.label}</h3>
        <p className="text-small text-ink-muted">{box.hint}</p>
      </div>
      {failure && <Notice tone="error">{failure}</Notice>}
      <Button
        disabled={!ready || pending}
        onClick={() => answer({ mediaId: photo.id, decision: "approved" })}
      >
        {t("approve")}
      </Button>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <SelectField
            id={`${id}-reason`}
            name="reason"
            label={t("reason")}
            value={reason}
            onChange={(event) => setReason(event.target.value as RejectReason | "")}
          >
            <option value="">{t("chooseReason")}</option>
            {REJECT_REASONS.map((item) => (
              <option key={item} value={item}>
                {reasons[item]}
              </option>
            ))}
          </SelectField>
        </div>
        <Button
          variant="secondary"
          disabled={!ready || pending || reason === ""}
          onClick={() => answer({ mediaId: photo.id, decision: "rejected", reason })}
        >
          {t("sendBack")}
        </Button>
      </div>
    </li>
  );
}
