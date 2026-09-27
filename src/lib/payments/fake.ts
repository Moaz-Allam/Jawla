import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { PaymentProvider, PaymentStatus } from "./types";

// Deterministic provider for tests and local dev. Callbacks are HMAC-signed like a real provider's,
// so callback-handling code is exercised the same way. Never allowed in production (see index.ts).

export const FAKE_CALLBACK_SECRET = "fake-provider-test-secret";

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

      const event = JSON.parse(body) as {
        providerPaymentId: string;
        bookingReference: string;
        status: "PENDING" | "PAID" | "FAILED";
        amountPiasters: number;
      };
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
