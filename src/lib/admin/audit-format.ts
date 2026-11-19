import type { Json } from "@/lib/supabase/database.types";
import { formatEgp } from "@/lib/trips/format";

// Display helpers for the audit log page (spec 0002 AC-13, spec 0003 AC-16): Cairo time, and each
// changed field's old and new value side by side. Piaster amounts show as EGP; destination and trip
// ids show the destination's name or the trip's title when known.

export const CAIRO_TIME_ZONE = "Africa/Cairo";

const cairo = new Intl.DateTimeFormat("en-GB", {
  timeZone: CAIRO_TIME_ZONE,
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** An instant as Cairo wall clock time, e.g. "07 Oct 2026, 13:05". */
export function formatCairo(iso: string): string {
  return cairo.format(new Date(iso));
}

export type FieldChange = { field: string; before: string | null; after: string | null };

export type ChangeContext = {
  destinations?: ReadonlyMap<string, string>;
  trips?: ReadonlyMap<string, string>;
  /** Spec 0006: agency media entries name their agency. */
  agencies?: ReadonlyMap<string, string>;
};

function egp(value: Json | undefined): string | null {
  return typeof value === "number" && Number.isInteger(value) ? formatEgp(value, "en") : null;
}

/** One extra cost as "Park fee: EGP 300 per person, mandatory" (amounts in EGP, never piasters). */
function describeExtraCost(cost: Json): string {
  if (!isRecord(cost)) return JSON.stringify(cost);
  const amount = egp(cost.amount_piasters) ?? "varies";
  const per = cost.per === "booking" ? "per booking" : "per person";
  const kind = cost.mandatory === true ? "mandatory" : "optional";
  return `${String(cost.label ?? "")}: ${amount} ${per}, ${kind}`;
}

// Timestamps (`*_at`) are formatted only when they parse: other fields hold free text a staff
// member typed (a display name that looks like a date must not break the page).
function display(field: string, value: Json | undefined, context: ChangeContext): string | null {
  if (value === null || value === undefined) return null;
  if (field.endsWith("_piasters")) return egp(value) ?? JSON.stringify(value);
  if (field === "extra_costs" && Array.isArray(value)) {
    return value.length === 0 ? null : value.map(describeExtraCost).join("; ");
  }
  if (typeof value === "string") {
    if (field === "destination_id") return context.destinations?.get(value) ?? value;
    if (field === "trip_id") return context.trips?.get(value) ?? value;
    if (field === "agency_id") return context.agencies?.get(value) ?? value;
    return field.endsWith("_at") && !Number.isNaN(Date.parse(value)) ? formatCairo(value) : value;
  }
  return JSON.stringify(value);
}

/** Every field present in either side, in a stable order; fields empty on both sides are left out. */
export function describeChanges(
  oldValue: Json,
  newValue: Json,
  context: ChangeContext = {},
): FieldChange[] {
  const before = isRecord(oldValue) ? oldValue : {};
  const after = isRecord(newValue) ? newValue : {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return fields
    .map((field) => ({
      field,
      before: display(field, before[field], context),
      after: display(field, after[field], context),
    }))
    .filter((change) => change.before !== null || change.after !== null);
}

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
