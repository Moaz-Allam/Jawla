import type { Change } from "@/lib/admin/analytics/metrics";

// One key number with its change on the previous period (admin dashboard plan). The change is
// written out in words and an arrow; colour only adds to it: green when it moved the good way.

export type ChangeLabels = {
  up: (value: string) => string;
  down: (value: string) => string;
  flat: string;
  new: string;
  none: string;
};

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const points = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function describe(change: Change, labels: ChangeLabels) {
  if (change.kind === "new") return { text: labels.new, direction: "up" as const };
  if (change.kind === "none") return { text: labels.none, direction: "none" as const };
  const magnitude = Math.abs(change.value);
  if (magnitude < (change.kind === "points" ? 0.05 : 0.0005)) {
    return { text: labels.flat, direction: "none" as const };
  }
  const formatted =
    change.kind === "percent" ? percent.format(magnitude) : `${points.format(magnitude)} pts`;
  return change.value > 0
    ? { text: labels.up(formatted), direction: "up" as const }
    : { text: labels.down(formatted), direction: "down" as const };
}

export function KpiCard({
  label,
  value,
  hint,
  change,
  labels,
  goodWhen = "up",
}: {
  label: string;
  value: string;
  hint?: string;
  change: Change;
  labels: ChangeLabels;
  goodWhen?: "up" | "down";
}) {
  const { text, direction } = describe(change, labels);
  const tone =
    direction === "none"
      ? "text-ink-muted"
      : direction === goodWhen
        ? "text-success"
        : "text-danger";
  return (
    <div className="flex flex-col gap-1 rounded-card bg-surface p-4 shadow-card">
      <p className="text-small font-semibold text-ink-muted">{label}</p>
      <p className="text-h2 font-bold text-ink tabular-nums">{value}</p>
      <p className={`text-small font-semibold ${tone}`}>
        {direction !== "none" && <span aria-hidden="true">{direction === "up" ? "▲ " : "▼ "}</span>}
        {text}
      </p>
      {hint && <p className="text-small text-ink-muted">{hint}</p>}
    </div>
  );
}

/** A grey block the size of a card while its numbers load. */
export function KpiSkeleton({ label }: { label: string }) {
  return (
    <div
      className="h-32 animate-pulse rounded-card bg-surface shadow-card motion-reduce:animate-none"
      aria-hidden="true"
      title={label}
    />
  );
}
