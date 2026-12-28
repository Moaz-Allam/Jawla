"use client";

import { useId, useState, useTransition } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { requestTripOption } from "@/lib/trips/standard/actions";
import { useTripForm } from "./context";

/**
 * "Not in the list?" (spec 0031): the lists are closed, so a missing place, activity, or meeting point
 * goes to Leal, who adds it once for everyone. The typed name never reaches a page.
 */
export function MissingItem({ kind }: { kind: "place" | "activity" | "meeting_point" }) {
  const { tripId, w, canAsk } = useTripForm();
  const message = useActionError();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  if (!canAsk) return null;

  const send = () =>
    startTransition(async () => {
      const sent = await requestTripOption({ tripId, kind, name });
      if (sent.ok) {
        setOpen(false);
        setName("");
      }
      setResult(
        sent.ok
          ? { ok: true, text: w("form.requestSent") }
          : { ok: false, text: message(sent.code) },
      );
    });

  return (
    <div className="flex flex-col items-start gap-3">
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setResult(null);
          }}
          className="inline-flex min-h-11 items-center rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {w("form.notInList")}
        </button>
      )}
      {open && (
        <div className="flex w-full max-w-md flex-col gap-3 rounded-card border border-ink-muted/20 bg-bg p-4">
          <label htmlFor={id} className="text-small font-semibold text-ink">
            {w("form.requestLabel")}
          </label>
          <input
            id={id}
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
            aria-describedby={`${id}-hint`}
            className="min-h-11 w-full rounded-field border border-ink-muted bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
          />
          <p id={`${id}-hint`} className="text-small text-ink-muted">
            {w("form.requestHint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button pending={pending} disabled={name.trim().length < 2} onClick={send}>
              {w("form.requestSend")}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {w("form.cancel")}
            </Button>
          </div>
        </div>
      )}
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.text}</Notice>}
    </div>
  );
}
