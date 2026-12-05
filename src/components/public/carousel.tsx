"use client";

import { type ReactNode, useRef } from "react";
import { ChevronEndIcon, ChevronStartIcon } from "@/components/ui/icons";

// Spec 0013: the reference's one-card carousel with round side buttons. A scroll-snap row, so it
// swipes without JavaScript; the buttons move one card toward the start or end (mirrored in Arabic)
// and jump instead of gliding under reduced motion. Never moves on its own (no autoplay).

const BUTTON =
  "grid size-12.5 shrink-0 place-items-center rounded-full bg-surface text-ink transition-colors hover:bg-butter focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function Carousel({
  children,
  count,
  prevLabel,
  nextLabel,
}: {
  /** One `<li className="w-full shrink-0 snap-center">` per card. */
  children: ReactNode;
  count: number;
  prevLabel: string;
  nextLabel: string;
}) {
  const list = useRef<HTMLUListElement>(null);

  function move(toward: "start" | "end") {
    const el = list.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    const sign = (toward === "end" ? 1 : -1) * (rtl ? -1 : 1);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: sign * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <div className="flex flex-col items-center gap-6 lg:flex-row lg:gap-8">
      {count > 1 && (
        <button
          type="button"
          onClick={() => move("start")}
          aria-label={prevLabel}
          className={`${BUTTON} hidden lg:grid`}
        >
          <ChevronStartIcon />
        </button>
      )}
      <ul
        ref={list}
        className="flex w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </ul>
      {count > 1 && (
        <div className="flex gap-4 lg:contents">
          <button
            type="button"
            onClick={() => move("start")}
            aria-label={prevLabel}
            className={`${BUTTON} lg:hidden`}
          >
            <ChevronStartIcon />
          </button>
          <button
            type="button"
            onClick={() => move("end")}
            aria-label={nextLabel}
            className={BUTTON}
          >
            <ChevronEndIcon />
          </button>
        </div>
      )}
    </div>
  );
}
