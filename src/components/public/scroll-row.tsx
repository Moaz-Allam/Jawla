"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChevronEndIcon, ChevronStartIcon } from "@/components/ui/icons";

/**
 * A row of boxes that scrolls sideways (owner 2026-12-10, second round: the home destinations), with
 * no scrollbar: round previous and next buttons at its edges move it one box at a time, touch swipes
 * it, and it snaps to each box. A button hides at its end of the row; both hide when everything fits.
 * Works right to left (the scroll offset is negative there). `children` are the `<li>` boxes; give
 * them a fixed share of the width and `snap-start`.
 */
export function ScrollRow({
  id,
  label,
  previousLabel,
  nextLabel,
  className = "",
  children,
}: {
  id: string;
  label: string;
  previousLabel: string;
  nextLabel: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const update = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    const at = Math.abs(row.scrollLeft);
    setEdges({ start: at <= 1, end: at >= max - 1 });
  }, []);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    update();
    row.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(row);
    return () => {
      row.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, [update]);

  const move = (toEnd: boolean) => {
    const row = ref.current;
    if (!row) return;
    const style = getComputedStyle(row);
    const box = row.querySelector("li")?.getBoundingClientRect().width ?? row.clientWidth * 0.8;
    const step = box + (Number.parseFloat(style.columnGap) || 0);
    const sign = (toEnd ? 1 : -1) * (style.direction === "rtl" ? -1 : 1);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: step * sign, behavior: reduce ? "auto" : "smooth" });
  };

  const button =
    "absolute top-1/2 z-2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-ink shadow-card transition-opacity hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-0";

  return (
    <div className="relative self-stretch">
      <ul
        ref={ref}
        id={id}
        aria-label={label}
        className={`flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      >
        {children}
      </ul>
      <button
        type="button"
        aria-label={previousLabel}
        aria-controls={id}
        disabled={edges.start}
        onClick={() => move(false)}
        className={`${button} start-1 md:start-2`}
      >
        <ChevronStartIcon className="size-5" />
      </button>
      <button
        type="button"
        aria-label={nextLabel}
        aria-controls={id}
        disabled={edges.end}
        onClick={() => move(true)}
        className={`${button} end-1 md:end-2`}
      >
        <ChevronEndIcon className="size-5" />
      </button>
    </div>
  );
}
