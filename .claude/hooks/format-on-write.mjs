#!/usr/bin/env node
// PostToolUse (Edit|Write): run Prettier on the file Claude just changed. Never blocks.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const file = input?.tool_input?.file_path;
  const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const prettier = join(root, "node_modules", "prettier", "bin", "prettier.cjs");
  if (file && /\.(ts|tsx|js|mjs|cjs|jsx|json|css)$/.test(file) && existsSync(prettier)) {
    spawnSync(
      process.execPath,
      [prettier, "--write", "--ignore-unknown", "--log-level", "silent", file],
      {
        cwd: root,
      },
    );
  }
} catch {
  // formatting is best-effort
}
process.exit(0);
