// Turns database errors into the result codes server actions return (code-standards: expected
// failures are `{ ok: false, code }`). Guard triggers raise SQLSTATE P0001 with the code as the
// message (see supabase/migrations/*_staff_auth.sql and *_trips_catalog.sql); unique violations map
// by constraint or unique index name.

const GUARD_CODES = new Set([
  "immutable_column",
  "forbidden_column",
  "cannot_disable_self",
  "last_admin",
  "agency_disabled",
  "already_disabled",
  // spec 0003 (trips and media)
  "not_found",
  "slug_locked",
  "invalid_transition",
  "trip_incomplete",
  "trip_was_published",
  "media_limit",
  "upload_missing",
  "last_photo",
]);

const UNIQUE_CONSTRAINTS: Record<string, string> = {
  agencies_slug_key: "slug_taken",
  staff_members_agency_id_key: "agency_has_login",
  staff_members_email_key: "email_in_use",
  staff_members_pkey: "email_in_use",
  trips_slug_key: "slug_taken",
  destinations_slug_key: "slug_taken",
  destinations_name_lower_key: "name_taken",
  trip_media_storage_path_key: "already_added",
  trip_media_poster_path_key: "already_added",
};

export type DbError = { code?: string; message?: string; details?: string | null };

/** The known code for an expected database refusal, or null when the error is unexpected. */
export function dbErrorCode(error: DbError): string | null {
  if (error.code === "P0001" && error.message && GUARD_CODES.has(error.message)) {
    return error.message;
  }
  if (error.code === "23505") {
    const text = `${error.message ?? ""} ${error.details ?? ""}`;
    for (const [constraint, code] of Object.entries(UNIQUE_CONSTRAINTS)) {
      if (text.includes(constraint)) return code;
    }
  }
  return null;
}
