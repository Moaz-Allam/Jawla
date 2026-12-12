import { z } from "zod";
import { HIDDEN_TEXT, plainText, referenceSchema } from "@/lib/bookings/schemas";

// Spec 0022: input for reviews, replies, and an admin's reason to hide. The database checks
// everything again (and alone decides contact details, the windows, and the booking's state);
// these give the form a specific message per field. Issue messages are result codes in
// messages/*.json.

export const COMMENT_MIN = 10;
export const COMMENT_MAX = 1000;
export const REPLY_MAX = 1000;
export const HIDE_REASON_MAX = 300;

const plain = (min: number, max: number, code: string) =>
  z
    .string(code)
    .transform(plainText)
    .pipe(
      z
        .string()
        .min(min, code)
        .max(max, code)
        .refine((value) => !HIDDEN_TEXT.test(value), code),
    );

/** A traveller's review from the booking page. */
export const reviewSchema = z.object({
  reference: referenceSchema,
  rating: z.coerce
    .number("invalid_rating")
    .int("invalid_rating")
    .min(1, "invalid_rating")
    .max(5, "invalid_rating"),
  comment: plain(COMMENT_MIN, COMMENT_MAX, "invalid_comment"),
});

export const deleteReviewSchema = z.object({ reference: referenceSchema });

/** The agency's reply under one of its reviews. */
export const replySchema = z.object({
  reviewId: z.uuid("not_found"),
  body: plain(1, REPLY_MAX, "invalid_reply"),
});

export const reviewIdSchema = z.object({ reviewId: z.uuid("not_found") });

/** An admin hides a review or a reply, with a reason only admins see (and the traveller). */
export const hideSchema = z.object({
  reviewId: z.uuid("not_found"),
  reason: plain(1, HIDE_REASON_MAX, "invalid_reason"),
});
