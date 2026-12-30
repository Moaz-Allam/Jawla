import type { StatusTone } from "@/components/ui/status-badge";
import type { RequestStatus } from "@/lib/custom-trips/schemas";

export const REQUEST_TONES: Record<RequestStatus, StatusTone> = {
  OPEN: "info",
  BOOKED: "success",
  CANCELLED: "neutral",
  EXPIRED: "neutral",
};
