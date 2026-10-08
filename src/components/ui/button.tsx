import type { ButtonHTMLAttributes } from "react";

// Buttons (ui-rules.md, brief §30): primary, secondary, destructive. Every state: hover,
// focus-visible, disabled, loading (pass `pending`). Touch targets stay at least 44px tall.

export type ButtonVariant = "primary" | "secondary" | "destructive";

const base =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-5 text-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-surface hover:bg-primary/90 focus-visible:outline-primary",
  secondary:
    "border border-primary bg-surface text-primary hover:bg-primary hover:text-surface focus-visible:outline-primary",
  destructive: "bg-danger text-surface hover:bg-danger/90 focus-visible:outline-danger",
};

/** Button look for links and other elements that act as buttons. */
export function buttonClasses(variant: ButtonVariant = "primary", className = ""): string {
  return `${base} ${variants[variant]} ${className}`.trim();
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
