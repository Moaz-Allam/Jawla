"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { addBookingNote, type OpsResult } from "@/lib/admin/operations-actions";
import { NOTE_MAX } from "@/lib/admin/operations-schemas";
import { useActionError } from "../../use-action-error";

/** Spec 0009 AC-10: an internal note; never edited or deleted, never shown outside admin. */
export function NoteForm({ bookingId }: { bookingId: string }) {
  const t = useTranslations("admin.ops.notes");
  const tStaff = useTranslations("staff");
  const message = useActionError();
  const { state, pending, onSubmit, ready } = useFormAction<OpsResult | null>(addBookingNote, null);
  const error = state && !state.ok ? state.code : null;

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="bookingId" value={bookingId} />
      {state?.ok && <Notice tone="success">{t("added")}</Notice>}
      <TextAreaField
        label={t("label")}
        hint={t("hint")}
        name="body"
        id={`note-${bookingId}`}
        rows={3}
        maxLength={NOTE_MAX}
        error={error ? message(error) : undefined}
      />
      <div>
        <Button type="submit" disabled={!ready} pending={pending} pendingLabel={tStaff("saving")}>
          {t("add")}
        </Button>
      </div>
    </form>
  );
}
