"use client";

import { type FocusEvent, type PointerEvent, type ReactNode, useId, useState } from "react";
import { InfoIcon } from "@/components/ui/icons";

// The "i" control beside the Verified Provider mark (spec 0006 AC-18): the explanation opens on
// mouse hover, on keyboard focus, and on tap or click, never on hover only. Hover covers the mark,
// the button, and the opened text, so moving onto the text keeps it open (WCAG 1.4.13). A tap or
// Enter toggles it; Escape or leaving the control closes it. The text sits on its own line under
// the mark (in the flow, not floating), so it never runs off a 360 pixel screen.

export function VerifiedInfo({
  mark,
  label,
  explanation,
}: {
  mark: ReactNode;
  label: string;
  explanation: string;
}) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || keyboardFocus || pinned;

  function onFocus(event: FocusEvent<HTMLButtonElement>) {
    // A tap focuses the button too; only keyboard focus opens it here (the tap's click toggles).
    if (event.currentTarget.matches(":focus-visible")) setKeyboardFocus(true);
  }

  function onPointer(event: PointerEvent<HTMLSpanElement>, inside: boolean) {
    if (event.pointerType === "mouse") setHovered(inside);
  }

  function close() {
    setHovered(false);
    setKeyboardFocus(false);
    setPinned(false);
  }

  return (
    <span
      className="inline-flex flex-wrap items-center gap-x-0.5"
      onPointerEnter={(event) => onPointer(event, true)}
      onPointerLeave={(event) => onPointer(event, false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) close();
      }}
    >
      {mark}
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          // Closes whatever opened it (hover aside, which follows the pointer), so Enter after
          // keyboard focus closes it too and aria-expanded stays true to what shows.
          setKeyboardFocus(false);
          setPinned(!open);
        }}
        onFocus={onFocus}
        onBlur={close}
        className="-my-2 inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <InfoIcon className="size-5" />
      </button>
      <span
        id={id}
        role="note"
        hidden={!open}
        className="mt-1 basis-full rounded-field bg-muted px-3 py-2 text-small font-normal text-ink"
      >
        {explanation}
      </span>
    </span>
  );
}
