import "server-only";
import { createFakeProvider } from "./fake";
import type { PaymentProvider } from "./types";

// The single door to payments (rule 4). Everything outside src/lib/payments/ imports from here only.
export type * from "./types";

export function resolvePaymentProviderName(env: {
  PAYMENT_PROVIDER?: string;
  VERCEL_ENV?: string;
}): string {
  const name = env.PAYMENT_PROVIDER ?? "fake";
  if (name === "fake" && env.VERCEL_ENV === "production") {
    throw new Error(
      "The fake payment provider is not allowed in production. Set PAYMENT_PROVIDER.",
    );
  }
  return name;
}

let provider: PaymentProvider | undefined;

export function getPaymentProvider(): PaymentProvider {
  if (provider) return provider;
  const name = resolvePaymentProviderName({
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    VERCEL_ENV: process.env.VERCEL_ENV,
  });
  switch (name) {
    case "fake":
      provider = createFakeProvider();
      return provider;
    default:
      // Paymob is added at position 05.
      throw new Error(`Unknown PAYMENT_PROVIDER "${name}".`);
  }
}
