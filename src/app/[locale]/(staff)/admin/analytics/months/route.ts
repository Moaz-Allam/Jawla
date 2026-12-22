import { type Filters } from "@/lib/admin/analytics/breakdowns";
import { monthCsv, monthRows } from "@/lib/admin/analytics/queries";
import { requireAdmin } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";

// Admin dashboard plan, phase 3: the Analytics month table as a CSV download for finance. Admins
// only (checked here: a route handler has no admin layout), with the admin's own session, so row
// level security applies too. Amounts and counts only: no names, contacts, or references.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function uuid(params: URLSearchParams, key: string): string | null {
  const value = params.get(key)?.trim().toLowerCase() ?? "";
  return UUID.test(value) ? value : null;
}

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) return new Response("Forbidden", { status: 403 });
  const params = new URL(request.url).searchParams;
  const filters: Filters = {
    agency: uuid(params, "agency"),
    destination: uuid(params, "destination"),
    trip: uuid(params, "trip"),
  };
  const today = cairoToday();
  const rows = (await monthRows(guard.supabase, today, filters)).slice(-24);
  return new Response(monthCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leal-months-${today}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
