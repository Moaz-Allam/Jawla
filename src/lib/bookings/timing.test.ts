import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ABANDONED_DETAILS_RETENTION_DAYS } from "./timing";

// Spec 0004 AC-17: the purge retention is written in the migration's pg_cron call (the only
// database owned setting). This keeps it equal to the spec's 7 days.
describe("abandoned checkout retention", () => {
  it("is 7 days, the same number the pg_cron job passes", () => {
    expect(ABANDONED_DETAILS_RETENTION_DAYS).toBe(7);
    const dir = join(process.cwd(), "supabase", "migrations");
    const migration = readdirSync(dir).find((name) => name.endsWith("_checkout_holds.sql"));
    expect(migration).toBeDefined();
    const sql = readFileSync(join(dir, migration ?? ""), "utf8");
    expect(sql).toContain(
      `'select private.purge_abandoned_checkouts(${ABANDONED_DETAILS_RETENTION_DAYS})'`,
    );
  });
});
