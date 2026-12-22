import "server-only";
import { appOrigin, deployEnv, isDeployment } from "@/lib/site";
import { createFakeProvider, FAKE_ACTIONS, type FakeAction, type FakeConsole } from "./fake";
import type { PaymentProvider, ProviderName } from "./types";
import { createXpayProvider, readXpayConfig } from "./xpay";

// The single door to payments (rule 4). Everything outside src/lib/payments/ imports from here only.
export type * from "./types";
export { PaymentProviderError } from "./errors";
export { FAKE_ACTIONS, type FakeAction };

type Env = Record<string, string | undefined>;

export function resolvePaymentProviderName(env: Env): ProviderName {
  // A production build must name its provider: the fake is a default for development and tests
  // only, and VERCEL_ENV alone does not cover every host (review 2026-10-11).
  if (!env.PAYMENT_PROVIDER && env.NODE_ENV === "production") {
    throw new Error("Set PAYMENT_PROVIDER (xpay on deployments, fake only for local test builds).");
  }
  const name = env.PAYMENT_PROVIDER || "fake";
  // The fake's signing secret is public, so any deployed environment could be sent forged "paid"
  // events. Local machines and CI only; deployments use XPay (test mode until G3, AC-35).
  if (name === "fake" && isDeployment(env)) {
    throw new Error(
      `The fake payment provider is not allowed on ${deployEnv(env) ?? "production"} deployments. Set PAYMENT_PROVIDER=xpay.`,
    );
  }
  if (name !== "fake" && name !== "xpay") throw new Error(`Unknown PAYMENT_PROVIDER "${name}".`);
  return name;
}

let provider: PaymentProvider | undefined;
let fakeConsole: FakeConsole | null = null;

/** Built on first use; throws when the provider's settings are missing (fail closed, AC-35). */
export function getPaymentProvider(): PaymentProvider {
  if (provider) return provider;
  const name = resolvePaymentProviderName(process.env);
  if (name === "xpay") {
    provider = createXpayProvider(readXpayConfig(process.env));
  } else {
    const fake = createFakeProvider({ origin: () => appOrigin() });
    fakeConsole = fake.console;
    provider = fake;
  }
  return provider;
}

/** The fake provider's hosted page controls, or null whenever the fake is not the active provider. */
export function getFakeCheckoutConsole(): FakeConsole | null {
  if (isDeployment()) return null;
  if (resolvePaymentProviderName(process.env) !== "fake") return null;
  getPaymentProvider();
  return fakeConsole;
}
