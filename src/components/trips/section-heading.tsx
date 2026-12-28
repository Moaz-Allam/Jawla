import type { ReactNode } from "react";

/** The reference's tour sections (live page): 36px Inter Display 600 over a dashed line. */
export function SectionHeading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="w-full border-b border-dashed border-ink/30 pb-5 font-display text-h3-md font-semibold tracking-display text-ink md:text-section"
    >
      {children}
    </h2>
  );
}
