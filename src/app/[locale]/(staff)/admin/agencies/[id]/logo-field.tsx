"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useId, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import { prepareAgencyLogoUpload, setAgencyLogo } from "@/lib/agencies/actions";
import {
  checkLogo,
  LOGO_MAX_EDGE,
  LogoError,
  type LogoProblem,
  PHOTO_PICK_TYPES,
  shrinkLogo,
} from "@/lib/media/browser";
import { createClient } from "@/lib/supabase/client";
import { mediaUrl } from "@/lib/trips/media-url";
import { useActionError } from "../../use-action-error";

// Spec 0006 AC-7: upload, replace, or remove the agency's logo. The browser shrinks it to 512
// pixels (transparent logos stay PNG or WebP, opaque ones become JPEG), the server hands out a fresh
// path, the browser uploads with the admin's own session, and the save lets the database guard check
// the file. A refused save removes the new upload; a replaced logo's old file is removed after it.

const ONE_YEAR_SECONDS = String(365 * 24 * 60 * 60);

const PROBLEM_KEYS: Record<LogoProblem, string> = {
  unsupported_logo: "agency.logoUnsupported",
  logo_too_big: "agency.logoTooBig",
  logo_unreadable: "agency.logoUnreadable",
  logo_too_large: "agency.logoTooLarge",
};

type Feedback = { tone: "error" | "success" | "info"; text: string };

export function AgencyLogoField({
  agencyId,
  logoPath,
}: {
  agencyId: string;
  logoPath: string | null;
}) {
  const t = useTranslations("admin");
  const message = useActionError();
  const router = useRouter();
  const hydrated = useHydrated();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = checkLogo(file);
    if (problem) {
      setFeedback({ tone: "error", text: t(PROBLEM_KEYS[problem]) });
      return;
    }

    setBusy(true);
    setFeedback({ tone: "info", text: t("agency.logoUploading") });
    try {
      const shrunk = await shrinkLogo(file);
      const prepared = await prepareAgencyLogoUpload({
        agencyId,
        contentType: shrunk.contentType,
        byteSize: shrunk.blob.size,
      });
      if (!prepared.ok) {
        setFeedback({ tone: "error", text: message(prepared.code) });
        return;
      }
      const { error } = await createClient()
        .storage.from("media")
        .upload(prepared.data.path, shrunk.blob, {
          contentType: shrunk.contentType,
          cacheControl: ONE_YEAR_SECONDS,
          upsert: false,
        });
      if (error) {
        setFeedback({ tone: "error", text: t("agency.logoUploadFailed") });
        return;
      }
      const saved = await setAgencyLogo({ agencyId, path: prepared.data.path });
      if (!saved.ok) {
        setFeedback({ tone: "error", text: message(saved.code) });
        return;
      }
      setFeedback({ tone: "success", text: t("agency.logoSaved") });
      router.refresh();
    } catch (error) {
      setFeedback({
        tone: "error",
        text:
          error instanceof LogoError
            ? t(PROBLEM_KEYS[error.problem])
            : t("agency.logoUploadFailed"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    setBusy(true);
    try {
      const removed = await setAgencyLogo({ agencyId, path: null });
      setFeedback(
        removed.ok
          ? { tone: "success", text: t("agency.logoRemoved") }
          : { tone: "error", text: message(removed.code) },
      );
      if (removed.ok) router.refresh();
    } catch {
      // An unexpected server error: say so instead of failing silently.
      setFeedback({ tone: "error", text: message("unexpected") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-2xl text-small text-ink-muted">
        {t("agency.logoIntro", { edge: LOGO_MAX_EDGE })}
      </p>
      <div className="relative flex size-32 items-center justify-center overflow-hidden rounded-card bg-bg ring-1 ring-ink-muted/20">
        {logoPath ? (
          <Image
            src={mediaUrl(logoPath)}
            alt={t("agency.logoAlt")}
            fill
            sizes="128px"
            className="object-contain p-2"
          />
        ) : (
          <p className="px-3 text-center text-small text-ink-muted">{t("agency.logoNone")}</p>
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
          {logoPath ? t("agency.logoReplace") : t("agency.logoUpload")}
          <input
            id={inputId}
            type="file"
            accept={PHOTO_PICK_TYPES.join(",")}
            className="sr-only"
            disabled={!hydrated || busy}
            onChange={onPick}
          />
        </label>
        {logoPath && (
          <Button variant="secondary" disabled={!hydrated || busy} onClick={onRemove}>
            {t("agency.logoRemove")}
          </Button>
        )}
      </div>
    </div>
  );
}
