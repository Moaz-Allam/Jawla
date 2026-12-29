import type { ButtonHTMLAttributes } from "react";
import Image from "next/image";

// Buttons (ui-rules.md, brief §30): primary, secondary, destructive. Every state: hover,
// focus-visible, disabled, loading (pass `pending`). Touch targets stay at least 44px tall.

// `light` (spec 0013): white pill with ink text for dark grounds (the navy and ink bands); `dark`:
// kept as a name, now the same blue as `primary` (owner 2026-12-05: every customer button blue);
// `outlineLight`: white outline on photo bands.
export type ButtonVariant =
  "primary" | "secondary" | "destructive" | "light" | "dark" | "outlineLight";

// Spec 0013: `rounded-control` is a pill on customer pages and 8px on staff pages (token scoped).
const base =
  "group inline-flex min-h-11 items-center justify-center rounded-control text-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-surface hover:bg-primary/90 focus-visible:outline-primary",
  secondary:
    "border border-primary bg-surface text-primary hover:bg-primary hover:text-surface focus-visible:outline-primary",
  destructive: "bg-danger text-surface hover:bg-danger/90 focus-visible:outline-danger",
  light: "bg-surface text-ink hover:bg-butter focus-visible:outline-surface",
  dark: "bg-primary text-surface hover:bg-primary/90 focus-visible:outline-primary",
  outlineLight:
    "border border-surface text-surface hover:bg-surface hover:text-ink focus-visible:outline-surface",
};

/**
 * The round arrow end of the customer pages' buttons (the reference's button: a 40px circle with its
 * arrow, white on dark buttons, tinted on light ones). Put it last inside a Button or a link styled
 * with `buttonClasses`; with `framer`, that link gets the reference's 5px 5px 5px 30px padding.
 */
export function ButtonArrow({ tone = "light" }: { tone?: "light" | "dark" | "amber" }) {
  const tones = { light: "bg-surface", dark: "bg-primary", amber: "bg-accent" } as const;
  return (
    <span
      aria-hidden="true"
      className={`grid size-10 shrink-0 place-items-center overflow-hidden rounded-full transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5 ${tones[tone]}`}
    >
      <Image
        src="/design/framer/arrow.svg"
        alt=""
        width={18}
        height={18}
        unoptimized
        className={`size-4.5 ${tone === "dark" ? "invert" : ""}`}
      />
    </span>
  );
}

/**
 * Button look for links and other elements that act as buttons. `arrow`: the reference's button with
 * a `ButtonArrow` at its end (5px 5px 5px 30px, 20px gap, 18px Stack Sans 600).
 */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  className = "",
  { arrow = false }: { arrow?: boolean } = {},
): string {
  const space = arrow ? "gap-5 py-1.25 ps-7.5 pe-1.25 text-lg" : "gap-2 px-5";
  return `${base} ${space} ${variants[variant]} ${className}`.trim();
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  pending?: boolean;
  pendingLabel?: string;
};

export function Button({
  variant = "primary",
  pending = false,
  pendingLabel,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending && (
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-current border-e-transparent"
        />
      )}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
