"use client";

import { type ReactNode, useActionState, useId, useRef } from "react";
import { Button } from "./button";
import { Notice } from "./notice";
import { useHydrated } from "./use-hydrated";

// A button that opens a native modal `<dialog>` asking to confirm a consequential action (spec 0016
// AC-8, AC-9): Escape, Cancel, or a click on the backdrop close it; the page behind does not scroll
// (`lock-scroll`). Confirming submits `action` with `fields` as hidden inputs; an action that
// succeeds redirects, and one that fails returns `{ ok: false }`, shown as `errorText` in the dialog.

export function ConfirmDialog<State extends { ok: boolean }>({
  triggerLabel,
  triggerAriaLabel,
  title,
  confirmLabel,
  cancelLabel,
  action,
  fields,
  errorText,
  errorTexts,
  destructive = false,
  children,
}: {
  triggerLabel: string;
  /** The button's full name when several say the same thing (one Remove per card). */
  triggerAriaLabel?: string;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  action: (previous: State | null, formData: FormData) => Promise<State | null>;
  fields: Record<string, string>;
  errorText: string;
  /** Texts for the codes this action is known to return; any other code shows `errorText`. */
  errorTexts?: Record<string, string>;
  /** Red trigger and confirm buttons (deleting); otherwise an outline trigger and a blue confirm. */
  destructive?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, dispatch, pending] = useActionState<State | null, FormData>(action, null);
  const hydrated = useHydrated();
  const code = state && "code" in state ? String(state.code) : "";

  return (
    <>
      <Button
        type="button"
        variant={destructive ? "destructive" : "secondary"}
        disabled={!hydrated}
        aria-haspopup="dialog"
        aria-label={triggerAriaLabel}
        onClick={() => dialogRef.current?.showModal()}
        className="w-full px-5 sm:w-fit"
      >
        {triggerLabel}
      </Button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="lock-scroll m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-card border-0 bg-surface p-0 text-ink shadow-card backdrop:bg-ink/50"
        onClick={(event) => {
          if (event.target === event.currentTarget && !pending) dialogRef.current?.close();
        }}
      >
        <form action={dispatch} className="flex flex-col gap-4 p-5 md:p-8">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <h2 id={titleId} className="font-display text-h2 font-semibold text-ink">
            {title}
          </h2>
          <div className="flex flex-col gap-3 text-body text-ink">{children}</div>
          {state && !state.ok && <Notice tone="error">{errorTexts?.[code] ?? errorText}</Notice>}
          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => dialogRef.current?.close()}
              className="px-5"
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "primary"}
              pending={pending}
              className="px-5"
            >
              {confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
