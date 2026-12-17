import { describe, expect, it } from "vitest";
import { buildWithoutDatabase } from "./env";

describe("buildWithoutDatabase", () => {
  const build = { NEXT_PHASE: "phase-production-build" };

  it("is true only for a build with no Supabase settings off Vercel (CI's build check)", () => {
    expect(buildWithoutDatabase(build)).toBe(true);
    expect(
      buildWithoutDatabase({ ...build, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" }),
    ).toBe(false);
    expect(buildWithoutDatabase({})).toBe(false);
  });

  it("is never true on Vercel, where a missing setting must fail the build", () => {
    expect(buildWithoutDatabase({ ...build, VERCEL_ENV: "production" })).toBe(false);
    expect(buildWithoutDatabase({ ...build, VERCEL_ENV: "preview" })).toBe(false);
  });
});
