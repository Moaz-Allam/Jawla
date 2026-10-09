#!/usr/bin/env node
// Regenerates src/lib/supabase/database.types.ts from the local database. Writes only on success, so
// a failed run (stack down) never empties the committed file.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const target = "src/lib/supabase/database.types.ts";
let types;
try {
  types = execFileSync(
    "npx",
    ["supabase", "gen", "types", "typescript", "--local", "--schema", "public,api"],
    {
      encoding: "utf8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
} catch {
  console.error("Type generation failed. Is the local stack running? (npm run db:start)");
  process.exit(1);
}

if (!types.includes("export type Database")) {
  console.error(
    "Type generation returned unexpected output; leaving the committed file unchanged.",
  );
  process.exit(1);
}
writeFileSync(target, types);
console.log(`Wrote ${target}`);
