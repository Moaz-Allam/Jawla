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

  it("never formats free text, even when it looks like a date (security review)", () => {
    expect(
      describeChanges({ display_name: "Mona" }, { display_name: "2026-10-07T12:00x" }),
    ).toEqual([{ field: "display_name", before: "Mona", after: "2026-10-07T12:00x" }]);
    expect(describeChanges(null, { display_name: "2026-10-07T12:00:00Z" })).toEqual([
      { field: "display_name", before: null, after: "2026-10-07T12:00:00Z" },
    ]);
    expect(describeChanges(null, { disabled_at: "not a time" })).toEqual([
      { field: "disabled_at", before: null, after: "not a time" },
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

describe("describeChanges for trips (spec 0003 AC-16)", () => {
  it("shows piaster amounts as EGP", () => {
    expect(
      describeChanges({ price_per_person_piasters: 150000 }, { price_per_person_piasters: 175000 }),
    ).toEqual([{ field: "price_per_person_piasters", before: "EGP 1,500", after: "EGP 1,750" }]);
  });

  it("leaves out fields that are empty on both sides", () => {
    expect(describeChanges(null, { extra_costs: [], title: "Trip" })).toEqual([
      { field: "title", before: null, after: "Trip" },
    ]);
  });

  it("describes extra costs in EGP and names destinations", () => {
    expect(
      describeChanges(
        { extra_costs: [], destination_id: "d1" },
        {
          extra_costs: [
            { label: "Park fee", mandatory: true, per: "person", amount_piasters: 30000 },
            { label: "Snacks", mandatory: false, per: "booking" },
          ],
          destination_id: "d2",
        },
        {
          destinations: new Map([
            ["d1", "Dahab"],
            ["d2", "Siwa"],
          ]),
        },
      ),
    ).toEqual([
      { field: "destination_id", before: "Dahab", after: "Siwa" },
      {
        field: "extra_costs",
        before: null,
        after: "Park fee: EGP 300 per person, mandatory; Snacks: varies per booking, optional",
      },
    ]);
  });
});
