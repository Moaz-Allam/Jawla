import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// Proves the rule-4 lint rules in eslint.config.mjs fire (spec 0001, AC-6).
const eslint = new ESLint({ cwd: process.cwd() });

// Loading the config and its plugins takes seconds the first time; do it once, outside the tests'
// own time limit, so the first rule test never times out on a busy machine.
beforeAll(async () => {
  await eslint.lintText("export {};\n", { filePath: "src/warmup.ts" });
}, 120_000);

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

describe("provider settings stay in their door (spec 0004 security model)", () => {
  // Built from parts: the bare names are themselves guarded literals.
  it.each(["SECRET_KEY", "WEBHOOK_SECRET", "API_BASE"].map((part) => `XPAY_${part}`))(
    "%s only in src/lib/payments/",
    async (name) => {
      const dot = `export const k = process.env.${name};\n`;
      const bracket = `export const k = process.env["${name}"];\n`;
      for (const code of [dot, bracket]) {
        expect(await ruleIds(code, "src/app/api/webhooks/xpay/route.ts")).toContain(SYNTAX);
        expect(await ruleIds(code, "src/lib/email/index.ts")).toContain(SYNTAX);
        expect(await ruleIds(code, "src/lib/supabase/admin.ts")).toContain(SYNTAX);
        expect(await ruleIds(code, "src/lib/payments/xpay.ts")).not.toContain(SYNTAX);
      }
    },
  );

  it("RESEND_API_KEY only in src/lib/email/", async () => {
    const code = "export const k = process.env.RESEND_API_KEY;\n";
    expect(await ruleIds(code, "src/lib/bookings/notify.ts")).toContain(SYNTAX);
    expect(await ruleIds(code, "src/lib/payments/index.ts")).toContain(SYNTAX);
    expect(await ruleIds(code, "src/lib/email/resend.ts")).not.toContain(SYNTAX);
  });
});

describe("the AI door (spec 0038)", () => {
  // Built from parts: the bare names are themselves guarded literals.
  it.each(["TOKEN", "ACCOUNT_ID"].map((part) => `WORKERS_AI_${part}`))(
    "%s only in src/lib/ai/",
    async (name) => {
      const code = `export const k = process.env.${name};\n`;
      for (const file of [
        "src/lib/trips/helper/actions.ts",
        "src/lib/payments/index.ts",
        "src/lib/email/index.ts",
        "src/lib/supabase/admin.ts",
        "src/lib/storage/r2.ts",
        "src/lib/seo/indexnow.ts",
        "scripts/e2e.mjs",
      ]) {
        expect(await ruleIds(code, file), file).toContain(SYNTAX);
      }
      expect(await ruleIds(code, "src/lib/ai/index.ts")).not.toContain(SYNTAX);
    },
  );

  it("keeps its internals inside, and the other doors' keys out", async () => {
    const inside = 'import { askFake } from "@/lib/ai/fake";\nvoid askFake;\n';
    expect(await ruleIds(inside, "src/lib/trips/helper/actions.ts")).toContain(IMPORTS);
    const other = "export const k = process.env.RESEND_API_KEY;\n";
    expect(await ruleIds(other, "src/lib/ai/index.ts")).toContain(SYNTAX);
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
