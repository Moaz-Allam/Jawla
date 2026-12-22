import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cairoParts } from "@/lib/departures/time";
import type { Database } from "@/lib/supabase/database.types";
import { addDays } from "./period";
import type { BookingFact, SettlementFact } from "./metrics";

// Dashboard reads with the admin's own session: row level security lets only admins read bookings,
// payments, refunds, settlements, cancellation requests, and verifications, so anyone else gets
// nothing. Only amounts, counts, and dates leave here: no tourist contact or name.

type Client = SupabaseClient<Database>;

/** PostgREST returns at most this many rows a call (`max_rows`); reads page through it. */
const PAGE = 1000;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

/**
 * Every row of a read, 1,000 at a time. `read(from, to)` must order by a unique column so pages
 * never overlap or skip.
 */
export async function readAll<T>(
  operation: string,
  read: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { code?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) failed(operation, error);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

function cairoDate(instant: string): string {
  return cairoParts(instant).date;
}

/**
 * UTC instants that surely cover the Cairo dates `from` to `to` (Cairo is UTC+2 or +3): a day of
 * margin each side; callers then keep only rows whose Cairo date is inside.
 */
export function instantWindow(from: string, to: string): { start: string; end: string } {
  return { start: `${addDays(from, -1)}T00:00:00Z`, end: `${addDays(to, 2)}T00:00:00Z` };
}

/**
 * Bookings confirmed or created between `from` and `to` (Cairo dates), as facts. Two reads, merged
 * by id, so a booking created before the window but confirmed inside it still counts.
 */
export async function bookingFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<BookingFact[]> {
  const { start, end } = instantWindow(from, to);
  const columns =
    "id, created_at, confirmed_at, departs_at, cancelled_at, cancelled_by, total_piasters, adults, children";
  const [confirmed, created] = await Promise.all([
    readAll("bookingFacts confirmed", (a, b) =>
      supabase
        .from("bookings")
        .select(columns)
        .gte("confirmed_at", start)
        .lt("confirmed_at", end)
        .order("id")
        .range(a, b),
    ),
    readAll("bookingFacts created", (a, b) =>
      supabase
        .from("bookings")
        .select(columns)
        .gte("created_at", start)
        .lt("created_at", end)
        .order("id")
        .range(a, b),
    ),
  ]);
  const byId = new Map([...confirmed, ...created].map((row) => [row.id, row]));
  return [...byId.values()].map((row) => ({
    createdDate: cairoDate(row.created_at),
    confirmedDate: row.confirmed_at ? cairoDate(row.confirmed_at) : null,
    departsDate: cairoDate(row.departs_at),
    cancelled: row.cancelled_at !== null,
    cancelledBy: row.cancelled_by,
    totalPiasters: row.total_piasters,
    seats: row.adults + row.children,
  }));
}

/** Settlements whose booking was confirmed between `from` and `to` (Cairo dates). */
export async function settlementFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<SettlementFact[]> {
  const { start, end } = instantWindow(from, to);
  const rows = await readAll("settlementFacts", (a, b) =>
    supabase
      .from("settlements")
      .select("id, commission_piasters, booking_refunded_at, booking:bookings!inner(confirmed_at)")
      .gte("booking.confirmed_at", start)
      .lt("booking.confirmed_at", end)
      .order("id")
      .range(a, b),
  );
  return rows.flatMap((row) =>
    row.booking?.confirmed_at
      ? [
          {
            confirmedDate: cairoDate(row.booking.confirmed_at),
            commissionPiasters: row.commission_piasters,
            refunded: row.booking_refunded_at !== null,
          },
        ]
      : [],
  );
}

// ---------------------------------------------------------------------------- needs attention

export type OwedRow = {
  agencyId: string;
  agencyName: string;
  status: "NOT_ELIGIBLE" | "ELIGIBLE" | "PROCESSING" | "HELD";
  amountPiasters: number;
};

/** Every settlement not yet settled, with its agency (what Leal owes, now and later). */
export async function openSettlements(supabase: Client): Promise<OwedRow[]> {
  const rows = await readAll("openSettlements", (a, b) =>
    supabase
      .from("settlements")
      .select("id, status, amount_piasters, agency_id, agency:agencies(name)")
      .in("status", ["NOT_ELIGIBLE", "ELIGIBLE", "PROCESSING", "HELD"])
      .order("id")
      .range(a, b),
  );
  return rows.map((row) => ({
    agencyId: row.agency_id,
    agencyName: row.agency?.name ?? "",
    status: row.status as OwedRow["status"],
    amountPiasters: row.amount_piasters,
  }));
}

export type OwedTotals = {
  owedNow: { amount: number; count: number };
  upcoming: { amount: number; count: number };
  held: { amount: number; count: number };
  /** Owed now (Eligible and Processing) per agency, largest first. */
  byAgency: { agencyId: string; agencyName: string; amount: number; count: number }[];
};

/** Pure: what the open settlements add up to. */
export function owedTotals(rows: readonly OwedRow[]): OwedTotals {
  const sum = (filter: (row: OwedRow) => boolean) => {
    const picked = rows.filter(filter);
    return { amount: picked.reduce((s, r) => s + r.amountPiasters, 0), count: picked.length };
  };
  const now = (row: OwedRow) => row.status === "ELIGIBLE" || row.status === "PROCESSING";
  const agencies = new Map<string, OwedTotals["byAgency"][number]>();
  for (const row of rows.filter(now)) {
    const entry = agencies.get(row.agencyId) ?? {
      agencyId: row.agencyId,
      agencyName: row.agencyName,
      amount: 0,
      count: 0,
    };
    entry.amount += row.amountPiasters;
    entry.count += 1;
    agencies.set(row.agencyId, entry);
  }
  return {
    owedNow: sum(now),
    upcoming: sum((row) => row.status === "NOT_ELIGIBLE"),
    held: sum((row) => row.status === "HELD"),
    byAgency: [...agencies.values()].sort(
      (a, b) => b.amount - a.amount || a.agencyName.localeCompare(b.agencyName),
    ),
  };
}

export type Attention = {
  openRequests: { count: number; oldestAt: string | null };
  cancelledDepartures: number;
  stuckPayments: number;
  slowRefunds: number;
  eligibleSettlements: { count: number; amount: number };
  refundedAfterPayout: number;
  verificationsWaiting: number;
};

/** A payment still open this long after it started is worth a look (normal checkouts end in minutes). */
export const STUCK_PAYMENT_MINUTES = 60;
/** XPay refunds settle within 24 hours (spec 0009 AC-13); flag one still pending after 20. */
export const SLOW_REFUND_HOURS = 20;

export async function attention(
  supabase: Client,
  open: readonly OwedRow[],
  now: Date = new Date(),
): Promise<Attention> {
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const head = { count: "exact" as const, head: true };
  const [requests, oldest, cancelled, stuck, slow, afterPayout, verifications] = await Promise.all([
    supabase.from("cancellation_requests").select("id", head).eq("status", "PENDING"),
    supabase
      .from("cancellation_requests")
      .select("created_at")
      .eq("status", "PENDING")
      .order("created_at", { ascending: true })
      .limit(1),
    supabase.schema("api").rpc("admin_bookings_on_cancelled_departures"),
    supabase
      .from("payments")
      .select("id", head)
      .in("status", ["CREATED", "PENDING"])
      .lt("created_at", minutesAgo(STUCK_PAYMENT_MINUTES)),
    supabase
      .from("refunds")
      .select("id", head)
      .eq("status", "REFUND_PENDING")
      .lt("created_at", minutesAgo(SLOW_REFUND_HOURS * 60)),
    supabase
      .from("settlements")
      .select("id", head)
      .in("status", ["PROCESSING", "SETTLED"])
      .not("booking_refunded_at", "is", null),
    supabase
      .from("agency_verifications")
      .select("agency_id", head)
      .in("status", ["pending", "under_review"]),
  ]);
  for (const [name, result] of Object.entries({
    requests,
    oldest,
    cancelled,
    stuck,
    slow,
    afterPayout,
    verifications,
  })) {
    if (result.error) failed(`attention ${name}`, result.error);
  }
  return {
    openRequests: { count: requests.count ?? 0, oldestAt: oldest.data?.[0]?.created_at ?? null },
    cancelledDepartures: cancelled.data?.length ?? 0,
    stuckPayments: stuck.count ?? 0,
    slowRefunds: slow.count ?? 0,
    eligibleSettlements: {
      count: open.filter((row) => row.status === "ELIGIBLE").length,
      amount: open
        .filter((row) => row.status === "ELIGIBLE")
        .reduce((sum, row) => sum + row.amountPiasters, 0),
    },
    refundedAfterPayout: afterPayout.count ?? 0,
    verificationsWaiting: verifications.count ?? 0,
  };
}

/** The two counts the admin menu shows beside Bookings and Settlements, kept to two cheap reads. */
export async function menuCounts(
  supabase: Client,
): Promise<{ openRequests: number; eligibleSettlements: number }> {
  const head = { count: "exact" as const, head: true };
  const [requests, eligible] = await Promise.all([
    supabase.from("cancellation_requests").select("id", head).eq("status", "PENDING"),
    supabase.from("settlements").select("id", head).eq("status", "ELIGIBLE"),
  ]);
  return { openRequests: requests.count ?? 0, eligibleSettlements: eligible.count ?? 0 };
}
