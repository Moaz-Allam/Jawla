import { describe, expect, it } from "vitest";
import { describeChanges, formatCairo } from "./audit-format";

describe("formatCairo (AC-13)", () => {
  it("shows instants in Cairo time, whatever the server's time zone", () => {
    // Egypt is UTC+3 in October 2026 (summer time) and UTC+2 in January.
    expect(formatCairo("2026-10-07T10:05:00Z")).toBe("07 Oct 2026, 13:05");
    expect(formatCairo("2027-01-15T22:30:00+00:00")).toBe("16 Jan 2027, 00:30");
  });
});

describe("describeChanges", () => {
  it("lists each changed field with its old and new value", () => {
    expect(describeChanges({ name: "Old" }, { name: "New" })).toEqual([
      { field: "name", before: "Old", after: "New" },
    ]);
  });

  it("handles creation, deletion, and empty values", () => {
    expect(describeChanges(null, { display_name: "Mona" })).toEqual([
      { field: "display_name", before: null, after: "Mona" },
    ]);
    expect(
      describeChanges(
        { disabled_at: "2026-10-07T10:05:00+00:00", disabled_reason: "Fraud" },
        { disabled_at: null, disabled_reason: null },
      ),
    ).toEqual([
      { field: "disabled_at", before: "07 Oct 2026, 13:05", after: null },
      { field: "disabled_reason", before: "Fraud", after: null },
    ]);
  });
});
