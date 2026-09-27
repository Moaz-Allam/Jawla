#!/usr/bin/env node
// PreToolUse guard for Bash/PowerShell. Exit code 2 blocks the command and shows the reason to Claude.
// Why a hook and not a sentence in AGENTS.md: a hook can't be talked out of firing (approach §3.8).

import { readFileSync } from "node:fs";

let command = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  command = String(input?.tool_input?.command ?? "");
} catch {
  process.exit(0); // unreadable input: don't block unrelated work
}

// Secret files: .env, .env.local, .env.*.local, .env.sentry-build-plugin, etc. (.env.example is fine)
// Must look like a path (start, space, quote, slash, =) so `process.env.X` in code isn't matched.
const secretEnvFile = /(^|[\s'"/\\=])\.env(?!\.example\b)(\.[\w-]+)*(?=$|[\s'";|&)>])/;
const readVerb =
  /\b(cat|head|tail|less|more|type|grep|rg|sed|awk|findstr|strings|xxd|od|base64|source|Get-Content|gc|Select-String|sls|Import-Csv|code|notepad)\b|(^|[;&|]\s*)\.\s/i;

const rules = [
  {
    // Same command segment: `cat .env.local` or `awk ... .env`, not `test -f .env.local && npm test | tail`.
    test: (c) =>
      c.split(/\|\||&&|[;|\n]/).some((seg) => secretEnvFile.test(seg) && readVerb.test(seg)),
    why: "Reading secret env files is blocked. Ask the owner for the variable NAME you need; values stay out of the session.",
  },
  {
    test: (c) => /\bgit\s+add\b[^;&|]*(-f\b|--force\b)[^;&|]*\.env/.test(c),
    why: "Force-adding env files to git is blocked.",
  },
  {
    test: (c) =>
      /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b[^;&|]*\s(\/|~|\*|\.|\.\.|[A-Za-z]:[\\/]?)(\s|$)/.test(
        c,
      ),
    why: "Recursive force delete of a root, home, wildcard, or current directory is blocked.",
  },
  {
    test: (c) =>
      /\bRemove-Item\b[^;&|]*-Recurse[^;&|]*\s(\/|~|\*|\.|\.\.|[A-Za-z]:[\\/]?)(\s|$)/i.test(c),
    why: "Recursive delete of a root, home, wildcard, or current directory is blocked.",
  },
  {
    test: (c) => /\bgit\s+push\b[^;&|]*(\s--force(?!-with-lease)\b|\s-f\b|\s\+\S)/.test(c),
    why: "Force push is blocked (AGENTS.md → Git).",
  },
  {
    test: (c) =>
      /\bgit\s+reset\s+--hard\s+origin\//.test(c) || /\bgit\s+clean\s+-[a-z]*f[a-z]*d/.test(c),
    why: "Discarding work with reset --hard origin/ or clean -fd is blocked; ask the owner.",
  },
  {
    test: (c) => /\bdrop\s+(database|schema)\b/i.test(c) || /\btruncate\s+table\b/i.test(c),
    why: "DROP DATABASE / DROP SCHEMA / TRUNCATE are blocked. Schema changes go through supabase/migrations/.",
  },
  {
    test: (c) => /\bsupabase\b[^;&|]*\bdb\s+reset\b[^;&|]*--linked/.test(c),
    why: "Resetting the linked (cloud) database is blocked. Local reset: `npx supabase db reset` without --linked.",
  },
  {
    test: (c) => /\bvercel\b[^;&|]*\s--prod\b/.test(c),
    why: "Direct production deploys are blocked; production deploys come from merges to main.",
  },
];

for (const rule of rules) {
  if (rule.test(command)) {
    process.stderr.write(`Blocked by .claude/hooks/guard-bash.mjs: ${rule.why}\n`);
    process.exit(2);
  }
}
process.exit(0);
