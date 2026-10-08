import { StatusBadge } from "@/components/ui/status-badge";
import type { TripStatus } from "@/lib/trips/queries";

const TONES = { draft: "neutral", published: "success", unpublished: "warning" } as const;

/** A trip's status as a badge (draft, published, unpublished), with its label in text. */
export function TripStatusBadge({ status, label }: { status: TripStatus; label: string }) {
  return <StatusBadge tone={TONES[status]}>{label}</StatusBadge>;
}
