import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Proves the rule-4 lint rules in eslint.config.mjs fire (spec 0001, AC-6).
const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "fatal");
}

describe("single-door lint rules (rule 4)", () => {
  it("blocks reading the Supabase secret key outside admin.ts", async () => {
    const code = "export const k = process.env.SUPABASE_SECRET_KEY;\n";
    expect(await ruleIds(code, "src/app/leak.ts")).toContain("no-restricted-syntax");
    expect(await ruleIds(code, "src/lib/supabase/admin.ts")).not.toContain("no-restricted-syntax");
  });

  it("blocks the legacy service-role key name too", async () => {
    const code = "export const k = process.env.SUPABASE_SERVICE_ROLE_KEY;\n";
    expect(await ruleIds(code, "src/lib/bookings/x.ts")).toContain("no-restricted-syntax");
  });

  it("blocks importing payment internals instead of the door", async () => {
    const internal =
      'import { createFakeProvider } from "@/lib/payments/fake";\nvoid createFakeProvider;\n';
    const door = 'import { getPaymentProvider } from "@/lib/payments";\nvoid getPaymentProvider;\n';
    expect(await ruleIds(internal, "src/app/checkout.ts")).toContain("no-restricted-imports");
    expect(await ruleIds(door, "src/app/checkout.ts")).not.toContain("no-restricted-imports");
  });

  it("blocks creating Supabase clients outside src/lib/supabase", async () => {
    const code = 'import { createClient } from "@supabase/supabase-js";\nvoid createClient;\n';
    expect(await ruleIds(code, "src/app/rogue.ts")).toContain("no-restricted-imports");
  });
});
