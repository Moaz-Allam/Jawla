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
// Its colour is the brand's (owner 2026-12-29): teal on light grounds, amber on photos and deep blue. Both
// pass as large text only, which headings are.
const accentTones = { light: "text-secondary", dark: "text-accent" } as const;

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
  tone = "light",
  reveal = false,
  className = "",
  id,
}: {
  as?: Level;
  size?: Size;
  parts: HeadingParts;
  /** The ground it stands on: `dark` over photos and deep blue. */
  tone?: keyof typeof accentTones;
  reveal?: boolean;
  className?: string;
  id?: string;
}) {
  const base = `font-display font-semibold tracking-display text-balance ${sizes[size]} ${className}`;
  const accentClass = `${ACCENT} ${accentTones[tone]}`;

  if (!reveal) {
    return (
      <Tag id={id} className={base}>
        {parts.before ? `${parts.before.trim()} ` : null}
        {parts.accent ? <span className={accentClass}>{parts.accent.trim()}</span> : null}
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
        className={accent ? accentClass : undefined}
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
 * The reference's section label (its export: 6px 16px padding, 14px Stack Sans, pill). Text is `ink`
 * on light grounds, white on the ink band. No flower icons anywhere (owner 2026-12-10).
 */
export function Eyebrow({
  children,
  tone = "plain",
  className = "",
}: {
  children: ReactNode;
  tone?: keyof typeof eyebrowTones;
  className?: string;
}) {
  return (
    <p
      className={`inline-flex items-center rounded-pill px-4 py-1.5 text-small leading-tight ${eyebrowTones[tone]} ${className}`}
    >
      {children}
    </p>
  );
}
