import { describe, expect, it } from "vitest";
import { appOrigin, deployEnv, isDeployment, productionHost } from "./site";

// Spec 0004 value sourcing: links we hand out (XPay return and cancel URLs, booking links) come from
// Vercel's own host settings, never a request's Host header, and never a localhost fallback on a
// deployment (review 2026-10-11).

describe("appOrigin", () => {
  it("uses the production host in production and the branch host on previews", () => {
    expect(
      appOrigin({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "leal.world" }),
    ).toBe("https://leal.world");
    expect(
      appOrigin({
        VERCEL_ENV: "preview",
        VERCEL_BRANCH_URL: "jawla-git-pos-05.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "leal.world",
      }),
    ).toBe("https://jawla-git-pos-05.vercel.app");
  });

  it("throws on a deployment without its host instead of handing out localhost", () => {
    expect(() => appOrigin({ VERCEL_ENV: "production" })).toThrow(/VERCEL_PROJECT_PRODUCTION_URL/);
    expect(() => appOrigin({ VERCEL_ENV: "preview" })).toThrow(/VERCEL_BRANCH_URL/);
  });

  it("uses LOCAL_APP_ORIGIN off deployments, only for a local host", () => {
    expect(appOrigin({})).toBe("http://localhost:3000");
    expect(appOrigin({ LOCAL_APP_ORIGIN: "http://127.0.0.1:3100/" })).toBe("http://127.0.0.1:3100");
    expect(appOrigin({ LOCAL_APP_ORIGIN: "https://evil.example" })).toBe("http://localhost:3000");
  });

  it("ignores LOCAL_APP_ORIGIN on a deployment", () => {
    expect(
      appOrigin({
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "leal.world",
        LOCAL_APP_ORIGIN: "http://127.0.0.1:3100",
      }),
    ).toBe("https://leal.world");
  });
});

describe("isDeployment (G1 review 2026-10-11)", () => {
  it("is true on Vercel production and preview", () => {
    expect(isDeployment({ VERCEL_ENV: "production" })).toBe(true);
    expect(isDeployment({ VERCEL_ENV: "preview" })).toBe(true);
  });

  it("treats any other production build as deployed unless it says it runs locally", () => {
    expect(isDeployment({ NODE_ENV: "production" })).toBe(true);
    expect(isDeployment({ NODE_ENV: "production", LEAL_LOCAL_RUN: "1" })).toBe(false);
    expect(() => appOrigin({ NODE_ENV: "production" })).toThrow(/LEAL_LOCAL_RUN/);
  });

  it("is false for development and tests", () => {
    expect(isDeployment({ NODE_ENV: "development" })).toBe(false);
    expect(isDeployment({ NODE_ENV: "test" })).toBe(false);
    expect(isDeployment({})).toBe(false);
  });
});

// Owner 2026-12-21: the same build also runs on a plain Node host (Hostinger), which names itself
// with DEPLOY_ENV=production and SITE_HOST.
describe("a plain Node host (DEPLOY_ENV and SITE_HOST)", () => {
  const hostinger = { NODE_ENV: "production", DEPLOY_ENV: "production", SITE_HOST: "leal.world" };

  it("is a production deployment on its production host", () => {
    expect(deployEnv(hostinger)).toBe("production");
    expect(isDeployment(hostinger)).toBe(true);
    expect(appOrigin(hostinger)).toBe("https://leal.world");
    expect(productionHost(hostinger)).toBe("leal.world");
  });

  it("lets Vercel's own values win where both are set", () => {
    expect(deployEnv({ VERCEL_ENV: "preview", DEPLOY_ENV: "production" })).toBe("preview");
    expect(
      productionHost({ VERCEL_PROJECT_PRODUCTION_URL: "leal.world", SITE_HOST: "other.example" }),
    ).toBe("leal.world");
  });

  it("accepts only production and a bare host name", () => {
    expect(deployEnv({ DEPLOY_ENV: "preview" })).toBeUndefined();
    expect(productionHost({ SITE_HOST: "https://leal.world/" })).toBeUndefined();
    expect(productionHost({ SITE_HOST: "leal.world/evil" })).toBeUndefined();
    expect(productionHost({ SITE_HOST: " Leal.World " })).toBe("leal.world");
  });

  it("throws without SITE_HOST instead of handing out localhost", () => {
    expect(() => appOrigin({ NODE_ENV: "production", DEPLOY_ENV: "production" })).toThrow(
      /SITE_HOST/,
    );
  });
});
