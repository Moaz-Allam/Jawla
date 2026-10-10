import { describe, expect, it, vi } from "vitest";
import { allowedHostnames, turnstileSiteKey, verifyTurnstile } from "./turnstile";

// Spec 0004 AC-11: the server checks every Reserve Now token with siteverify and refuses anything it
// cannot verify. AC-35: a deployment without the secret key throws.

const production = {
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "jawla-coral.vercel.app",
  TURNSTILE_SECRET_KEY: "0x-real-secret",
};
const preview = {
  VERCEL_ENV: "preview",
  VERCEL_BRANCH_URL: "jawla-git-pos-04.vercel.app",
  VERCEL_PROJECT_PRODUCTION_URL: "jawla-coral.vercel.app",
  TURNSTILE_SECRET_KEY: "0x-real-secret",
};

function answer(body: unknown, ok = true) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 }));
}

const real = { success: true, action: "reserve", hostname: "jawla-coral.vercel.app" };
const input = { token: "token-from-widget", remoteIp: "203.0.113.7" };

describe("verifyTurnstile", () => {
  it("accepts a real success for our action and hostname", async () => {
    const fetch = answer(real);
    expect(await verifyTurnstile(input, { fetch, env: production })).toBe(true);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("secret")).toBe("0x-real-secret");
    expect(body.get("response")).toBe("token-from-widget");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("accepts the preview's own branch hostname", async () => {
    const fetch = answer({ ...real, hostname: "jawla-git-pos-04.vercel.app" });
    expect(await verifyTurnstile(input, { fetch, env: preview })).toBe(true);
  });

  it("refuses a failed check", async () => {
    const fetch = answer({ success: false, "error-codes": ["invalid-input-response"] });
    expect(await verifyTurnstile(input, { fetch, env: production })).toBe(false);
  });

  it("refuses another action or another site's hostname", async () => {
    expect(
      await verifyTurnstile(input, {
        fetch: answer({ ...real, action: "login" }),
        env: production,
      }),
    ).toBe(false);
    expect(
      await verifyTurnstile(input, {
        fetch: answer({ ...real, hostname: "evil.example" }),
        env: production,
      }),
    ).toBe(false);
  });

  it("refuses when Cloudflare cannot be reached or answers badly (fail closed)", async () => {
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await verifyTurnstile(input, { fetch: down, env: production })).toBe(false);
    expect(await verifyTurnstile(input, { fetch: answer(real, false), env: production })).toBe(
      false,
    );
    const notJson = vi.fn(async () => new Response("<html>", { status: 200 }));
    expect(await verifyTurnstile(input, { fetch: notJson, env: production })).toBe(false);
  });

  it("refuses a missing or oversized token without calling Cloudflare", async () => {
    const fetch = answer(real);
    expect(await verifyTurnstile({ ...input, token: "" }, { fetch, env: production })).toBe(false);
    expect(
      await verifyTurnstile({ ...input, token: "x".repeat(2049) }, { fetch, env: production }),
    ).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("accepts a test key result only off deployments", async () => {
    const testResult = {
      success: true,
      hostname: "example.com",
      metadata: { result_with_testing_key: true },
    };
    expect(await verifyTurnstile(input, { fetch: answer(testResult), env: {} })).toBe(true);
    expect(await verifyTurnstile(input, { fetch: answer(testResult), env: production })).toBe(
      false,
    );
  });

  it("uses Cloudflare's always passing test secret locally", async () => {
    const fetch = answer(real);
    await verifyTurnstile(input, { fetch, env: {} });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URLSearchParams(init.body as URLSearchParams).get("secret")).toBe(
      "1x0000000000000000000000000000000AA",
    );
  });

  it("throws on a deployment without the secret key", async () => {
    await expect(
      verifyTurnstile(input, { fetch: answer(real), env: { VERCEL_ENV: "production" } }),
    ).rejects.toThrow(/TURNSTILE_SECRET_KEY/);
  });
});

describe("allowedHostnames", () => {
  it("is localhost locally and the deployment's own hosts otherwise", () => {
    expect([...allowedHostnames({})]).toEqual(["localhost", "127.0.0.1"]);
    expect([...allowedHostnames(production)]).toEqual(["jawla-coral.vercel.app"]);
    expect([...allowedHostnames(preview)].sort()).toEqual([
      "jawla-coral.vercel.app",
      "jawla-git-pos-04.vercel.app",
    ]);
  });
});

describe("turnstileSiteKey", () => {
  it("uses the configured key, the test key locally, and nothing on a bare deployment", () => {
    expect(turnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x-site" })).toBe("0x-site");
    expect(turnstileSiteKey({})).toBe("1x00000000000000000000AA");
    expect(turnstileSiteKey({ VERCEL_ENV: "production" })).toBeNull();
  });
});
