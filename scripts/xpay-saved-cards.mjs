#!/usr/bin/env node
// `npm run xpay:saved-cards -- --env <env file> [--resume | --forget]`
// Spec 0029 AC-A8: tries, in XPay's TEST mode only, everything the saved cards feature assumes that
// XPay's docs do not say. Two runs:
//   1. The first run creates a test payment that asks XPay to keep the card, and a "setup" session,
//      prints their pages for the owner to open and pay with XPay's test card, and notes their ids
//      (no key, no card) in a small file.
//   2. `--resume` reads them back, starts a second payment for the same customer, and prints
//      what to look for on its page. `--forget` then asks XPay to forget the card.
// Prints one PASS, FAIL, or LOOK line per question and never a key. A live key is refused, always.
// Documented exception to the rule 4 lint rules, like scripts/xpay-check.mjs.

import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";

const RETURN_URL = "https://leal.world/";
const DEFAULT_FILE = ".xpay-saved-cards.local.json";

export function testKey(env) {
  const key = (env.XPAY_SECRET_KEY ?? "").trim();
  if (key.startsWith("sk_live_")) {
    throw new Error("This is a LIVE key. Use the test key (sk_test_): this check starts payments.");
  }
  if (!key.startsWith("sk_test_")) throw new Error("XPAY_SECRET_KEY must be an sk_test_ key.");
  return key;
}

export function paymentBody(customerRef, { save }) {
  return {
    mode: "payment",
    uiMode: "hosted",
    currency: "EGP",
    lineItems: [
      {
        priceData: {
          currency: "EGP",
          unitAmount: 10_000,
          productData: { name: "Saved card test" },
        },
        quantity: 1,
      },
    ],
    afterCompletion: { type: "redirect", redirect: { url: RETURN_URL } },
    paymentMethodTypes: ["card"],
    expiresAfterMinutes: 30,
    externalCustomerId: customerRef,
    // The same field the adapter sends (src/lib/payments/xpay.ts customerFields).
    ...(save ? { paymentIntentData: { setupFutureUsage: "on_session" } } : {}),
  };
}

export function setupBody(customerRef) {
  return {
    mode: "setup",
    uiMode: "hosted",
    currency: "EGP",
    afterCompletion: { type: "redirect", redirect: { url: RETURN_URL } },
    paymentMethodTypes: ["card"],
    expiresAfterMinutes: 30,
    externalCustomerId: customerRef,
  };
}

/** What XPay said, without echoing anything personal. */
export function answer({ status, body }) {
  const error = body?.error;
  return error?.code
    ? `${status} ${error.code}${error.param ? ` (${error.param})` : ""}`
    : `${status}`;
}

export function line(result, question, detail = "") {
  return `${result.padEnd(4)}  ${question}${detail ? `: ${detail}` : ""}`;
}

function client(env, fetchImpl) {
  const key = testKey(env);
  const base = (env.XPAY_API_BASE || "https://api.xpay.app").replace(/\/+$/, "");
  return async (method, path, body) => {
    const response = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method === "POST" ? { "Idempotency-Key": randomUUID() } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
}

const created = (response) => response.status === 200 || response.status === 201;

export async function start(env, fetchImpl = fetch) {
  const call = client(env, fetchImpl);
  const ref = `leal-saved-card-test-${randomUUID()}`;
  const lines = [];
  const pay = await call("POST", "/checkout/sessions", paymentBody(ref, { save: true }));
  lines.push(
    created(pay)
      ? line("PASS", "XPay takes a payment that asks to keep the card", "setupFutureUsage accepted")
      : line("FAIL", "XPay takes a payment that asks to keep the card", answer(pay)),
  );
  const setup = await call("POST", "/checkout/sessions", setupBody(ref));
  lines.push(
    created(setup)
      ? line("PASS", "XPay takes a session that only saves a card", 'mode "setup" accepted')
      : line("FAIL", "XPay takes a session that only saves a card", answer(setup)),
  );
  const urls = [pay, setup].filter(created).map((response) => response.body.url);
  if (urls.length > 0) {
    lines.push("", "Open each page and use XPay's test card 5123 4500 0000 0008, expiry 01/39:");
    lines.push(...urls.map((url) => `  ${url}`));
    lines.push("Then run this again with --resume.");
  }
  return {
    lines,
    state: { ref, session: created(pay) ? pay.body.id : null, startedAt: new Date().toISOString() },
  };
}

export async function resume(env, state, fetchImpl = fetch) {
  const call = client(env, fetchImpl);
  const lines = [];
  let methodId = null;
  if (state.session) {
    const paid = await call("GET", `/checkout/sessions/${encodeURIComponent(state.session)}`);
    const method = paid.body?.paymentIntent?.paymentMethod;
    methodId = typeof method?.id === "string" ? method.id : null;
    const { brand, last4, expMonth, expYear } = method?.card ?? {};
    lines.push(
      paid.body?.paymentStatus === "paid"
        ? line("PASS", "The first test payment is paid")
        : line("FAIL", "The first test payment is paid", String(paid.body?.paymentStatus)),
      methodId && brand && last4 && expMonth && expYear
        ? line("PASS", "XPay names the card it was paid with", `${brand} ending in ${last4}`)
        : line("FAIL", "XPay names the card it was paid with", "a field is missing"),
    );
  }
  const customer = await call("GET", `/customers/external/${encodeURIComponent(state.ref)}`);
  lines.push(
    customer.status === 200
      ? line("PASS", "XPay kept the customer")
      : line("FAIL", "XPay kept the customer", answer(customer)),
  );
  const again = await call("POST", "/checkout/sessions", paymentBody(state.ref, { save: false }));
  lines.push(
    created(again)
      ? line("LOOK", "Does this page offer the saved card? Pay with it if so", again.body.url)
      : line("FAIL", "A second payment for the same customer", answer(again)),
  );
  return { lines, methodId };
}

export async function remove(env, methodId, fetchImpl = fetch) {
  const response = await client(env, fetchImpl)(
    "POST",
    `/payment-methods/${encodeURIComponent(methodId)}/detach`,
  );
  return response.status >= 200 && response.status <= 299
    ? line("PASS", "XPay forgets the card when asked")
    : line("FAIL", "XPay forgets the card when asked", answer(response));
}

async function main() {
  const { values } = parseArgs({
    options: {
      env: { type: "string" },
      resume: { type: "boolean", default: false },
      forget: { type: "boolean", default: false },
      state: { type: "string", default: DEFAULT_FILE },
    },
  });
  if (!values.env) throw new Error("Pass --env <file> holding XPAY_SECRET_KEY=sk_test_...");
  const env = parseEnv(readFileSync(values.env, "utf8"));
  if (!values.resume && !values.forget) {
    const { lines, state } = await start(env);
    writeFileSync(values.state, JSON.stringify(state));
    console.log(lines.join("\n"));
    return;
  }
  const state = JSON.parse(readFileSync(values.state, "utf8"));
  if (values.resume) {
    const { lines, methodId } = await resume(env, state);
    writeFileSync(values.state, JSON.stringify({ ...state, methodId }));
    console.log(lines.join("\n"));
    console.log("\nLast step, after looking at that page: run this with --forget.");
    return;
  }
  if (!state.methodId) throw new Error("No card to forget: run --resume first.");
  console.log(await remove(env, state.methodId));
}

if (process.argv[1]?.endsWith("xpay-saved-cards.mjs")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Failed.");
    process.exit(1);
  });
}
