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
  // The fake's signing secret is public, so any deployed environment could be sent forged "PAID"
  // callbacks. Local machines and CI only; previews use the provider's sandbox.
  if (name === "fake" && (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview")) {
    throw new Error(
      `The fake payment provider is not allowed on ${env.VERCEL_ENV} deployments. Set PAYMENT_PROVIDER.`,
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
      // XPay is added at position 05 (owner decision 2026-10-09).
      throw new Error(`Unknown PAYMENT_PROVIDER "${name}".`);
  }
}
