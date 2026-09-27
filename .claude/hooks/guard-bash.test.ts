import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const hook = fileURLToPath(new URL("./guard-bash.mjs", import.meta.url));

function blocked(command: string): boolean {
  const r = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_input: { command } }),
  });
  return r.status === 2;
}

const cases: [string, boolean][] = [
  // secret env files
  ["cat .env.local", true],
  ["head -5 .env", true],
  ["Get-Content .env.sentry-build-plugin", true],
  ["grep KEY .env.production.local", true],
  ["cat ./.env", true],
  ['type ".env.local"', true],
  ["cat .env.local | grep KEY", true],
  ["grep KEY < .env.local", true],
  ["awk '{print}' .env", true],
  ["git add -f .env.local", true],
  ["cat .env.example", false],
  ["vercel env pull .env.local", false],
  ["test -f .env.development.local && npm test 2>&1 | tail -3", false],
  ["sed -i 's/x/process.env.PAYMENT_PROVIDER/' src/lib/payments/index.ts", false],
  ["grep -rn process.env.NEXT_PUBLIC src", false],
  // git
  ["git push --force origin main", true],
  ["git push -f", true],
  ["git reset --hard origin/main", true],
  ["git push --force-with-lease origin pos/00", false],
  ["git push -u origin pos/00-scaffold", false],
  // deletes
  ["rm -rf /", true],
  ["rm -rf .", true],
  ["Remove-Item -Recurse -Force .", true],
  ["rm -rf node_modules", false],
  ["rm -rf .next", false],
  // database and deploys
  ["psql -c 'DROP SCHEMA public cascade'", true],
  ["npx supabase db reset --linked", true],
  ["vercel --prod", true],
  ["npx supabase db reset", false],
  ["vercel deploy", false],
  ["npm run dev", false],
];

describe("guard-bash hook", () => {
  it.each(cases)("%s → blocked=%s", (command, expected) => {
    expect(blocked(command)).toBe(expected);
  });
});
