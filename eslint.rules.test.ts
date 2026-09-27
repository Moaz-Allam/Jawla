import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Proves the rule-4 lint rules in eslint.config.mjs fire (spec 0001, AC-6).
const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "fatal");
}

const SYNTAX = "no-restricted-syntax";
const IMPORTS = "no-restricted-imports";

describe("secret key: only src/lib/supabase/admin.ts may read it", () => {
  it.each([
    ["dot access", "export const k = process.env.SUPABASE_SECRET_KEY;\n"],
    ["bracket access", 'export const k = process.env["SUPABASE_SECRET_KEY"];\n'],
    ["template access", "export const k = process.env[`SUPABASE_SECRET_KEY`];\n"],
    [
      "destructuring",
      "const { SUPABASE_SECRET_KEY } = process.env;\nexport const k = SUPABASE_SECRET_KEY;\n",
    ],
    ["legacy name", "export const k = process.env.SUPABASE_SERVICE_ROLE_KEY;\n"],
  ])("blocks %s outside admin.ts", async (_label, code) => {
    expect(await ruleIds(code, "src/app/leak.ts")).toContain(SYNTAX);
    expect(await ruleIds(code, "src/lib/supabase/server.ts")).toContain(SYNTAX);
    expect(await ruleIds(code, "src/lib/payments/index.ts")).toContain(SYNTAX);
  });

  it("allows it in admin.ts", async () => {
    const code = "export const k = process.env.SUPABASE_SECRET_KEY;\n";
    expect(await ruleIds(code, "src/lib/supabase/admin.ts")).not.toContain(SYNTAX);
  });
});

describe("payment and email doors", () => {
  it.each([
    ["alias import", 'import { x } from "@/lib/payments/fake";\nvoid x;\n'],
    ["relative import", 'import { x } from "../payments/fake";\nvoid x;\n'],
    ["email internals", 'import { x } from "@/lib/email/resend";\nvoid x;\n'],
  ])("blocks %s", async (_label, code) => {
    expect(await ruleIds(code, "src/lib/bookings/x.ts")).toContain(IMPORTS);
  });

  it("blocks dynamic import of internals", async () => {
    const code = 'export const load = () => import("@/lib/payments/fake");\n';
    expect(await ruleIds(code, "src/app/checkout.ts")).toContain(SYNTAX);
  });

  it("blocks src/lib/supabase from reaching into other doors", async () => {
    const code = 'import { x } from "@/lib/payments/fake";\nvoid x;\n';
    expect(await ruleIds(code, "src/lib/supabase/server.ts")).toContain(IMPORTS);
  });

  it("allows the doors themselves and internals inside a door", async () => {
    const door = 'import { getPaymentProvider } from "@/lib/payments";\nvoid getPaymentProvider;\n';
    expect(await ruleIds(door, "src/app/checkout.ts")).not.toContain(IMPORTS);
    const inside = 'import { createFakeProvider } from "./fake";\nvoid createFakeProvider;\n';
    expect(await ruleIds(inside, "src/lib/payments/index.ts")).not.toContain(IMPORTS);
  });
});

describe("Supabase clients", () => {
  it("blocks createClient outside src/lib/supabase", async () => {
    const code = 'import { createClient } from "@supabase/supabase-js";\nvoid createClient;\n';
    expect(await ruleIds(code, "src/app/rogue.ts")).toContain(IMPORTS);
    expect(await ruleIds(code, "src/lib/supabase/admin.ts")).not.toContain(IMPORTS);
  });
});
