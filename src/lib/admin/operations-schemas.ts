import { z } from "zod";
import { CANCEL_INITIATORS } from "@/lib/bookings/cancellation";
import { HIDDEN_TEXT, plainText } from "@/lib/bookings/schemas";
import { calendarDate } from "./operations-params";

// Admin operations inputs (spec 0009 AC-8, AC-10, AC-11). Each issue message is the action's result
// code; the database enforces the same limits (check constraints, the guards, the functions).

export const NOTE_MAX = 1000;
export const CANCEL_REASON_MAX = 500;
export const PAYOUT_REFERENCE_MAX = 120;
export const HOLD_REASON_MAX = 500;
export const SETTLEMENT_BATCH_MAX = 100;

const id = z.uuid("not_found");

/** Plain text: line endings normalized and trimmed; 1 to max characters. */
function text(max: number, code: string) {
  return z
    .string({ error: code })
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1, code).max(max, code));
}

/** AC-10: a note on a booking. */
export const bookingNoteSchema = z.object({
  bookingId: id,
  body: text(NOTE_MAX, "invalid_note"),
});

export const SETTLEMENT_ACTIONS = ["process", "settle", "hold", "release"] as const;
export type SettlementAction = (typeof SETTLEMENT_ACTIONS)[number];

/** AC-8, AC-9: one batch of 1 to 100 settlements of one agency, with what the action needs. */
export const settlementBatchSchema = z
  .object({
    ids: z
      .array(id)
      .min(1, "not_found")
      .max(SETTLEMENT_BATCH_MAX, "too_many")
      .refine((ids) => new Set(ids).size === ids.length, "not_found"),
    action: z.enum(SETTLEMENT_ACTIONS, { error: "invalid_action" }),
    reference: z.string().optional(),
    paidOn: z.string().optional(),
    reason: z.string().optional(),
  })
  .transform((input, context) => {
    const reference = input.reference?.trim() ?? "";
    const reason = input.reason?.replace(/\r\n?/g, "\n").trim() ?? "";
    const paidOn = calendarDate(input.paidOn?.trim() ?? null);
    if (input.action === "settle") {
      if (reference.length < 1 || reference.length > PAYOUT_REFERENCE_MAX) {
        context.addIssue({ code: "custom", message: "invalid_reference" });
        return z.NEVER;
      }
      if (!paidOn) {
        context.addIssue({ code: "custom", message: "invalid_paid_on" });
        return z.NEVER;
      }
    }
    if (input.action === "hold" && (reason.length < 1 || reason.length > HOLD_REASON_MAX)) {
      context.addIssue({ code: "custom", message: "invalid_reason" });
      return z.NEVER;
    }
    return {
      ids: input.ids,
      action: input.action,
      reference: input.action === "settle" ? reference : null,
      paidOn: input.action === "settle" ? paidOn : null,
      reason: input.action === "hold" ? reason : null,
    };
  });

/** AC-11: who cancels, why, the override tick, and the percent the page showed. */
export const cancelBookingSchema = z.object({
  bookingId: id,
  initiator: z.enum(CANCEL_INITIATORS, { error: "invalid_initiator" }),
  reason: text(CANCEL_REASON_MAX, "invalid_reason"),
  fullRefund: z
    .string()
    .optional()
    .transform((value) => value === "on" || value === "true"),
  expectedPercent: z
    .string({ error: "outcome_changed" })
    .transform((value) => Number(value))
    .pipe(z.union([z.literal(0), z.literal(100)], { error: "outcome_changed" })),
});

/**
 * Spec 0019 AC-12, AC-14: an admin declines a tourist's cancellation request with a note shown on the
 * booking page: plain text, no hidden characters (the database checks the same).
 */
export const declineRequestSchema = z.object({
  requestId: id,
  note: z
    .string({ error: "invalid_reason" })
    .transform(plainText)
    .pipe(
      z
        .string()
        .min(1, "invalid_reason")
        .max(CANCEL_REASON_MAX, "invalid_reason")
        .refine((value) => !HIDDEN_TEXT.test(value), "invalid_reason"),
    ),
});
