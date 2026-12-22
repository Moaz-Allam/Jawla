// Small status label. Tone colours always come with the text itself (never colour alone).

export type StatusTone = "success" | "danger" | "neutral" | "warning" | "info";

const tones: Record<StatusTone, string> = {
  success: "border-success/40 text-success",
  danger: "border-danger/40 text-danger",
  warning: "border-accent bg-accent/15 text-ink",
  neutral: "border-ink-muted/40 text-ink-muted",
  info: "border-primary/40 text-primary",
};

export function StatusBadge({ tone, children }: { tone: StatusTone; children: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-small font-semibold whitespace-nowrap ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
