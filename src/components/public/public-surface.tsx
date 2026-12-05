import { Amiri, Inter, Source_Serif_4, Stack_Sans_Headline } from "next/font/google";
import type { ReactNode } from "react";

// Spec 0013: the customer pages' look, with the reference's own type system (read from its export):
// headings in Inter Display (Inter's optical size axis, 600), accent words in Source Serif 4 italic
// 600, body and labels in Stack Sans Headline. They load only where this wrapper renders (customer
// pages, the not found page, the admin trip preview), never on staff pages (AC-1, AC-3).
const interDisplay = Inter({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-inter-display",
  display: "swap",
});
const stack = Stack_Sans_Headline({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-stack",
  display: "swap",
});
const accent = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "600"],
  style: ["italic"],
  variable: "--font-serif4",
  display: "swap",
});
const accentArabic = Amiri({
  subsets: ["arabic"],
  weight: ["400", "700"],
  variable: "--font-amiri",
  display: "swap",
});

/**
 * Wraps a customer page in the public surface: `[data-surface="public"]` swaps the token values in
 * `globals.css` (white ground, ink text, pill controls, 30px cards, the reference's fonts). Shared
 * components (Button, Field, Notice) restyle through those tokens.
 */
export function PublicSurface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-surface="public"
      className={`${interDisplay.variable} ${stack.variable} ${accent.variable} ${accentArabic.variable} bg-bg font-sans text-ink ${className ?? "flex min-h-dvh flex-col overflow-x-clip"}`}
    >
      {children}
    </div>
  );
}
