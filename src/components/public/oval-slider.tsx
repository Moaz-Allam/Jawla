"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

// Spec 0013: the reference's categories slideshow. A scroll-snap row that centres one oval; the
// neighbours shrink and fade as they leave the centre (CSS in globals.css, scroll linked, off under
// reduced motion); white fades cover the edges; dots jump to an oval. Swipes without JavaScript and
// never moves on its own.

export function OvalSlider({
  items,
  label,
  dotLabels,
}: {
  items: ReactNode[];
  label: string;
  /** One accessible name per dot, e.g. "Show Dahab". */
  dotLabels: string[];
}) {
  const list = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(items.length > 2 ? 1 : 0);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { root: el, threshold: 0.9 },
    );
    el.querySelectorAll("[data-index]").forEach((node) => observer.observe(node));
    // Like the reference, open with neighbours on both sides: centre the second oval at once,
    // keeping the page where it is.
    if (items.length > 2) {
      const y = window.scrollY;
      el.querySelector('[data-index="1"]')?.scrollIntoView({ inline: "center", block: "nearest" });
      window.scrollTo({ top: y });
    }
    return () => observer.disconnect();
  }, [items.length]);

  function show(index: number) {
    const target = list.current?.querySelector(`[data-index="${index}"]`);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: reduce ? "auto" : "smooth",
    });
  }

  return (
    <div className="relative w-full max-w-[66.9375rem]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-0 z-1 w-1/5 bg-linear-to-r from-bg to-transparent rtl:bg-linear-to-l"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 z-1 w-1/5 bg-linear-to-l from-bg to-transparent rtl:bg-linear-to-r"
      />
      <ul
        ref={list}
        aria-label={label}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-[calc(50%-125px)] [scrollbar-width:none] md:gap-6 md:px-[calc(50%-140px)] xl:px-[calc(50%-175px)] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, index) => (
          <li key={index} data-index={index} data-oval-slide="" className="shrink-0 snap-center">
            {item}
          </li>
        ))}
      </ul>
      {items.length > 1 && (
        <div className="mt-4 flex justify-center gap-1">
          {dotLabels.map((name, index) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-current={index === active ? "true" : undefined}
              onClick={() => show(index)}
              className="grid size-6 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span
                className={`block size-2 rounded-full transition-colors ${index === active ? "bg-ink" : "bg-ink/20"}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
