import { describe, expect, it } from "vitest";
// @ts-expect-error plain Node script without type declarations
import { parseCli, resetTwoStep } from "./admin-reset-two-step.mjs";

// Spec 0011 AC-8: the owner reset script. Its target checks are admin:create's (tested there); here
// the command line, the refusals, and the order: factors, then sessions, then the audit entry.

type Call = string;

function fakeSupabase(opts: {
  staff?: { user_id: string; role: string } | null;
  factors?: { id: string }[];
  failAt?: Call;
}) {
  const calls: Call[] = [];
  const args: Record<string, unknown> = {};
  const result = (name: Call, data: unknown) => {
    calls.push(name);
    return opts.failAt === name
      ? { data: null, error: { code: "boom", message: "boom" } }
      : { data, error: null };
  };
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => result("lookup", opts.staff ?? null),
        }),
      }),
    }),
    auth: {
      admin: {
        mfa: {
          listFactors: async () => result("listFactors", { factors: opts.factors ?? [] }),
          deleteFactor: async ({ id }: { id: string }) => result(`deleteFactor:${id}`, null),
        },
      },
    },
    schema: () => ({
      rpc: async (name: string, params: unknown) => {
        args[name] = params;
        return result(name, name === "end_user_sessions" ? 2 : null);
      },
    }),
  };
  return { client, calls, args };
}

const admin = { user_id: "u1", role: "admin" };

describe("admin:reset-two-step command line", () => {
  it("requires --env and a valid --email", () => {
    expect(() => parseCli(["--email", "a@b.co"])).toThrow(/--env/);
    expect(() => parseCli(["--env", "f", "--email", "nope"])).toThrow(/valid --email/);
    expect(() => parseCli(["--env", "f", "--email", "a@b.co", "--name", "x"])).toThrow();
    expect(parseCli(["--env", "f", "--email", " Owner@Example.COM ", "--production"])).toEqual({
      envFile: "f",
      email: "owner@example.com",
      production: true,
    });
  });
});

describe("resetTwoStep", () => {
  it("refuses an unknown email before touching anything", async () => {
    const unknown = fakeSupabase({ staff: null });
    await expect(resetTwoStep(unknown.client, "x@y.co")).rejects.toMatchObject({
      code: "not_found",
    });
    expect(unknown.calls).toEqual(["lookup"]);
  });

  it("resets an agency login too (spec 0023 AC-7)", async () => {
    const agency = fakeSupabase({
      staff: { user_id: "b1", role: "agency" },
      factors: [{ id: "f1" }],
    });
    await expect(resetTwoStep(agency.client, "x@y.co")).resolves.toMatchObject({
      userId: "b1",
      factors: 1,
    });
    expect(agency.calls[0]).toBe("lookup");
  });

  it("deletes every factor, ends the sessions, then writes the audit entry", async () => {
    const run = fakeSupabase({ staff: admin, factors: [{ id: "f1" }, { id: "f2" }] });
    const lines: string[] = [];
    await expect(resetTwoStep(run.client, "a@b.co", (l: string) => lines.push(l))).resolves.toEqual(
      { userId: "u1", factors: 2, sessions: 2 },
    );
    expect(run.calls).toEqual([
      "lookup",
      "listFactors",
      "deleteFactor:f1",
      "deleteFactor:f2",
      "end_user_sessions",
      "record_two_step_reset",
    ]);
    expect(lines).toHaveLength(3);
    // The audit entry records what this run removed.
    expect(run.args.record_two_step_reset).toEqual({
      p_user_id: "u1",
      p_factors_removed: 2,
      p_sessions_ended: 2,
    });
  });

  it("stops at the failing step and never audits early", async () => {
    for (const failAt of [
      "listFactors",
      "deleteFactor:f1",
      "end_user_sessions",
      "record_two_step_reset",
    ]) {
      const run = fakeSupabase({ staff: admin, factors: [{ id: "f1" }], failAt });
      await expect(resetTwoStep(run.client, "a@b.co")).rejects.toMatchObject({
        code: "step_failed",
      });
      if (failAt !== "record_two_step_reset") {
        expect(run.calls).not.toContain("record_two_step_reset");
      }
      expect(run.calls.at(-1)).toBe(failAt);
    }
  });
});
