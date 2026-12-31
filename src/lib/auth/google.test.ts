import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  exchangeGoogleCode,
  googleAuthorizeUrl,
  googleSignInEnabled,
  newGoogleFlow,
  openGoogleFlow,
  sealGoogleFlow,
  stateMatches,
  verifiedGoogleEmail,
} = await import("./google");

const SECRET = "a-test-hmac-secret-that-is-long-enough-1234";
const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "client-123.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "test-secret",
  LOCAL_APP_ORIGIN: "http://127.0.0.1:3100",
  NODE_ENV: "test",
};
const NOW = Date.UTC(2026, 11, 31, 12, 0, 0);

function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part(claims)}.signature`;
}

function goodClaims(nonce: string) {
  return {
    iss: "https://accounts.google.com",
    aud: ENV.GOOGLE_OAUTH_CLIENT_ID,
    exp: NOW / 1000 + 300,
    nonce,
    email: "Mona@Example.com",
    email_verified: true,
  };
}

describe("googleSignInEnabled", () => {
  it("needs both settings", () => {
    expect(googleSignInEnabled(ENV)).toBe(true);
    expect(googleSignInEnabled({ ...ENV, GOOGLE_OAUTH_CLIENT_SECRET: " " })).toBe(false);
    expect(googleSignInEnabled({})).toBe(false);
  });
});

describe("the flow cookie", () => {
  it("opens what it sealed, and nothing changed, expired, or signed with another secret", () => {
    const flow = newGoogleFlow("ar", "/ar/bookings", NOW);
    const sealed = sealGoogleFlow(flow, SECRET);
    expect(openGoogleFlow(sealed, SECRET, NOW)).toEqual(flow);
    expect(openGoogleFlow(sealed, `${SECRET}x`, NOW)).toBeNull();
    expect(openGoogleFlow(sealed, SECRET, NOW + 601_000)).toBeNull();
    const [payload, mac] = sealed.split(".");
    const forged = Buffer.from(JSON.stringify({ ...flow, next: "https://evil.example" })).toString(
      "base64url",
    );
    expect(openGoogleFlow(`${forged}.${mac}`, SECRET, NOW)).toBeNull();
    expect(openGoogleFlow(`${payload}`, SECRET, NOW)).toBeNull();
    expect(openGoogleFlow(undefined, SECRET, NOW)).toBeNull();
  });

  it("matches the state only exactly", () => {
    const flow = newGoogleFlow("en", "/bookings", NOW);
    expect(stateMatches(flow, flow.state)).toBe(true);
    expect(stateMatches(flow, `${flow.state}x`)).toBe(false);
    expect(stateMatches(flow, null)).toBe(false);
  });
});

describe("googleAuthorizeUrl", () => {
  it("asks Google for the email only, with PKCE, state, nonce, and our callback", () => {
    const flow = newGoogleFlow("en", "/bookings", NOW);
    const url = new URL(googleAuthorizeUrl(flow, ENV));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe(ENV.GOOGLE_OAUTH_CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://127.0.0.1:3100/api/auth/google/callback",
    );
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("state")).toBe(flow.state);
    expect(url.searchParams.get("nonce")).toBe(flow.nonce);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).not.toBe(flow.verifier);
    expect(url.toString()).not.toContain(ENV.GOOGLE_OAUTH_CLIENT_SECRET);
  });
});

describe("verifiedGoogleEmail", () => {
  const expected = { clientId: ENV.GOOGLE_OAUTH_CLIENT_ID, nonce: "n1" };

  it("returns the lowercased email when every check holds", () => {
    expect(verifiedGoogleEmail(goodClaims("n1"), expected, NOW)).toBe("mona@example.com");
  });

  it.each([
    ["another issuer", { iss: "https://evil.example" }],
    ["another audience", { aud: "someone-else" }],
    ["expired", { exp: NOW / 1000 - 1 }],
    ["another nonce", { nonce: "n2" }],
    ["an unverified email", { email_verified: false }],
    ["no email", { email: "" }],
    ["two audiences without azp", { aud: [ENV.GOOGLE_OAUTH_CLIENT_ID, "other"] }],
  ])("refuses %s", (_label, change) => {
    expect(verifiedGoogleEmail({ ...goodClaims("n1"), ...change }, expected, NOW)).toBeNull();
  });
});

describe("exchangeGoogleCode", () => {
  it("sends the code, secret, and verifier to Google and reads the email", async () => {
    vi.useFakeTimers({ now: NOW });
    const flow = newGoogleFlow("en", "/bookings", NOW);
    const fetcher = vi.fn(async () =>
      Response.json({ id_token: idToken(goodClaims(flow.nonce)) }),
    ) as unknown as typeof fetch;
    expect(await exchangeGoogleCode("code-1", flow, ENV, fetcher)).toBe("mona@example.com");
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("code")).toBe("code-1");
    expect(body.get("code_verifier")).toBe(flow.verifier);
    expect(body.get("client_secret")).toBe(ENV.GOOGLE_OAUTH_CLIENT_SECRET);
    vi.useRealTimers();
  });

  it("returns null when Google refuses or the token does not check out", async () => {
    vi.useFakeTimers({ now: NOW });
    const flow = newGoogleFlow("en", "/bookings", NOW);
    const refused = vi.fn(
      async () => new Response("{}", { status: 400 }),
    ) as unknown as typeof fetch;
    expect(await exchangeGoogleCode("code-1", flow, ENV, refused)).toBeNull();
    const wrong = vi.fn(async () =>
      Response.json({ id_token: idToken(goodClaims("another")) }),
    ) as unknown as typeof fetch;
    expect(await exchangeGoogleCode("code-1", flow, ENV, wrong)).toBeNull();
    vi.useRealTimers();
  });
});
