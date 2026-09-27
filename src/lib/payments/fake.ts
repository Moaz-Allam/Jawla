import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { PaymentProvider, PaymentStatus } from "./types";

// Deterministic provider for tests and local dev. Callbacks are HMAC-signed like a real provider's,
// so callback-handling code is exercised the same way. Refused on any deployment (see index.ts).

export const FAKE_CALLBACK_SECRET = "fake-provider-test-secret";

const callbackBody = z.object({
  providerPaymentId: z.string().min(1),
  bookingReference: z.string().min(1),
  status: z.enum(["PENDING", "PAID", "FAILED"]),
  amountPiasters: z.number().int().positive(),
});

export function signFakeCallback(payload: string): string {
  return createHmac("sha256", FAKE_CALLBACK_SECRET).update(payload).digest("hex");
}

export function createFakeProvider(): PaymentProvider {
  const payments = new Map<string, { status: PaymentStatus }>();

  return {
    name: "fake",

    async createPayment({ bookingReference, returnUrl }) {
      const providerPaymentId = `fake_${randomUUID()}`;
      payments.set(providerPaymentId, { status: "PENDING" });
      const url = new URL(returnUrl);
      url.searchParams.set("fake_payment", providerPaymentId);
      url.searchParams.set("ref", bookingReference);
      return { providerPaymentId, redirectUrl: url.toString() };
    },

    async verifyCallback({ headers, body }) {
      const signature = headers["x-fake-signature"];
      if (!signature || typeof body !== "string") return null;
      const expected = Buffer.from(signFakeCallback(body));
      const given = Buffer.from(signature);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        return null;
      }
      const parsed = callbackBody.safeParse(json);
      if (!parsed.success) return null;
      const event = parsed.data;

      payments.set(event.providerPaymentId, { status: event.status });
      return {
        providerPaymentId: event.providerPaymentId,
        bookingReference: event.bookingReference,
        status: event.status,
        amount: { amountPiasters: event.amountPiasters, currency: "EGP" },
      };
    },

    async getStatus(providerPaymentId) {
      return payments.get(providerPaymentId)?.status ?? "CREATED";
    },

    async refund({ providerPaymentId }) {
      payments.set(providerPaymentId, { status: "REFUNDED" });
      return { status: "REFUNDED" };
    },
  };
}
