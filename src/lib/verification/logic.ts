import { platform } from "@/config/platform";
import type { StatusTone } from "@/components/ui/status-badge";
import type { Requirement, VerificationStatus } from "./schemas";

// Pure verification rules for the admin page (spec 0006 slice 08b, AC-15, AC-21).

export type VerificationItem = {
  id: string;
  requirement: string;
  value: string | null;
  documentPath: string | null;
  checkedAt: string | null;
};

/** AC-21: the status pill's tone; the pill always carries the status name too. */
export function verificationStatusTone(status: VerificationStatus): StatusTone {
  switch (status) {
    case "approved":
      return "success";
    case "suspended":
    case "rejected":
      return "danger";
    case "more_info_required":
      return "warning";
    default:
      return "neutral";
  }
}

const configured = new Set<string>(platform.verificationRequirements);

/** "N of M checked": checked items whose requirement is still configured (M is the list length). */
export function checkedCount(items: readonly VerificationItem[]): number {
  return items.filter((item) => configured.has(item.requirement) && item.checkedAt !== null).length;
}

/** Every configured requirement in order, with its stored item or null (no row yet). */
export function requirementItems(
  items: readonly VerificationItem[],
): { requirement: Requirement; item: VerificationItem | null }[] {
  return platform.verificationRequirements.map((requirement) => ({
    requirement,
    item: items.find((item) => item.requirement === requirement) ?? null,
  }));
}

/**
 * AC-15: saving Approved with an unchecked item asks first (it is not blocked). Only a move into
 * Approved asks; re saving an approved record (a notes edit) does not.
 */
export function needsUncheckedConfirmation(input: {
  from: VerificationStatus;
  to: VerificationStatus;
  checked: number;
}): boolean {
  return (
    input.to === "approved" &&
    input.from !== "approved" &&
    input.checked < platform.verificationRequirements.length
  );
}
