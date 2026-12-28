import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const { fees } = await import("./queries");
const { costName } = await import("@/lib/trips/display");

// The fees a booking was made with (rule 2), named in the reader's language where the trip has it.
const sold = [{ label: "Entry ticket for Blue Hole", per: "person", amount_piasters: 10000 }];

describe("a booking's fees", () => {
  it("take only their Arabic name from the trip, never its price of today", () => {
    const costs = [
      {
        label: "Entry ticket for Blue Hole",
        label_ar: "تذكرة دخول البلو هول",
        amount_piasters: 99900,
      },
    ];
    const [fee] = fees(sold, costs);
    expect(fee).toEqual({
      label: "Entry ticket for Blue Hole",
      label_ar: "تذكرة دخول البلو هول",
      per: "person",
      amountPiasters: 10000,
    });
    expect(costName(fee!, "ar")).toEqual({ children: "تذكرة دخول البلو هول" });
    expect(costName(fee!, "en")).toMatchObject({ children: "Entry ticket for Blue Hole" });
  });

  it("keep the name they were sold with when the trip changed or never had an Arabic one", () => {
    for (const costs of [[], null, [{ label: "Something else", label_ar: "شيء آخر" }], [null]]) {
      const [fee] = fees(sold, costs);
      expect(fee).not.toHaveProperty("label_ar");
      expect(costName(fee!, "ar")).toMatchObject({ children: fee!.label, lang: "en" });
    }
    expect(fees(null, [])).toEqual([]);
  });
});
