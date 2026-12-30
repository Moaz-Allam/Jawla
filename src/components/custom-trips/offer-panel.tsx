"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { CloseIcon } from "@/components/ui/icons";
import { useRouter } from "@/i18n/navigation";

/**
 * The window over the offers (spec 0033 AC-13): from the bottom on phones, from the side on wide screens.
 * The address opened it (`?offer=<id>`), so Back closes it; closing it here only takes the offer out of the
 * address. A native modal dialog keeps the focus inside and closes on Escape.
 */
export function OfferPanel({
  title,
  closeLabel,
  closeHref,
  children,
}: {
  title: string;
  closeLabel: string;
  /** The list, as it is sorted. */
  closeHref: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.scrollTop = 0;
  }, []);

  const close = () => dialogRef.current?.close();
  return (
    <dialog
      ref={dialogRef}
      aria-label={title}
      onClose={(event) => {
        // The photo viewer inside is a dialog of its own.
        if (event.target === event.currentTarget) router.replace(closeHref, { scroll: false });
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      className="offer-panel lock-scroll m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-card border-0 bg-surface p-0 text-ink shadow-card backdrop:bg-ink/50 lg:ms-auto lg:mt-0 lg:h-dvh lg:max-h-none lg:w-[min(64rem,82vw)] lg:rounded-none"
    >
      <div className="sticky top-0 z-20 flex justify-end bg-surface/95 px-4 py-2 lg:px-8">
        <button
          type="button"
          onClick={close}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-body font-semibold text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <CloseIcon />
          {closeLabel}
        </button>
      </div>
      {children}
    </dialog>
  );
}
