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
    const response = await proxy(
      new NextRequest("http://localhost/", { headers: { cookie: "sb-auth-token=stale" } }),
    );
    expect(response.cookies.get("sb-auth-token")?.value).toBe("fresh");
  });

  it("skips the session work when the request has no Supabase cookie", async () => {
    const proxy = await loadProxy();
    const { refreshSession } = await import("@/lib/supabase/proxy");
    vi.mocked(refreshSession).mockClear();
    const response = await proxy(
      new NextRequest("http://localhost/", { headers: { cookie: "leal_currency=USD" } }),
    );
    expect(refreshSession).not.toHaveBeenCalled();
    expect(response.cookies.get("sb-auth-token")).toBeUndefined();
    expect(response.status).toBeLessThan(400);
  });

  it("still routes locales when Supabase isn't configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const proxy = await loadProxy();
    const response = await proxy(new NextRequest("http://localhost/ar"));
    expect(response.cookies.get("sb-auth-token")).toBeUndefined();
    expect(response.status).toBeLessThan(400);
  });
});

describe("proxy: the admin area is English only (spec 0002 AC-14)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  });

  it("redirects /ar/admin pages to their English path, keeping the query", async () => {
    const proxy = await loadProxy();
    const response = await proxy(
      new NextRequest("http://localhost/ar/admin/audit?page=2", {
        headers: { cookie: "sb-auth-token=stale" },
      }),
    );
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/admin/audit");
    expect(new URL(response.headers.get("location")!).search).toBe("?page=2");
    expect(response.cookies.get("sb-auth-token")?.value).toBe("fresh");
  });

  it("never sends /admin to Arabic, whatever the cookie or browser language", async () => {
    const proxy = await loadProxy();
    const response = await proxy(
      new NextRequest("http://localhost/admin", {
        headers: { cookie: "NEXT_LOCALE=ar", "accept-language": "ar" },
      }),
    );
    expect(response.headers.get("location")).toBeNull();
    expect(response.status).toBeLessThan(300);
  });

  it("leaves other Arabic pages alone", async () => {
    const proxy = await loadProxy();
    const response = await proxy(new NextRequest("http://localhost/ar/portal"));
    expect(response.headers.get("location")).toBeNull();
  });
});
