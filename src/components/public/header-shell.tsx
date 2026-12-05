"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * The public header's frame (owner, 2026-12-05). Over a photo hero (`overlay`) the header sits on the
 * photo, then sticks to the top in its solid look once the hero has scrolled away: `data-stuck` is
 * set, and the header's children switch tone and show the search through `group-data-[stuck]/header`.
 * Without a photo hero it is sticky from the start. Without JavaScript the overlay header stays on the
 * photo, as before.
 */
export function HeaderShell({
  overlay,
  sticky,
  children,
}: {
  overlay: boolean;
  /** Checkout pages keep a plain header that scrolls away. */
  sticky: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (!overlay || !sticky) return;
    // The hero is the first block of the page's main, right after the header.
    const hero = ref.current?.nextElementSibling?.firstElementChild;
    if (!hero) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(hero);
    return () => observer.disconnect();
  }, [overlay, sticky]);

  const position = !sticky
    ? "bg-bg"
    : !overlay
      ? "sticky top-0 z-40 bg-bg"
      : stuck
        ? "header-in fixed inset-x-0 top-0 z-40 bg-bg shadow-bar"
        : "absolute inset-x-0 top-0 z-40";

  return (
    <header ref={ref} data-stuck={stuck || undefined} className={`group/header ${position}`}>
      {children}
    </header>
  );
}
