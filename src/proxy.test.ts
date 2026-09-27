import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Simulates Supabase refreshing an expired session: the new token lands on the request cookies.
vi.mock("@/lib/supabase/proxy", () => ({
  refreshSession: vi.fn(async (request: NextRequest) => {
    request.cookies.set("sb-auth-token", "fresh");
    return [{ name: "sb-auth-token", value: "fresh", options: { path: "/", httpOnly: true } }];
  }),
}));

async function loadProxy() {
  vi.resetModules();
  return (await import("./proxy")).proxy;
}

describe("proxy: locale routing + session refresh", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  });

  it("forwards the refreshed cookie to server components in the same request", async () => {
    const proxy = await loadProxy();
    const request = new NextRequest("http://localhost/ar", {
      headers: { cookie: "sb-auth-token=stale" },
    });
    const response = await proxy(request);
    // Next passes overridden request cookies downstream via this header.
    expect(response.headers.get("x-middleware-request-cookie")).toContain("sb-auth-token=fresh");
    expect(response.headers.get("x-middleware-request-cookie")).not.toContain("stale");
  });

  it("sends the refreshed cookie to the browser", async () => {
    const proxy = await loadProxy();
    const response = await proxy(new NextRequest("http://localhost/"));
    expect(response.cookies.get("sb-auth-token")?.value).toBe("fresh");
  });

  it("still routes locales when Supabase isn't configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const proxy = await loadProxy();
    const response = await proxy(new NextRequest("http://localhost/ar"));
    expect(response.cookies.get("sb-auth-token")).toBeUndefined();
    expect(response.status).toBeLessThan(400);
  });
});
