import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./headers";

// G1 review 2026-10-11: a full Content Security Policy and the basic hardening headers.

const supabaseUrl = "https://ulfnkgkmlmegqrciciqe.supabase.co";

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name ?? "", sources.join(" ")];
    }),
  );
}

describe("contentSecurityPolicy", () => {
  const policy = directives(contentSecurityPolicy({ supabaseUrl, dev: false }));

  it("never allows framing, plugins, or foreign forms and base URLs", () => {
    expect(policy.get("frame-ancestors")).toBe("'none'");
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("form-action")).toBe("'self'");
    expect(policy.get("base-uri")).toBe("'self'");
  });

  it("allows scripts only from our origin, Turnstile, and Vercel's toolbar, never eval in production", () => {
    expect(policy.get("script-src")).toBe(
      "'self' 'unsafe-inline' https://challenges.cloudflare.com https://vercel.live",
    );
    const dev = contentSecurityPolicy({ supabaseUrl, dev: true });
    expect(dev).toContain("'unsafe-eval'");
    // Vercel Analytics and Speed Insights debug scripts, development only.
    expect(dev).toContain("https://va.vercel-scripts.com");
    expect(policy.get("script-src")).not.toContain("va.vercel-scripts.com");
  });

  it("lets the browser reach Supabase (sign in, uploads) and show its media", () => {
    expect(policy.get("connect-src")).toContain(supabaseUrl);
    expect(policy.get("img-src")).toContain(supabaseUrl);
    expect(policy.get("media-src")).toContain(supabaseUrl);
    expect(policy.get("frame-src")).toContain("https://challenges.cloudflare.com");
  });

  it("skips a missing or malformed Supabase URL instead of writing it", () => {
    const bare = contentSecurityPolicy({ supabaseUrl: "not a url", dev: false });
    expect(bare).not.toContain("not a url");
    expect(directives(bare).get("img-src")).toBe("'self' data: blob:");
  });
});

describe("securityHeaders", () => {
  it("adds nosniff, a permissions policy, HSTS, and keeps framing denied", () => {
    const headers = Object.fromEntries(
      securityHeaders({ supabaseUrl, dev: false }).map((h) => [h.key, h.value]),
    );
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Strict-Transport-Security"]).toBe("max-age=31536000");
  });
});
