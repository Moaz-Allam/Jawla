"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, Suspense, useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { CloseIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import { setDisplayCurrency } from "@/lib/fx/actions";
import { useDisplayCurrency } from "./display-currency";
import { ReturnToInput } from "./return-to-input";

// Spec 0016 AC-10: the currency window. A native modal `<dialog>` the size of the viewport less a
// margin: Escape, the close button, or a click on the margin closes it, focus starts on the chosen
// currency and returns to the button, and the page behind does not scroll (`lock-scroll`). Each card
// submits the spec 0005 `setDisplayCurrency` form, as the old dropdown did; while it is sent, every
// card is disabled (a second tap sends nothing) and the tapped one is marked busy.

export type CurrencyOption = { code: string; name: string };

type Labels = { title: string; close: string; popular: string; all: string };

export function CurrencyWindow({
  locale,
  popular,
  rest,
  labels,
  changeLabel,
  triggerClassName,
  children,
}: {
  locale: AppLocale;
  popular: CurrencyOption[];
  rest: CurrencyOption[];
  labels: Labels;
  /** "Change" on Settings; null in the header, where the button shows the chosen code. */
  changeLabel: string | null;
  triggerClassName: string;
  /** The footer: the estimates note and credit, or the unavailable notice. */
  children: ReactNode;
}) {
  // The visitor's choice, read in the browser (the server and first render say EGP).
  const { chosen, choose } = useDisplayCurrency();
  const t = useTranslations("fx.window");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  function open() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
  }

  function close() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button
        type="button"
        aria-label={t("button", { code: chosen })}
        aria-haspopup="dialog"
        onClick={open}
        className={triggerClassName}
      >
        {changeLabel ?? chosen}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="lock-scroll fixed inset-3 m-0 size-auto max-h-none max-w-none rounded-card border-0 bg-surface p-0 text-ink shadow-card backdrop:bg-ink/50 sm:inset-6 xl:inset-10"
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-2 md:px-8 md:pt-8">
            <h2
              id={titleId}
              className="font-display text-h2 font-semibold tracking-display text-ink md:text-h2-lg"
            >
              {labels.title}
            </h2>
            <button
              type="button"
              aria-label={labels.close}
              onClick={close}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <CloseIcon />
            </button>
          </div>
          <form
            action={setDisplayCurrency}
            onSubmit={(event) => {
              // Show the new estimates at once; the action stores the cookie and comes back.
              const submitter = (event.nativeEvent as SubmitEvent).submitter;
              if (submitter instanceof HTMLButtonElement && submitter.value) {
                choose(submitter.value);
              }
            }}
            className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pt-2 pb-6 md:px-8"
          >
            <input type="hidden" name="locale" value={locale} />
            <Suspense fallback={<input type="hidden" name="returnTo" value="" />}>
              <ReturnToInput />
            </Suspense>
            <CurrencyGroup heading={labels.popular} options={popular} chosen={chosen} />
            <CurrencyGroup heading={labels.all} options={rest} chosen={chosen} />
          </form>
          <div className="border-t border-ink/10 px-5 py-4 text-small text-ink-muted md:px-8">
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}

function CurrencyGroup({
  heading,
  options,
  chosen,
}: {
  heading: string;
  options: CurrencyOption[];
  chosen: string;
}) {
  const headingId = useId();
  const { pending, data } = useFormStatus();
  const sending = pending ? data?.get("currency") : null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="text-body font-bold text-ink">
        {heading}
      </h3>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
        {options.map((option) => {
          const selected = option.code === chosen;
          const busy = sending === option.code;
          return (
            <li key={option.code}>
              <button
                type="submit"
                name="currency"
                value={option.code}
                aria-pressed={selected}
                aria-busy={busy || undefined}
                disabled={pending}
                className={`flex size-full min-h-16 flex-col items-start justify-center gap-0.5 rounded-card px-3 py-2.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait ${
                  selected || busy
                    ? "border-2 border-primary bg-primary/5"
                    : "border-2 border-transparent hover:bg-muted disabled:opacity-60"
                }`}
              >
                <span className="text-body text-ink">{option.name}</span>
                <span className="text-small font-semibold text-ink-muted" dir="ltr">
                  {option.code}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
