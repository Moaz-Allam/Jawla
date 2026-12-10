import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

// Spec 0013 AC-3, AC-7, AC-8: the customer pages' headings. Display face, tight tracking, and at most
// one accent phrase in the serif italic (Amiri, upright, in Arabic). With `reveal`, words rise one by
// one on load (CSS in globals.css; nothing moves under reduced motion). Words are split on spaces,
// never letters, so Arabic letters stay joined; the heading keeps the whole sentence as its name.

export type HeadingParts = { before?: string; accent?: string; after?: string };

type Level = "h1" | "h2" | "h3";
type Size = "display" | "section";

const sizes: Record<Size, string> = {
  display: "text-display md:text-display-md xl:text-display-xl",
  section: "text-section md:text-section-md xl:text-section-xl",
};

// The reference sets accents in Source Serif 4 italic at the heading's own weight (600).
const ACCENT = "font-accent font-semibold italic rtl:not-italic";

/** Joins the parts into the sentence a screen reader hears. */
export function headingText({ before, accent, after }: HeadingParts): string {
  return [before, accent, after]
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(" ");
}

/** Splits the parts into words, numbering them in reading order for the reveal delay. */
export function headingWords(parts: HeadingParts): { word: string; accent: boolean; i: number }[] {
  const out: { word: string; accent: boolean; i: number }[] = [];
  for (const [key, text] of [
    ["before", parts.before],
    ["accent", parts.accent],
    ["after", parts.after],
  ] as const) {
    for (const word of (text ?? "").split(/\s+/).filter(Boolean)) {
      out.push({ word, accent: key === "accent", i: out.length });
    }
  }
  return out;
}

export function DisplayHeading({
  as: Tag = "h2",
  size = "section",
  parts,
  reveal = false,
  className = "",
  id,
}: {
  as?: Level;
  size?: Size;
  parts: HeadingParts;
  reveal?: boolean;
  className?: string;
  id?: string;
}) {
  const base = `font-display font-semibold tracking-display text-balance ${sizes[size]} ${className}`;

  if (!reveal) {
    return (
      <Tag id={id} className={base}>
        {parts.before ? `${parts.before.trim()} ` : null}
        {parts.accent ? <span className={ACCENT}>{parts.accent.trim()}</span> : null}
        {parts.after ? ` ${parts.after.trim()}` : null}
      </Tag>
    );
  }

  const words = headingWords(parts);
  const nodes: ReactNode[] = [];
  words.forEach(({ word, accent, i }) => {
    if (i > 0) nodes.push(" ");
    nodes.push(
      <span
        key={i}
        data-word=""
        style={{ "--i": i } as CSSProperties}
        className={accent ? ACCENT : undefined}
      >
        {word}
      </span>,
    );
  });

  return (
    <Tag id={id} className={base} data-reveal="" aria-label={headingText(parts)}>
      <span aria-hidden="true">{nodes}</span>
    </Tag>
  );
}

const eyebrowTones = {
  plain: "border border-ink/10 bg-transparent text-ink",
  muted: "border border-transparent bg-muted text-ink",
  butter: "border border-transparent bg-butter text-ink",
  peach: "border border-transparent bg-peach text-ink",
  blush: "border border-transparent bg-blush text-ink",
  sky: "border border-transparent bg-sky text-ink",
  surface: "border border-transparent bg-surface text-ink",
  dark: "border border-surface/20 bg-transparent text-surface",
} as const;

/**
 * The reference's section label (its export: 6px 16px padding, 14px Stack Sans, a 16px sparkle on
 * each side, pill). Text is `ink` on light grounds, white on the ink band.
 */
export function Eyebrow({
  children,
  tone = "plain",
  icons = true,
  className = "",
}: {
  children: ReactNode;
  tone?: keyof typeof eyebrowTones;
  /** The flower on each side; off on the home hero and destinations (owner 2026-12-10, spec 0019). */
  icons?: boolean;
  className?: string;
}) {
  const flower = icons ? (
    <Image
      src="/design/framer/sparkle.svg"
      alt=""
      width={16}
      height={16}
      unoptimized
      className="size-4"
    />
  ) : null;
  return (
    <p
      className={`inline-flex items-center gap-2.5 rounded-pill px-4 py-1.5 text-small leading-tight ${eyebrowTones[tone]} ${className}`}
    >
      {flower}
      {children}
      {flower}
    </p>
  );
}
