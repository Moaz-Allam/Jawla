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
  // secret env files: any command that names one
  ["cat .env.local", true],
  ["head -5 .env", true],
  ["Get-Content .env.sentry-build-plugin", true],
  ["grep KEY .env.production.local", true],
  ["cat ./.env", true],
  ['type ".env.local"', true],
  ["cat .env.local | grep KEY", true],
  ["grep KEY < .env.local", true],
  ["awk '{print}' .env", true],
  ["cat .env*", true],
  ["node -e \"console.log(require('fs').readFileSync('.env.local','utf8'))\"", true],
  ["cp .env.local /tmp/x && cat /tmp/x", true],
  ["dd if=.env.local", true],
  ["[IO.File]::ReadAllText('.env.local')", true],
  ["git diff .env.local", true],
  ["git add -f .env.local", true],
  ["python - <<'EOF'\nprint(open('.env.local').read())\nEOF", true],
  // allowed: names only, never contents
  ["cat .env.example", false],
  ["vercel env pull .env.local", false],
  ["test -f .env.development.local && npm test 2>&1 | tail -3", false],
  ["ls -a", false],
  ["git check-ignore -v .env .env.local", false],
  ["sed -i 's/x/process.env.PAYMENT_PROVIDER/' src/lib/payments/index.ts", false],
  ["grep -rn process.env.NEXT_PUBLIC src", false],
  // recursive search over the repo root
  ["grep -rn KEY .", true],
  ["grep -r SECRET", true],
  ["grep -rn KEY . --exclude='.env*'", false],
  ["grep -rn KEY src docs", false],
  ["rg KEY", false],
  ['grep -rlE "curl |wget " .claude/skills/supabase', false],
  ["grep -rn 'a|b' .", true],
  ["rg --no-ignore KEY", true],
  // git
  ["git push --force origin main", true],
  ["git push -f", true],
  ["git reset --hard origin/main", true],
  ["git push --force-with-lease origin pos/00", false],
  ["git push -u origin pos/00-scaffold", false],
  // deletes
  ["rm -rf /", true],
  ["rm -rf .", true],
  ["rm -rf ./", true],
  ["rm -rf /*", true],
  ["rm -r -f /", true],
  ["rm --recursive --force ~", true],
  ["Remove-Item -Recurse -Force .", true],
  ["rm -rf node_modules", false],
  ["rm -rf .next", false],
  ["rm -f build.log", false],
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
