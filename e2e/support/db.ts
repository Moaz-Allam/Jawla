import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// SQL for steps no user can take in a journey (time passing). Always the LOCAL database: the e2e
// wrapper already refuses a non local Supabase, and `--local` never reaches a linked project.

export function localSql(sql: string): string {
  const dir = mkdtempSync(join(tmpdir(), "leal-e2e-"));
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

/**
 * Spec 0009 AC-16: the booking's settlement becomes due now and the operations job runs once (tests
 * never wait for the 15 minute schedule). `eligible_at` is fixed by the settlement guard, so its
 * trigger is switched off for this one write only.
 */
export function makeSettlementEligible(reference: string) {
  if (!/^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(reference)) throw new Error(`Bad reference ${reference}`);
  localSql(`do $$
begin
  alter table public.settlements disable trigger settlements_guard;
  update public.settlements set eligible_at = now() - interval '1 minute'
    where booking_id = (select id from public.bookings where reference = '${reference}');
  alter table public.settlements enable trigger settlements_guard;
  perform private.operations_tick();
end
$$;`);
}

/**
 * Spec 0010 AC-2: puts a confirmed booking in a cancelled state to check the page that state shows
 * (the admin cancel journey itself is spec 0009's). The booking guard is switched off for this one
 * write only; the audit trigger still records it.
 */
export function markBookingCancelled(reference: string) {
  if (!/^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(reference)) throw new Error(`Bad reference ${reference}`);
  localSql(`do $$
begin
  alter table public.bookings disable trigger bookings_guard;
  update public.bookings set status = 'ADMIN_CANCELLED', cancelled_by = 'admin', cancelled_at = now()
    where reference = '${reference}';
  alter table public.bookings enable trigger bookings_guard;
end
$$;`);
}
