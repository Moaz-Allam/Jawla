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

/**
 * The disable reason the status trigger writes on Suspended (AC-19). The migration
 * `agency_verification` holds the same text in `private.sync_agency_verification`; keep both equal.
 */
export const SUSPENDED_REASON = "Verification suspended";

const SIGNATURES: Record<string, { offset: number; bytes: number[] }[]> = {
  pdf: [{ offset: 0, bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }], // %PDF-
  jpg: [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  png: [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  webp: [
    { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] }, // RIFF
    { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] }, // WEBP
  ],
};

/**
 * AC-17: the stored file's first bytes match its extension. Storage records the type the uploader
 * declared, so the guard's type check alone trusts the browser (security review 08b).
 */
export function matchesDocumentType(head: Uint8Array, extension: string): boolean {
  const parts = SIGNATURES[extension];
  if (!parts) return false;
  return parts.every(({ offset, bytes }) =>
    bytes.every((byte, index) => head[offset + index] === byte),
  );
}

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
 * AC-15 (amended 2026-11-20, owner): a move into Approved needs every requirement checked; the
 * database refuses it otherwise (`unchecked_items`). Re saving an approved record (a notes edit) is
 * not a move. Must agree with `private.verification_requirements()`.
 */
export function approvalBlocked(input: {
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
