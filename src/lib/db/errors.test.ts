import { describe, expect, it } from "vitest";
import { dbErrorCode } from "./errors";

describe("dbErrorCode", () => {
  it("passes guard trigger codes through", () => {
    for (const code of [
      "immutable_column",
      "forbidden_column",
      "cannot_disable_self",
      "last_admin",
      "agency_disabled",
      "already_disabled",
      "not_found",
      "slug_locked",
      "invalid_transition",
      "trip_incomplete",
      "trip_was_published",
      "media_limit",
      "upload_missing",
      "last_photo",
    ]) {
      expect(dbErrorCode({ code: "P0001", message: code })).toBe(code);
    }
  });

  it("maps unique violations by constraint", () => {
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "agencies_slug_key"',
      }),
    ).toBe("slug_taken");
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "staff_members_agency_id_key"',
      }),
    ).toBe("agency_has_login");
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "staff_members_email_key"',
      }),
    ).toBe("email_in_use");
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "trips_slug_key"',
      }),
    ).toBe("slug_taken");
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "destinations_name_lower_key"',
      }),
    ).toBe("name_taken");
    // Spec 0018 AC-10: the Arabic destination name is unique too, and a typed value that contains
    // another constraint's name never wins over the constraint the message names.
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "destinations_name_ar_key"',
        details: "Key (name_ar)=(agencies_slug_key) already exists.",
      }),
    ).toBe("name_ar_taken");
    expect(
      dbErrorCode({
        code: "23505",
        message: 'duplicate key value violates unique constraint "trip_media_storage_path_key"',
      }),
    ).toBe("already_added");
  });

  it("returns null for anything unexpected", () => {
    expect(dbErrorCode({ code: "P0001", message: "something else" })).toBeNull();
    expect(dbErrorCode({ code: "42501", message: "permission denied" })).toBeNull();
    expect(dbErrorCode({ code: "23505", message: "some_other_key" })).toBeNull();
  });
});
