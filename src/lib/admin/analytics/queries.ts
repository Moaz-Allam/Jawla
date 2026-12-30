import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cairoParts } from "@/lib/departures/time";
import type { Database } from "@/lib/supabase/database.types";
import { addDays } from "./period";
import { type Filters, matches, type MonthRow, monthTable, type ReviewStatRow } from "./breakdowns";
import type {
  BookingDetail,
  DepartureLoad,
  PaymentFact,
  RefundFact,
  SettlementDetail,
} from "./breakdowns";
import type { BookingFact } from "./metrics";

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

const BOOKING_COLUMNS =
  "id, created_at, confirmed_at, departs_at, cancelled_at, cancelled_by, total_piasters, adults, children, departure_id, trip_id, agency_id, lead_nationality, locale, trip:trips(title, destination_id, destination:destinations(name)), agency:agencies(name)";

/**
 * Bookings confirmed, created, or departing between `from` and `to` (Cairo dates), with what the
 * breakdowns group by. Three reads merged by id, so a booking created before the window but
 * confirmed inside it still counts. Never reads contacts or traveller names.
 */
export async function bookingDetails(
  supabase: Client,
  from: string,
  to: string,
): Promise<BookingDetail[]> {
  const { start, end } = instantWindow(from, to);
  const read = (column: "confirmed_at" | "created_at" | "departs_at") =>
    readAll(`bookingDetails ${column}`, (a, b) =>
      supabase
        .from("bookings")
        .select(BOOKING_COLUMNS)
        .gte(column, start)
        .lt(column, end)
        .order("id")
        .range(a, b),
    );
  const [confirmed, created, departing] = await Promise.all([
    read("confirmed_at"),
    read("created_at"),
    read("departs_at"),
  ]);
  const byId = new Map([...confirmed, ...created, ...departing].map((row) => [row.id, row]));
  return [...byId.values()].map((row) => ({
    id: row.id,
    departureId: row.departure_id,
    tripId: row.trip_id,
    tripTitle: row.trip?.title ?? "",
    agencyId: row.agency_id,
    agencyName: row.agency?.name ?? "",
    destinationId: row.trip?.destination_id ?? null,
    destinationName: row.trip?.destination?.name ?? "",
    nationality: row.lead_nationality,
    locale: row.locale,
    adults: row.adults,
    children: row.children,
    createdDate: cairoDate(row.created_at),
    confirmedDate: row.confirmed_at ? cairoDate(row.confirmed_at) : null,
    departsDate: cairoDate(row.departs_at),
    cancelled: row.cancelled_at !== null,
    cancelledBy: row.cancelled_by,
    totalPiasters: row.total_piasters,
    seats: row.adults + row.children,
  }));
}

/** The key numbers' facts: the same bookings as `bookingDetails`. */
export async function bookingFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<BookingFact[]> {
  return bookingDetails(supabase, from, to);
}

/** Settlements whose booking was confirmed between `from` and `to` (Cairo dates). */
export async function settlementFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<SettlementDetail[]> {
  const { start, end } = instantWindow(from, to);
  const rows = await readAll("settlementFacts", (a, b) =>
    supabase
      .from("settlements")
      .select(
        "id, booking_id, commission_piasters, booking_refunded_at, booking:bookings!inner(confirmed_at)",
      )
      .gte("booking.confirmed_at", start)
      .lt("booking.confirmed_at", end)
      .order("id")
      .range(a, b),
  );
  return rows.flatMap((row) =>
    row.booking?.confirmed_at
      ? [
          {
            bookingId: row.booking_id,
            confirmedDate: cairoDate(row.booking.confirmed_at),
            commissionPiasters: row.commission_piasters,
            refunded: row.booking_refunded_at !== null,
          },
        ]
      : [],
  );
}

/** Refunds completed between `from` and `to` (Cairo dates). */
export async function refundFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<RefundFact[]> {
  const { start, end } = instantWindow(from, to);
  const rows = await readAll("refundFacts", (a, b) =>
    supabase
      .from("refunds")
      .select("id, booking_id, amount_piasters, refunded_at")
      .eq("status", "REFUNDED")
      .gte("refunded_at", start)
      .lt("refunded_at", end)
      .order("id")
      .range(a, b),
  );
  return rows.flatMap((row) =>
    row.refunded_at
      ? [
          {
            bookingId: row.booking_id,
            refundedDate: cairoDate(row.refunded_at),
            amountPiasters: row.amount_piasters,
          },
        ]
      : [],
  );
}

/** Payment attempts started between `from` and `to` (Cairo dates). */
export async function paymentFacts(
  supabase: Client,
  from: string,
  to: string,
): Promise<PaymentFact[]> {
  const { start, end } = instantWindow(from, to);
  const rows = await readAll("paymentFacts", (a, b) =>
    supabase
      .from("payments")
      .select("id, booking_id, status, failure_reason, created_at")
      .gte("created_at", start)
      .lt("created_at", end)
      .order("id")
      .range(a, b),
  );
  return rows.map((row) => ({
    bookingId: row.booking_id,
    createdDate: cairoDate(row.created_at),
    status: row.status,
    failureReason: row.failure_reason,
  }));
}

/**
 * Departures (not cancelled) between `from` and `to` (Cairo dates), with seats sold: confirmed and
 * completed bookings, the same seats the inventory rule counts as taken (holds left out). A custom trip's
 * date (spec 0033) counts once it is booked: until then it is one traveler's offer, not seats on sale.
 */
export async function departureLoads(
  supabase: Client,
  from: string,
  to: string,
): Promise<DepartureLoad[]> {
  const { start, end } = instantWindow(from, to);
  const departures = await readAll("departureLoads departures", (a, b) =>
    supabase
      .from("departures")
      .select(
        "id, departs_at, allocated_seats, trip_id, trip:trips(title, status, unlimited_seats, agency:agencies(name))",
      )
      .eq("status", "scheduled")
      .gte("departs_at", start)
      .lt("departs_at", end)
      .order("id")
      .range(a, b),
  );
  const inside = departures.filter((d) => {
    const date = cairoDate(d.departs_at);
    return date >= from && date <= to;
  });
  const sold = new Map<string, number>();
  const ids = inside.map((d) => d.id);
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const bookings = await readAll("departureLoads bookings", (a, b) =>
      supabase
        .from("bookings")
        .select("id, departure_id, adults, children")
        .in("departure_id", chunk)
        .in("status", ["CONFIRMED", "COMPLETED"])
        .order("id")
        .range(a, b),
    );
    for (const booking of bookings) {
      sold.set(
        booking.departure_id,
        (sold.get(booking.departure_id) ?? 0) + booking.adults + booking.children,
      );
    }
  }
  return inside
    .filter((d) => d.trip?.status !== "private" || sold.has(d.id))
    .map((d) => ({
      departureId: d.id,
      departsAt: d.departs_at,
      tripId: d.trip_id,
      tripTitle: d.trip?.title ?? "",
      agencyName: d.trip?.agency?.name ?? "",
      allocated: d.trip?.unlimited_seats ? null : d.allocated_seats,
      sold: sold.get(d.id) ?? 0,
    }))
    .sort(
      (a, b) => a.departsAt.localeCompare(b.departsAt) || a.tripTitle.localeCompare(b.tripTitle),
    );
}

/** Destinations for the Analytics filter. */
export async function destinationOptions(supabase: Client) {
  const { data, error } = await supabase.from("destinations").select("id, name").order("name");
  if (error) failed("destinationOptions", error);
  return data;
}

/**
 * Published reviews per Cairo month and star rating (`api.admin_review_stats`, admins only). Reviews
 * have no direct readers, so this is the one door to their numbers; no review text comes back.
 */
export async function reviewStats(
  supabase: Client,
  from: string,
  to: string,
  filters: Filters,
): Promise<ReviewStatRow[]> {
  const { data, error } = await supabase.schema("api").rpc("admin_review_stats", {
    p_from: from,
    p_to: to,
    p_agency_id: filters.agency ?? undefined,
    p_destination_id: filters.destination ?? undefined,
    p_trip_id: filters.trip ?? undefined,
  });
  if (error) failed("reviewStats", error);
  return (data ?? []).map((row) => ({
    month: row.month,
    rating: Number(row.rating),
    reviews: Number(row.reviews),
  }));
}

/**
 * Customers (by lead email, counted in the database) with a paid booking confirmed in the range, and
 * how many of them have two or more paid bookings by its end (`api.admin_repeat_customers`). Counts
 * only: no email leaves the database.
 */
export async function repeatCustomers(
  supabase: Client,
  from: string,
  to: string,
  filters: Filters,
): Promise<{ customers: number; repeat: number }> {
  const { data, error } = await supabase.schema("api").rpc("admin_repeat_customers", {
    p_from: from,
    p_to: to,
    p_agency_id: filters.agency ?? undefined,
    p_destination_id: filters.destination ?? undefined,
    p_trip_id: filters.trip ?? undefined,
  });
  if (error) failed("repeatCustomers", error);
  const row = data?.[0];
  return { customers: Number(row?.customers ?? 0), repeat: Number(row?.repeat_customers ?? 0) };
}

export type CustomerCounts = { signedUp: number; paid: number; paidWithoutAccount: number };

/**
 * Customers over all time (`api.admin_customer_counts`, admins only): confirmed tourist accounts, and
 * people with a paid booking still standing, one per email, by the same test as `repeatCustomers`.
 * Counts only: no email leaves the database.
 */
export async function customerCounts(supabase: Client): Promise<CustomerCounts> {
  const { data, error } = await supabase.schema("api").rpc("admin_customer_counts");
  if (error) failed("customerCounts", error);
  const row = data?.[0];
  if (!row) failed("customerCounts", { code: "no_row" });
  return {
    signedUp: Number(row.signed_up),
    paid: Number(row.paid),
    paidWithoutAccount: Number(row.paid_without_account),
  };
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
  /** Spec 0031: trips an agency sent for publishing, waiting for an admin to look at their photos. */
  tripsWaiting: number;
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
  const [requests, oldest, cancelled, stuck, slow, afterPayout, verifications, trips] =
    await Promise.all([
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
      supabase.from("trip_drafts").select("trip_id", head).not("submitted_at", "is", null),
    ]);
  for (const [name, result] of Object.entries({
    requests,
    oldest,
    cancelled,
    stuck,
    slow,
    afterPayout,
    verifications,
    trips,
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
    tripsWaiting: trips.count ?? 0,
  };
}

/** The two counts the admin menu shows beside Bookings and Settlements, kept to two cheap reads. */
export async function menuCounts(supabase: Client): Promise<{
  openRequests: number;
  eligibleSettlements: number;
  waitingPhotos: number;
  optionRequests: number;
}> {
  const head = { count: "exact" as const, head: true };
  const [requests, eligible, photos, options] = await Promise.all([
    supabase.from("cancellation_requests").select("id", head).eq("status", "PENDING"),
    supabase.from("settlements").select("id", head).eq("status", "ELIGIBLE"),
    // Spec 0031: photos nobody has looked at, and list items agencies asked for.
    supabase.from("trip_media").select("id", head).eq("review", "pending"),
    supabase.from("trip_option_requests").select("id", head).eq("status", "open"),
  ]);
  return {
    openRequests: requests.count ?? 0,
    eligibleSettlements: eligible.count ?? 0,
    waitingPhotos: photos.count ?? 0,
    optionRequests: options.count ?? 0,
  };
}

export type Activity = { bookings: number; value: number };

/**
 * Confirmed bookings and booked value per agency and per trip over the last `days` days (Cairo),
 * for the list pages' columns.
 */
export async function recentActivity(
  supabase: Client,
  today: string,
  days: number,
): Promise<{ agencies: Map<string, Activity>; trips: Map<string, Activity> }> {
  const from = addDays(today, -(days - 1));
  const bookings = await bookingDetails(supabase, from, today);
  const agencies = new Map<string, Activity>();
  const trips = new Map<string, Activity>();
  for (const booking of bookings) {
    if (!booking.confirmedDate || booking.confirmedDate < from || booking.confirmedDate > today) {
      continue;
    }
    for (const [map, key] of [
      [agencies, booking.agencyId],
      [trips, booking.tripId],
    ] as const) {
      const entry = map.get(key) ?? { bookings: 0, value: 0 };
      entry.bookings += 1;
      entry.value += booking.totalPiasters;
      map.set(key, entry);
    }
  }
  return { agencies, trips };
}

/**
 * The Analytics month table: every month from three years back to this one (so the last 24 can
 * each show the same month a year before), for bookings matching the filters.
 */
export async function monthRows(
  supabase: Client,
  today: string,
  filters: Filters,
): Promise<MonthRow[]> {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y! - 3, m!, 1)).toISOString().slice(0, 10);
  const [bookings, settlements, refunds] = await Promise.all([
    bookingDetails(supabase, first, today),
    settlementFacts(supabase, first, today),
    refundFacts(supabase, first, today),
  ]);
  const kept = bookings.filter((b) => matches(b, filters));
  const ids = new Set(kept.map((b) => b.id));
  return monthTable(
    { from: first, to: today },
    kept,
    settlements.filter((s) => ids.has(s.bookingId)),
    refunds.filter((r) => ids.has(r.bookingId)),
  );
}

/** The month table as CSV (amounts in EGP, plain numbers): no names, no personal data. */
export function monthCsv(rows: readonly MonthRow[]): string {
  const egp = (piasters: number) => (piasters / 100).toFixed(2);
  const lines = [
    "month,booked_value_egp,refunded_egp,commission_kept_egp,take_rate,bookings,travellers",
    ...rows.map((row) =>
      [
        row.month.slice(0, 7),
        egp(row.bookedValue),
        egp(row.refunded),
        egp(row.commissionKept),
        row.takeRate === null ? "" : row.takeRate.toFixed(4),
        row.confirmedBookings,
        row.travellers,
      ].join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
