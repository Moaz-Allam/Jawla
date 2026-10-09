"use client";

import { useEffect, useState } from "react";

// Desktop section tabs (spec 0003 AC-11): stick to the top once the gallery has scrolled away and
// mark the section being read. Hidden on phones (the page is one column there).

export type SectionTab = { id: string; label: string };

export function SectionTabs({
  sections,
  watchId,
  label,
}: {
  sections: SectionTab[];
  /** The element whose scrolling out of view shows the tabs (the gallery). */
  watchId: string;
  label: string;
}) {
  const [shown, setShown] = useState(false);
  const [active, setActive] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    const watched = document.getElementById(watchId);
    if (!watched) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setShown(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(watched);
    return () => observer.disconnect();
  }, [watchId]);

  useEffect(() => {
    const targets = sections
      .map((section) => document.getElementById(section.id))
      .filter((element): element is HTMLElement => element !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [sections]);

  return (
    <nav
      aria-label={label}
      className={`fixed inset-x-0 top-0 z-30 hidden border-b border-ink-muted/20 bg-surface shadow-card ${shown ? "lg:block" : ""}`}
    >
      <ul className="mx-auto flex max-w-page gap-6 px-6">
        {sections.map((section) => {
          const current = section.id === active;
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={current ? "location" : undefined}
                className={`inline-flex min-h-14 items-center border-b-2 text-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current
                    ? "border-primary text-primary"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {section.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
