import { describe, expect, it } from "vitest";
// @ts-expect-error plain Node script without type declarations
import { checkTarget, CliError, parseCli } from "./admin-create.mjs";

describe("admin:create (spec 0002 AC-15)", () => {
  it("requires --env, a valid --email, and --name", () => {
    expect(() => parseCli(["--email", "a@b.co", "--name", "A"])).toThrow(CliError);
    expect(() => parseCli(["--env", "x", "--email", "nope", "--name", "A"])).toThrow(
      /valid --email/,
    );
    expect(() => parseCli(["--env", "x", "--email", "a@b.co"])).toThrow(/--name/);
    expect(parseCli(["--env", "f", "--email", " Owner@Example.COM ", "--name", " Owner "])).toEqual(
      { envFile: "f", email: "owner@example.com", name: "Owner", production: false },
    );
  });

  it("runs against a local Supabase without confirmation", () => {
    expect(checkTarget("http://127.0.0.1:55321", false)).toEqual({
      host: "127.0.0.1:55321",
      local: true,
    });
  });

  it("refuses a cloud project unless --production is passed", () => {
    expect(() => checkTarget("https://abcd.supabase.co", false)).toThrow(/--production/);
    try {
      checkTarget("https://abcd.supabase.co", false);
    } catch (error) {
      expect((error as { code: string }).code).toBe("production_not_confirmed");
    }
    expect(checkTarget("https://abcd.supabase.co", true)).toEqual({
      host: "abcd.supabase.co",
      local: false,
    });
  });
});
