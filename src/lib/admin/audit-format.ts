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

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export type FieldChange = { field: string; before: string | null; after: string | null };

function display(value: Json | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return TIMESTAMP.test(value) ? formatCairo(value) : value;
  return JSON.stringify(value);
}

/** Every field present in either side, in a stable order. */
export function describeChanges(oldValue: Json, newValue: Json): FieldChange[] {
  const before = isRecord(oldValue) ? oldValue : {};
  const after = isRecord(newValue) ? newValue : {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return fields.map((field) => ({
    field,
    before: display(before[field]),
    after: display(after[field]),
  }));
}

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
