"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { redirect } from "@/i18n/navigation";
import { requireListingEditor } from "@/lib/auth/session";
import { type DbError, dbError, dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { pingIndexNow } from "@/lib/seo/indexnow";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { publishReadiness, type ReadinessItem } from "./readiness";
import {
  createTripSchema,
  setTripStatusSchema,
  tripIdSchema,
  type TripRowUpdate,
  type UpdateTripInput,
  updateTripSchema,
} from "./schemas";
import type { SupabaseClient } from "@supabase/supabase-js";

// Trip actions (spec 0003 API surface). Each checks the caller first (an admin, or since the owner's
// 2026-12-11 decision an agency login for its own trips), writes with the caller's own session (RLS,
// guard triggers, and the audit log apply), and returns expected refusals as codes.

type Client = SupabaseClient<Database>;

export type TripActionResult<T = undefined> =
  | ActionResult<T>
  | { ok: false; code: "trip_incomplete"; missing: ReadinessItem[] }
  // Switching unlimited seats off: the seats a departure already sold or holds.
  | { ok: false; code: "allocation_below_floor"; floor: number }
  // Spec 0024: a price change that would make a date ask more for a child than for an adult.
  | { ok: false; code: "date_price_conflict"; date: string };

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateAdmin() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

/** What a changed trip's public pages are named by, read back from the write itself. */
type PublicPages = { slug: string; destination: { slug: string }; agency: { slug: string } };

/**
 * Spec 0018 AC-15: the trip page, its destination page, its agency page, and any `extra` paths
 * (production only). Runs after the write committed, so it never throws (AC-16, security review).
 */
function pingTripPages(trip: PublicPages, extra: readonly string[] = []) {
  try {
    pingIndexNow([
      `/trips/${trip.slug}`,
      `/destinations/${trip.destination.slug}`,
      `/agencies/${trip.agency.slug}`,
      ...extra,
    ]);
  } catch (error) {
    logger.warn("IndexNow ping skipped", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}

async function photoCount(supabase: Client, tripId: string): Promise<number> {
  const { count, error } = await supabase
    .from("trip_media")
    .select("id", { count: "exact", head: true })
    .eq("trip_id", tripId)
    .eq("kind", "photo");
  if (error) throw new Error(`Counting photos failed (${error.code ?? "unknown"}).`);
  return count ?? 0;
}

/** The items still missing, read after the database refused a publish (AC-6). */
async function missingItems(supabase: Client, tripId: string): Promise<ReadinessItem[]> {
  const { data, error } = await supabase
    .from("trips")
    .select(
      "summary, description, price_per_person_piasters, duration_hours, duration_days, pickup_area",
    )
    .eq("id", tripId)
    .maybeSingle();
  if (error) throw new Error(`Reading trip readiness failed (${error.code ?? "unknown"}).`);
  if (!data) return [];
  return publishReadiness(data, await photoCount(supabase, tripId));
}

/**
 * AC-2: a draft for an active agency; the agency never changes afterwards. An agency login always
 * creates for its own agency, whatever the form says.
 */
export async function createTrip(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const agencyId =
    guard.staff.role === "admin" ? field(formData, "agencyId") : (guard.staff.agency?.id ?? "");

  const parsed = createTripSchema.safeParse({
    agencyId,
    destinationId: field(formData, "destinationId"),
    title: field(formData, "title"),
    slug: field(formData, "slug"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("trips")
    .insert({
      agency_id: parsed.data.agencyId,
      destination_id: parsed.data.destinationId,
      title: parsed.data.title,
      slug: parsed.data.slug,
    })
    .select("id")
    .single();
  if (error) {
    // 23503: the agency or destination row does not exist (or this admin cannot see it).
    if (error.code === "23503") {
      return fail(error.message.includes("destination") ? "invalid_destination" : "invalid_agency");
    }
    return refusal(error, "createTrip");
  }

  revalidateAdmin();
  return ok({ id: data.id });
}

/**
 * AC-3, AC-4: saves every field at once and takes effect immediately, published or not (last save
 * wins). A save that would leave a published trip incomplete is refused with the missing items.
 */
export async function updateTrip(input: UpdateTripInput): Promise<TripActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = updateTripSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { id } = parsed.data;
  // Only admins feature a trip: an agency's save never sends the flag (the guard refuses a change).
  const row: Omit<TripRowUpdate, "is_featured"> & { is_featured?: boolean } = {
    ...parsed.data.row,
  };
  if (guard.staff.role !== "admin") delete row.is_featured;

  const { data: current, error: readError } = await guard.supabase
    .from("trips")
    .select("slug, status, first_published_at, destination:destinations!inner(slug)")
    .eq("id", id)
    .maybeSingle();
  if (readError) return refusal(readError, "updateTrip read");
  if (!current) return fail("not_found");
  if (current.first_published_at && row.slug !== current.slug) return fail("slug_locked");
  if (current.status === "published") {
    const missing = publishReadiness(row, await photoCount(guard.supabase, id));
    if (missing.length > 0) return { ok: false, code: "trip_incomplete", missing };
  }

  const { data, error } = await guard.supabase
    .from("trips")
    .update(row)
    .eq("id", id)
    .select("status, slug, destination:destinations!inner(slug), agency:agencies!inner(slug)");
  if (error) {
    const known = dbError(error);
    if (known?.code === "allocation_below_floor") {
      const floor = known.detail.floor;
      return {
        ok: false,
        code: "allocation_below_floor",
        floor: typeof floor === "number" ? floor : 0,
      };
    }
    if (known?.code === "date_price_conflict" && typeof known.detail.date === "string") {
      return { ok: false, code: "date_price_conflict", date: known.detail.date };
    }
    const result = refusal(error, "updateTrip");
    if (result.code === "trip_incomplete") {
      return {
        ok: false,
        code: "trip_incomplete",
        missing: await missingItems(guard.supabase, id),
      };
    }
    return result;
  }
  const saved = data[0];
  if (!saved) return fail("not_found");

  revalidateAdmin();
  // Spec 0018 AC-15: only an edit to a page the public can see is announced; a move to another
  // destination also announces the page that lost the trip.
  if (saved.status === "published") {
    const before = current.destination.slug;
    pingTripPages(saved, before === saved.destination.slug ? [] : [`/destinations/${before}`]);
  }
  return ok(undefined);
}

/**
 * AC-6: publish or unpublish; the database decides, the action names what is missing. Owner
 * 2026-12-11: an agency publishes its own trips live at once; an admin's unpublish hides the trip, so
 * the agency cannot publish it again until an admin does (an admin's publish lifts the hide).
 */
export async function setTripStatus(
  _previous: unknown,
  formData: FormData,
): Promise<TripActionResult<{ status: "published" | "unpublished" }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = setTripStatusSchema.safeParse({
    id: field(formData, "id"),
    status: field(formData, "status"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data: before } = await guard.supabase
    .from("trips")
    .select("status")
    .eq("id", parsed.data.id)
    .maybeSingle();

  const { data, error } = await guard.supabase
    .from("trips")
    .update({
      status: parsed.data.status,
      ...(guard.staff.role === "admin" && parsed.data.status === "unpublished"
        ? { hidden_by_admin: true }
        : {}),
    })
    .eq("id", parsed.data.id)
    .select("status, slug, destination:destinations!inner(slug), agency:agencies!inner(slug)");
  if (error) {
    const result = refusal(error, "setTripStatus");
    if (result.code === "trip_incomplete") {
      return {
        ok: false,
        code: "trip_incomplete",
        missing: await missingItems(guard.supabase, parsed.data.id),
      };
    }
    return result;
  }
  const changed = data[0];
  if (!changed) return fail("not_found");

  revalidateAdmin();
  // Spec 0018 AC-15: a publish adds the page, an unpublish removes it (it becomes a 404). Only a
  // real change is announced (security review 2026-12-11: agencies can call this in a loop).
  if (before?.status !== changed.status) pingTripPages(changed);
  return ok({ status: parsed.data.status });
}

/**
 * AC-7: only a trip that was never published. The row goes first (audited, media rows cascade), then
 * every file in its folder through the Storage API; a failed file removal is logged and left as an
 * orphan.
 */
export async function deleteTrip(_previous: unknown, formData: FormData): Promise<ActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const id = tripIdSchema.safeParse(field(formData, "id"));
  if (!id.success) return fail("not_found");
  if (field(formData, "confirm") !== "yes") return fail("confirm_required");

  const { data, error } = await guard.supabase
    .from("trips")
    .delete()
    .eq("id", id.data)
    .select("id");
  if (error) return refusal(error, "deleteTrip");
  if (data.length === 0) return fail("not_found");

  // The caller's own delete proved the trip was theirs. An agency's storage policies stop seeing
  // the folder once the row is gone (security review 2026-12-11), so its files go through the
  // server's storage door; an admin's session still sees them.
  await removeTripFolder(
    guard.staff.role === "admin" ? guard.supabase : createAdminClient(),
    id.data,
  );
  revalidateAdmin();
  // Sentry JAWLA-5: returning here made the action re-render the deleted trip's page while the
  // client's own navigation cut that response off ("The destination stream closed early"). The
  // server sends the caller to their trip list instead, in the same response. Staff pages are English.
  return redirect({
    href: guard.staff.role === "admin" ? "/admin/trips" : "/portal/trips",
    locale: "en",
  });
}

async function removeTripFolder(supabase: Client, tripId: string): Promise<void> {
  const folder = `trips/${tripId}`;
  const bucket = supabase.storage.from("media");
  const { data: files, error } = await bucket.list(folder, { limit: 1000 });
  if (error) {
    logger.error("deleteTrip: listing the trip's files failed", { tripId, code: error.name });
    return;
  }
  const paths = files.filter((file) => file.id !== null).map((file) => `${folder}/${file.name}`);
  if (paths.length === 0) return;
  const { error: removeError } = await bucket.remove(paths);
  if (removeError) {
    logger.error("deleteTrip: removing the trip's files failed", {
      tripId,
      files: paths.length,
      code: removeError.name,
    });
  }
}
