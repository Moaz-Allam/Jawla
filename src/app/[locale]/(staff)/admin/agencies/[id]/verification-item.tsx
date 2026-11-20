"use client";

import { useTranslations } from "next-intl";
import { type ChangeEvent, useId, useState } from "react";
import { platform } from "@/config/platform";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { UploadIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { useFormAction } from "@/components/ui/use-form-action";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import type { FormState } from "@/lib/actions/result";
import { createClient } from "@/lib/supabase/client";
import {
  openVerificationDocument,
  prepareVerificationDocument,
  removeVerificationDocument,
  saveVerificationItem,
  setVerificationDocument,
} from "@/lib/verification/actions";
import {
  DOCUMENT_CONTENT_TYPES,
  type DocumentContentType,
  VALUE_MAX,
} from "@/lib/verification/schemas";
import { useActionError } from "../../use-action-error";

// Spec 0006 slice 08b, AC-15, AC-17: one requirement. Its value and "checked" mark save together
// (the database clears the mark when the value changes, and says so); its document uploads straight
// from the admin's browser into the private bucket at a path the server prepared, the save lets the
// item guard check the stored file, and opening it asks for a 60 second signed link that this tab
// then navigates to. Nothing here is ever public.

const MAX_MB = platform.verificationDocumentMaxBytes / (1024 * 1024);

type Feedback = { tone: "error" | "success" | "info"; text: string };

export function VerificationItem({
  agencyId,
  requirement,
  label,
  value,
  checkedOn,
  hasDocument,
}: {
  agencyId: string;
  requirement: string;
  label: string;
  value: string | null;
  /** The mark's time, formatted on the server, or null when unchecked. */
  checkedOn: string | null;
  hasDocument: boolean;
}) {
  const t = useTranslations("admin");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const router = useRouter();
  const hydrated = useHydrated();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { state, pending, onSubmit, ready } = useFormAction<
    FormState<{ checked: boolean; cleared: boolean }>
  >(saveVerificationItem, null);
  const error = state && !state.ok ? state.code : null;
  const ref = { agencyId, requirement };
  const fieldId = `verification-${requirement}`;

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!DOCUMENT_CONTENT_TYPES.includes(file.type as DocumentContentType)) {
      setFeedback({ tone: "error", text: t("verification.documentWrongType") });
      return;
    }
    if (file.size > platform.verificationDocumentMaxBytes) {
      setFeedback({ tone: "error", text: t("verification.documentTooLarge", { max: MAX_MB }) });
      return;
    }

    setBusy(true);
    setFeedback({ tone: "info", text: t("verification.documentUploading") });
    try {
      const contentType = file.type as DocumentContentType;
      const prepared = await prepareVerificationDocument({
        ...ref,
        contentType,
        byteSize: file.size,
      });
      if (!prepared.ok) {
        setFeedback({ tone: "error", text: message(prepared.code) });
        return;
      }
      const { error: uploadError } = await createClient()
        .storage.from("verification")
        .upload(prepared.data.path, file, { contentType, upsert: false });
      if (uploadError) {
        setFeedback({ tone: "error", text: t("verification.documentUploadFailed") });
        return;
      }
      const saved = await setVerificationDocument({ ...ref, path: prepared.data.path });
      if (!saved.ok) {
        setFeedback({ tone: "error", text: message(saved.code) });
        return;
      }
      setFeedback({ tone: "success", text: t("verification.documentSaved") });
      router.refresh();
    } catch {
      setFeedback({ tone: "error", text: t("verification.documentUploadFailed") });
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    setBusy(true);
    try {
      const removed = await removeVerificationDocument(ref);
      setFeedback(
        removed.ok
          ? { tone: "success", text: t("verification.documentRemoved") }
          : { tone: "error", text: message(removed.code) },
      );
      if (removed.ok) router.refresh();
    } catch {
      setFeedback({ tone: "error", text: message("unexpected") });
    } finally {
      setBusy(false);
    }
  }

  async function onOpen() {
    setBusy(true);
    try {
      const opened = await openVerificationDocument(ref);
      if (opened.ok) {
        // AC-17: opened by navigating this tab; the link stops working after 60 seconds.
        window.location.assign(opened.data.url);
        return;
      }
      setFeedback({ tone: "error", text: message(opened.code) });
    } catch {
      setFeedback({ tone: "error", text: message("unexpected") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 border-b border-ink-muted/15 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body font-semibold text-ink">{label}</h4>
        {checkedOn ? (
          <StatusBadge tone="success">
            {t("verification.checkedOn", { date: checkedOn })}
          </StatusBadge>
        ) : (
          <StatusBadge tone="neutral">{t("verification.notChecked")}</StatusBadge>
        )}
      </div>

      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
        <input type="hidden" name="agencyId" value={agencyId} />
        <input type="hidden" name="requirement" value={requirement} />
        {state?.ok && (
          <Notice tone={state.data.cleared ? "info" : "success"}>
            {state.data.cleared ? t("verification.itemCleared") : t("verification.itemSaved")}
          </Notice>
        )}
        {error && error !== "invalid_value" && <Notice tone="error">{message(error)}</Notice>}
        <Field
          label={t("verification.value")}
          hint={t("verification.valueHint", { max: VALUE_MAX })}
          name="value"
          id={`${fieldId}-value`}
          defaultValue={value ?? ""}
          maxLength={VALUE_MAX}
          autoComplete="off"
          lang="en"
          error={error === "invalid_value" ? message(error) : undefined}
        />
        <label className="flex min-h-11 items-center gap-3 text-body text-ink">
          <input
            // Remount when the stored mark changes (a changed value clears it on the server).
            key={checkedOn ?? "unchecked"}
            type="checkbox"
            name="checked"
            value="on"
            defaultChecked={checkedOn !== null}
            className="size-5 shrink-0 accent-primary"
          />
          {t("verification.checked")}
        </label>
        <div>
          <Button
            type="submit"
            variant="secondary"
            disabled={!ready}
            pending={pending}
            pendingLabel={tStaff("saving")}
          >
            {t("verification.saveItem")}
          </Button>
        </div>
      </form>

      <div className="flex flex-col gap-2">
        <p className="text-small font-semibold text-ink">{t("verification.document")}</p>
        {!hasDocument && (
          <p className="text-small text-ink-muted">{t("verification.documentNone")}</p>
        )}
        <p className="text-small text-ink-muted">
          {t("verification.documentHint", {
            max: MAX_MB,
            seconds: platform.verificationSignedUrlSeconds,
          })}
        </p>
        {feedback && (
          <Notice tone={feedback.tone} className="max-w-md">
            {feedback.text}
          </Notice>
        )}
        <div className="flex flex-wrap gap-3">
          {hasDocument && (
            <Button variant="secondary" disabled={!hydrated || busy} onClick={onOpen}>
              {t("verification.documentOpen")}
            </Button>
          )}
          <label
            htmlFor={inputId}
            aria-disabled={!hydrated || busy}
            className={buttonClasses(
              "secondary",
              "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
            )}
          >
            <UploadIcon className="size-5" />
            {hasDocument ? t("verification.documentReplace") : t("verification.documentUpload")}
            <input
              id={inputId}
              type="file"
              accept={DOCUMENT_CONTENT_TYPES.join(",")}
              className="sr-only"
              disabled={!hydrated || busy}
              onChange={onPick}
            />
          </label>
          {hasDocument && (
            <Button variant="secondary" disabled={!hydrated || busy} onClick={onRemove}>
              {t("verification.documentRemove")}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
