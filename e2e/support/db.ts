import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// SQL for steps no user can take in a journey (time passing). Always the LOCAL database: the e2e
// wrapper already refuses a non local Supabase, and `--local` never reaches a linked project.

export function localSql(sql: string): string {
  const dir = mkdtempSync(join(tmpdir(), "jawla-e2e-"));
  const file = join(dir, "step.sql");
  try {
    writeFileSync(file, sql);
    return execFileSync("npx", ["supabase", "db", "query", "--local", "-f", file], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Brief test 3: the hold's 10 minutes pass (the booking itself is untouched otherwise). */
export function expireHold(reference: string) {
  if (!/^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(reference)) throw new Error(`Bad reference ${reference}`);
  localSql(
    `update public.bookings set hold_expires_at = now() - interval '1 second' where reference = '${reference}';`,
  );
}
