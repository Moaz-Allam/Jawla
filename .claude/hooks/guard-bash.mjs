#!/usr/bin/env node
// PreToolUse guard for Bash/PowerShell. Exit code 2 blocks the command and shows the reason to Claude.
// Why a hook and not a sentence in AGENTS.md: a hook can't be talked out of firing (approach §3.8).
// It errs on the side of blocking: a false positive costs a rephrase (use the Read/Edit/Write tools,
// or `git commit -F <file>` for messages that mention blocked phrases); a false negative leaks secrets.

import { readFileSync } from "node:fs";

let command = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  command = String(input?.tool_input?.command ?? "");
} catch {
  process.exit(0); // unreadable input: don't block unrelated work
}

// Command segments: split on ; & | and newlines outside quotes (heredoc bodies included: they may be
// code). Quoted text stays in its segment, so `grep "a|b" dir` is one segment.
function splitSegments(text) {
  const out = [];
  let current = "";
  let quote = null;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (ch === ";" || ch === "|" || ch === "&" || ch === "\n") {
      out.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}
const segments = splitSegments(command);
const words = (seg) => seg.split(/\s+/).filter(Boolean);

// A secret env file named as a path or glob: .env, .env.local, .env*, ./.env.x, ".env.local", ...
// (.env.example is the one allowed file; `process.env.X` in code is not a path.)
const SECRET_ENV = /(^|[\s'"`/\\=(,:])\.env(?!\.example(?![\w.*-]))[\w.*-]*(?=$|[\s'"`;|&)>,:])/;

// Segments that may name env files because they never print contents.
const SAFE_ENV_SEGMENT = [
  /^vercel\s+env\s+(pull|ls|rm)\b/,
  /^(test|\[)\s+-[efs]\s/,
  /^git\s+(check-ignore|status|ls-files|rm\s+--cached)\b/,
  /^ls(\s|$)/,
];

function namesSecretEnv(seg) {
  // `--exclude='.env*'` names env files only to keep them out of a search.
  const withoutExcludes = seg.replace(/--exclude(-dir)?=\S+/g, "");
  return SECRET_ENV.test(withoutExcludes) && !SAFE_ENV_SEGMENT.some((re) => re.test(seg));
}

function recursiveSearchOverRoot(seg) {
  const w = words(seg);
  if (w[0] === "grep" || w[0] === "egrep") {
    const recursive = w.some((t) => /^-[a-zA-Z]*[rR]/.test(t) || t === "--recursive");
    const excludesEnv = /--exclude(-dir)?=['"]?\.env/.test(seg);
    const paths = w.slice(1).filter((t) => !t.startsWith("-"));
    const hitsRoot = paths.some((p) => /^(\.|\.\/|\*|\.\/\*)$/.test(p)) || paths.length <= 1;
    return recursive && !excludesEnv && hitsRoot;
  }
  if (w[0] === "rg") {
    return w.some((t) => t === "--no-ignore" || /^-[a-zA-Z]*uu/.test(t) || t === "-u");
  }
  return false;
}

function dangerousRm(seg) {
  const w = words(seg);
  const rmAt = w.indexOf("rm");
  if (rmAt === -1) return false;
  const args = w.slice(rmAt + 1);
  const flags = args.filter((t) => t.startsWith("-"));
  const recursive = flags.some((f) => f === "--recursive" || /^-[a-zA-Z]*[rR]/.test(f));
  const force = flags.some((f) => f === "--force" || /^-[a-zA-Z]*f/.test(f));
  const targets = args.filter((t) => !t.startsWith("-")).map((t) => t.replace(/^['"]|['"]$/g, ""));
  const broad = targets.some((t) =>
    /^(\/\*?|~\/?\*?|\.\/?\*?|\.\.\/?|\*|[A-Za-z]:[\\/]?\*?|\$HOME\/?)$/.test(t),
  );
  return recursive && force && broad;
}

const rules = [
  {
    test: () => segments.some(namesSecretEnv),
    why: "Commands that name secret env files are blocked (only `vercel env pull`, `test -f`, `ls`, and `git check-ignore/status` may). Ask the owner for the variable NAME; values stay out of the session.",
  },
  {
    test: () => segments.some(recursiveSearchOverRoot),
    why: "Recursive grep over the repo root can print secret env files. Search a subfolder (src/, docs/...), add --exclude='.env*', or use rg (respects .gitignore).",
  },
  {
    test: () => segments.some(dangerousRm),
    why: "Recursive force delete of a root, home, wildcard, or current directory is blocked.",
  },
  {
    test: () =>
      /\bRemove-Item\b[^;&|]*-Recurse[^;&|]*\s(\/|~|\*|\.|\.\.|[A-Za-z]:[\\/]?)(\s|$)/i.test(
        command,
      ),
    why: "Recursive delete of a root, home, wildcard, or current directory is blocked.",
  },
  {
    test: () => /\bgit\s+push\b[^;&|]*(\s--force(?!-with-lease)\b|\s-f\b|\s\+\S)/.test(command),
    why: "Force push is blocked (AGENTS.md → Git).",
  },
  {
    test: () =>
      /\bgit\s+reset\s+--hard\s+origin\//.test(command) ||
      /\bgit\s+clean\s+-[a-z]*f[a-z]*d/.test(command),
    why: "Discarding work with reset --hard origin/ or clean -fd is blocked; ask the owner.",
  },
  {
    test: () =>
      /\bdrop\s+(database|schema)\b/i.test(command) || /\btruncate\s+table\b/i.test(command),
    why: "DROP DATABASE / DROP SCHEMA / TRUNCATE are blocked. Schema changes go through supabase/migrations/.",
  },
  {
    test: () => /\bsupabase\b[^;&|]*\bdb\s+reset\b[^;&|]*--linked/.test(command),
    why: "Resetting the linked (cloud) database is blocked. Local reset: `npx supabase db reset` without --linked.",
  },
  {
    test: () => /\bvercel\b[^;&|]*\s--prod\b/.test(command),
    why: "Direct production deploys are blocked; production deploys come from merges to main.",
  },
];

for (const rule of rules) {
  if (rule.test()) {
    process.stderr.write(`Blocked by .claude/hooks/guard-bash.mjs: ${rule.why}\n`);
    process.exit(2);
  }
}
process.exit(0);
