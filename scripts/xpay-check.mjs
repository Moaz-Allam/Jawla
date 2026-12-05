#!/usr/bin/env node
// `npm run xpay:check -- --env <env file> [--origin https://leal.world] [--live]`
// Spec 0015 AC-6: the owner's read only check of the XPay account behind a key. Reads
// XPAY_SECRET_KEY, XPAY_WEBHOOK_SECRET, XPAY_API_BASE, and PAYMENT_PROVIDER from the given file,
// calls GET /account and GET /webhook-endpoints, and prints one PASS or FAIL line per check. It never
// prints a key or a secret. Exits 1 when a check fails.
// Documented exception to the rule 4 lint rules (like admin:create): plain Node cannot load the
// server-only payments door, and it reads the keys only from the file the owner passes.

import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";

/** The events the webhook route acts on (src/lib/payments/events.ts). */
export const REQUIRED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "refund.created",
  "refund.failed",
];

/** The methods the adapter asks for (src/lib/payments/xpay.ts PAYMENT_METHODS). */
export const REQUIRED_METHODS = ["card", "valu"];

const pass = (name, detail = "") => ({ ok: true, name, detail });
const failed = (name, detail) => ({ ok: false, name, detail });

/**
 * Checks of the env file alone. Never echoes a value. `live`: gate G3, a live key is expected (and a
 * test key fails); without it a live key fails, so nobody checks a live key by accident.
 */
export function checkSettings(env, live = false) {
  const key = env.XPAY_SECRET_KEY ?? "";
  const mode = key.startsWith("sk_test_") ? "test" : key.startsWith("sk_live_") ? "live" : null;
  const results = [
    env.PAYMENT_PROVIDER === "xpay"
      ? pass("PAYMENT_PROVIDER is xpay")
      : failed("PAYMENT_PROVIDER is xpay", "set PAYMENT_PROVIDER=xpay (Vercel too)"),
    mode
      ? pass("XPAY_SECRET_KEY is a secret key", `${mode} mode`)
      : failed(
          "XPAY_SECRET_KEY is a secret key",
          "it must start with sk_test_ (or sk_live_ after G3)",
        ),
    (env.XPAY_WEBHOOK_SECRET ?? "").startsWith("whsec_")
      ? pass("XPAY_WEBHOOK_SECRET is a signing secret")
      : failed("XPAY_WEBHOOK_SECRET is a signing secret", "it must start with whsec_"),
  ];
  if (!live && mode === "live") {
    results.push(failed("Test mode before gate G3", "this is a live key; pass --live at G3"));
  }
  if (live && mode === "test") {
    results.push(failed("Live key for gate G3", "--live was passed but this is a test key"));
  }
  // A badly copied key, described without echoing it: spaces, quotes, the dashboard's masked form.
  const problems = [];
  if (/\s/.test(key)) problems.push("contains a space or line break");
  if (/["'`]/.test(key)) problems.push("contains a quote mark");
  if (/[•*…]|\.\.\./.test(key))
    problems.push("looks like the masked key shown in the list, not the full key");
  if (/[^A-Za-z0-9_]/.test(key.replace(/[\s"'`•*….]/g, "")))
    problems.push("contains unexpected characters");
  if (problems.length > 0) {
    results.push(failed("XPAY_SECRET_KEY copied whole", `the key ${problems.join("; ")}`));
  } else if (mode) {
    results.push(pass("XPAY_SECRET_KEY copied whole", `${key.length} characters`));
  }
  return { results, key, mode };
}

/** Checks of GET /account. */
export function checkAccount(status, body, mode, live = false) {
  if (status !== 200) {
    const code = body?.error?.code ? ` (${body.error.code})` : "";
    return [failed("XPay accepts the key", `GET /account answered ${status}${code}`)];
  }
  const results = [
    pass("XPay accepts the key", body.displayName ? `account "${body.displayName}"` : ""),
  ];
  const keyMode = body.apiKey?.mode;
  results.push(
    body.apiKey?.type === "SECRET" && keyMode === mode
      ? pass("Key type and mode", `${body.apiKey.type}, ${keyMode}`)
      : failed("Key type and mode", `XPay says ${body.apiKey?.type ?? "?"}, ${keyMode ?? "?"}`),
  );
  if (live) {
    results.push(
      body.livePaymentsEnabled === true
        ? pass("Account approved for live payments")
        : failed(
            "Account approved for live payments",
            "XPay has not activated live payments (KYC)",
          ),
    );
  }
  const egp = (body.supportedCurrencies ?? []).find((c) => c.code === "EGP");
  const methods = egp?.paymentMethodTypes ?? [];
  const missing = REQUIRED_METHODS.filter((m) => !methods.includes(m));
  results.push(
    egp && missing.length === 0
      ? pass("EGP with card and ValU", `enabled: ${methods.join(", ")}`)
      : failed(
          "EGP with card and ValU",
          egp
            ? `missing ${missing.join(", ")} (Settings → Payment methods); enabled: ${methods.join(", ") || "none"}`
            : "EGP cannot be charged on this account",
        ),
  );
  return results;
}

/** Checks of GET /webhook-endpoints. */
export function checkWebhooks(status, body, mode, origin) {
  const name = "Webhook endpoint";
  if (status !== 200) return [failed(name, `GET /webhook-endpoints answered ${status}`)];
  const url = `${origin}/api/webhooks/xpay`;
  const endpoints = Array.isArray(body?.data) ? body.data : [];
  const matching = endpoints.filter((e) => e.url === url && e.livemode === (mode === "live"));
  if (matching.length === 0) {
    const urls = endpoints.map((e) => e.url).join(", ") || "none";
    return [failed(name, `no ${mode} endpoint for ${url} (found: ${urls})`)];
  }
  const enabled = matching.filter((e) => e.status === "enabled");
  if (enabled.length === 0) return [failed(name, `${url} exists but is disabled`)];
  const results = [pass(name, `${url}, enabled`)];
  if (enabled.length > 1) {
    results.push(
      failed(
        "One endpoint only",
        `${enabled.length} enabled endpoints for ${url}; each has its own secret, keep one`,
      ),
    );
  }
  const events = enabled[0].enabledEvents ?? [];
  const missingEvents = events.includes("*")
    ? []
    : REQUIRED_EVENTS.filter((e) => !events.includes(e));
  results.push(
    missingEvents.length === 0
      ? pass("Webhook events", events.includes("*") ? "all events" : "all 7 subscribed")
      : failed("Webhook events", `missing: ${missingEvents.join(", ")}`),
  );
  return results;
}

async function getJson(fetchImpl, apiBase, key, path) {
  const response = await fetchImpl(`${apiBase}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

/** Runs every check. Returns the result lines. */
export async function runChecks(env, origin, fetchImpl = fetch, live = false) {
  const { results, key, mode } = checkSettings(env, live);
  if (!mode) return results;
  const apiBase = (env.XPAY_API_BASE || "https://api.xpay.app").replace(/\/+$/, "");
  try {
    const account = await getJson(fetchImpl, apiBase, key, "/account");
    results.push(...checkAccount(account.status, account.body, mode, live));
    if (account.status === 200) {
      const hooks = await getJson(fetchImpl, apiBase, key, "/webhook-endpoints");
      results.push(...checkWebhooks(hooks.status, hooks.body, mode, origin));
    }
  } catch (error) {
    results.push(failed("XPay reachable", error instanceof Error ? error.name : "unknown error"));
  }
  return results;
}

async function main() {
  const { values } = parseArgs({
    options: {
      env: { type: "string" },
      origin: { type: "string", default: "https://leal.world" },
      live: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (!values.env) {
    console.error("Pass --env <env file>.");
    process.exit(2);
  }
  const origin = values.origin.replace(/\/+$/, "");
  const env = parseEnv(readFileSync(values.env, "utf8"));
  const results = await runChecks(env, origin, fetch, values.live);
  for (const r of results)
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `: ${r.detail}` : ""}`);
  const failures = results.filter((r) => !r.ok).length;
  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exitCode = failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  await main();
}
