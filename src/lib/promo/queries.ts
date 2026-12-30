import "server-only";
import type { createClient } from "@/lib/supabase/server";

// Admin reads for promo codes (spec 0032 AC-1), with the admin's own session: RLS gives admins
// every code, target, and booking. Uses are counted by the database (`admin_promo_code_usage`),
// never stored.

type Client = Awaited<ReturnType<typeof createClient>>;

export type PromoCodeRow = {
  id: string;
  label: string;
  code: string;
  percent: number;
  startsAt: string;
  endsAt: string | null;
  maxDiscountPiasters: number | null;
  firstBookingOnly: boolean;
  scope: "all" | "agencies" | "trips";
  status: "active" | "paused" | "archived";
  createdAt: string;
  agencyIds: string[];
  tripIds: string[];
  used: number;
  held: number;
  discountPiasters: number;
  /** The database refuses a new code text once any booking carries it (promo_code_locked). */
  codeLocked: boolean;
  /** The database refuses a new percent once a tourist has paid with it. */
  percentLocked: boolean;
  /** Whether an active code works right now, as checkout decides it; null when not active. */
  live: "live" | "scheduled" | "ended" | null;
};

function liveState(raw: Raw, now: number): PromoCodeRow["live"] {
  if (raw.status !== "active") return null;
  if (Date.parse(raw.starts_at) > now) return "scheduled";
  if (raw.ends_at && Date.parse(raw.ends_at) <= now) return "ended";
  return "live";
}

const COLUMNS = `id, label, code, percent, starts_at, ends_at, max_discount_piasters,
  first_booking_only, scope, status, created_at, targets:promo_code_targets(agency_id, trip_id)`;

type Raw = {
  id: string;
  label: string;
  code: string;
  percent: number;
  starts_at: string;
  ends_at: string | null;
  max_discount_piasters: number | null;
  first_booking_only: boolean;
  scope: string;
  status: string;
  created_at: string;
  targets: { agency_id: string | null; trip_id: string | null }[] | null;
};

async function usage(supabase: Client) {
  const { data, error } = await supabase.schema("api").rpc("admin_promo_code_usage");
  if (error) throw new Error(`admin_promo_code_usage failed (${error.code ?? "unknown"}).`);
  return new Map<string, Usage>(
    (data ?? []).map((row) => [
      row.promo_code_id,
      {
        used: Number(row.used),
        held: Number(row.held),
        discount: Number(row.discount_piasters),
        everPaid: Boolean(row.ever_paid),
        carried: Boolean(row.carried),
      },
    ]),
  );
}

type Usage = { used: number; held: number; discount: number; everPaid: boolean; carried: boolean };

function toRow(raw: Raw, counts: Map<string, Usage>) {
  const count = counts.get(raw.id);
  return {
    id: raw.id,
    label: raw.label,
    code: raw.code,
    percent: raw.percent,
    startsAt: raw.starts_at,
    endsAt: raw.ends_at,
    maxDiscountPiasters: raw.max_discount_piasters,
    firstBookingOnly: raw.first_booking_only,
    scope: raw.scope === "agencies" || raw.scope === "trips" ? raw.scope : "all",
    status: raw.status === "paused" || raw.status === "archived" ? raw.status : "active",
    createdAt: raw.created_at,
    agencyIds: (raw.targets ?? []).flatMap((t) => (t.agency_id ? [t.agency_id] : [])),
    tripIds: (raw.targets ?? []).flatMap((t) => (t.trip_id ? [t.trip_id] : [])),
    used: count?.used ?? 0,
    held: count?.held ?? 0,
    discountPiasters: count?.discount ?? 0,
    codeLocked: count?.carried ?? false,
    percentLocked: count?.everPaid ?? false,
    live: liveState(raw, Date.now()),
  } satisfies PromoCodeRow;
}

/** Every code, newest first; archived ones only when asked. */
export async function listPromoCodes(
  supabase: Client,
  { archived }: { archived: boolean },
): Promise<PromoCodeRow[]> {
  let query = supabase
    .from("promo_codes")
    .select(COLUMNS)
    .order("created_at", { ascending: false });
  query = archived ? query.eq("status", "archived") : query.neq("status", "archived");
  const [{ data, error }, counts] = await Promise.all([query, usage(supabase)]);
  if (error) throw new Error(`listPromoCodes failed (${error.code ?? "unknown"}).`);
  return ((data ?? []) as Raw[]).map((raw) => toRow(raw, counts));
}

export async function getPromoCode(supabase: Client, id: string): Promise<PromoCodeRow | null> {
  const [{ data, error }, counts] = await Promise.all([
    supabase.from("promo_codes").select(COLUMNS).eq("id", id).maybeSingle(),
    usage(supabase),
  ]);
  if (error) throw new Error(`getPromoCode failed (${error.code ?? "unknown"}).`);
  return data ? toRow(data as Raw, counts) : null;
}

export type PromoBooking = {
  reference: string;
  status: string;
  totalPiasters: number;
  discountPiasters: number;
  confirmedAt: string | null;
};

/** Bookings that paid with a code (cancelled ones too), newest first. */
export async function promoBookings(supabase: Client, id: string): Promise<PromoBooking[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select("reference, status, total_piasters, discount_piasters, confirmed_at")
    .eq("promo_code_id", id)
    .not("confirmed_at", "is", null)
    .order("confirmed_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`promoBookings failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    reference: row.reference,
    status: row.status,
    totalPiasters: row.total_piasters,
    discountPiasters: row.discount_piasters,
    confirmedAt: row.confirmed_at,
  }));
}

export type PromoChoices = {
  agencies: { id: string; name: string }[];
  trips: { id: string; title: string; agencyName: string }[];
};

/** The agencies and trips a code can be limited to. */
export async function promoChoices(supabase: Client): Promise<PromoChoices> {
  const [agencies, trips] = await Promise.all([
    supabase.from("agencies").select("id, name").order("name"),
    supabase
      .from("trips")
      .select("id, title, agency:agencies(name)")
      // Spec 0033: a code can't be limited to one customer's custom trip.
      .in("status", ["published", "unpublished"])
      .order("title")
      .limit(1000),
  ]);
  if (agencies.error) throw new Error(`promoChoices agencies failed (${agencies.error.code}).`);
  if (trips.error) throw new Error(`promoChoices trips failed (${trips.error.code}).`);
  return {
    agencies: agencies.data ?? [],
    trips: (trips.data ?? []).map((trip) => ({
      id: trip.id,
      title: trip.title,
      agencyName: (trip.agency as { name: string } | null)?.name ?? "",
    })),
  };
}
