import type { Json } from "@/lib/supabase/database.types";

// Display helpers for the audit log page (AC-13): Cairo time, and each changed field's old and new
// value side by side.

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

// Only timestamp columns (`*_at`) are formatted, and only when they parse: other fields hold free
// text a staff member typed (a display name that looks like a date must not break the page).
function display(field: string, value: Json | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return field.endsWith("_at") && !Number.isNaN(Date.parse(value)) ? formatCairo(value) : value;
  }
  return JSON.stringify(value);
}

/** Every field present in either side, in a stable order. */
export function describeChanges(oldValue: Json, newValue: Json): FieldChange[] {
  const before = isRecord(oldValue) ? oldValue : {};
  const after = isRecord(newValue) ? newValue : {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return fields.map((field) => ({
    field,
    before: display(field, before[field]),
    after: display(field, after[field]),
  }));
}

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
