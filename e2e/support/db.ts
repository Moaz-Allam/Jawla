import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// SQL for steps no user can take in a journey (time passing). Always the LOCAL database: the e2e
// wrapper already refuses a non local Supabase, and `--local` never reaches a linked project.

/**
 * Returns the rows as JSON (`[{"column": value}]`). The CLI picks its output from whoever runs it
 * (JSON under an AI agent, a text table on CI, where a JSON column prints as `map[...]`), so both are
 * fixed here: agent detection off, JSON on.
 */
export function localSql(sql: string): string {
  const dir = mkdtempSync(join(tmpdir(), "leal-e2e-"));
  const file = join(dir, "step.sql");
  try {
    writeFileSync(file, sql);
    const args = ["supabase", "db", "query", "--local", "--agent", "no", "-o", "json", "-f", file];
    return execFileSync("npx", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Spec 0012: an hour passes for the total cap on sign in emails (20 an hour, every test together), so a
 * journey that needs its own codes leaves the others theirs. The per address and per email limits stay.
 */
export function resetSignInEmailCap() {
  localSql(`delete from public.rate_limits where key like 'tsign:global:%';`);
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

/**
 * Brief tests 8 and 9: time passes until the booking's departure is `hours` away (inside the 24 hour
 * line). Departures with sold seats never move and a booking's snapshot never changes, so the write
 * runs in replica mode (no guards and no audit triggers, as pgTAP's `move_departure` does, and no
 * table locks that would hold up other workers). The departure, its bookings' `departs_at`
 * snapshots, and their settlements' `eligible_at` (departure minus 24 hours) move together, as if the
 * clock had run; then the operations job runs once with the triggers back on.
 */
export function departWithin(reference: string, hours: number) {
  if (!/^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(reference)) throw new Error(`Bad reference ${reference}`);
  if (!Number.isInteger(hours) || hours < 1 || hours > 23) throw new Error(`Bad hours ${hours}`);
  localSql(`do $$
declare
  v_departure uuid;
  v_at timestamptz := date_trunc('minute', now()) + interval '${hours} hours';
begin
  select departure_id into strict v_departure from public.bookings where reference = '${reference}';
  set local session_replication_role = replica;
  update public.departures set departs_at = v_at where id = v_departure;
  update public.bookings set departs_at = v_at where departure_id = v_departure;
  update public.settlements set eligible_at = v_at - interval '24 hours'
    where booking_id in (select id from public.bookings where departure_id = v_departure);
  set local session_replication_role = origin;
  perform private.operations_tick();
end
$$;`);
}

/**
 * Spec 0022: the trip happened `days` days ago (at least 2), so the operations job marks its
 * confirmed bookings COMPLETED. The departure, its bookings' `departs_at` snapshots, and their
 * settlements move together in replica mode (as `departWithin`), then the job runs once.
 */
export function completeTrip(reference: string, days = 3) {
  if (!/^BK-[0-9A-HJKMNP-TV-Z]{6}$/.test(reference)) throw new Error(`Bad reference ${reference}`);
  if (!Number.isInteger(days) || days < 2 || days > 80) throw new Error(`Bad days ${days}`);
  localSql(`do $$
declare
  v_departure uuid;
  v_at timestamptz := date_trunc('minute', now()) - interval '${days} days';
begin
  select departure_id into strict v_departure from public.bookings where reference = '${reference}';
  set local session_replication_role = replica;
  update public.departures set departs_at = v_at where id = v_departure;
  update public.bookings set departs_at = v_at where departure_id = v_departure;
  update public.settlements set eligible_at = v_at - interval '24 hours'
    where booking_id in (select id from public.bookings where departure_id = v_departure);
  set local session_replication_role = origin;
  perform private.operations_tick();
end
$$;`);
}
