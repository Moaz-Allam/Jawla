import { describe, expect, it } from "vitest";
import { promoCodeSchema } from "./schemas";

const valid = {
  id: null,
  label: " Launch ",
  code: " launch15 ",
  percent: "15",
  startsOn: "2026-12-30",
  endsOn: "2027-01-31",
  maxDiscountEgp: "",
  firstBookingOnly: false,
  scope: "all",
  agencyIds: [],
  tripIds: [],
  status: "active",
};
const code = (input: Record<string, unknown>) =>
  promoCodeSchema.safeParse({ ...valid, ...input }).error?.issues[0]?.message;

describe("promo code form (spec 0032)", () => {
  it("keeps a valid code, trimmed and in capitals", () => {
    const parsed = promoCodeSchema.parse(valid);
    expect(parsed).toMatchObject({
      label: "Launch",
      code: "LAUNCH15",
      percent: 15,
      maxDiscountEgp: null,
    });
  });

  it("refuses each bad field with its own code", () => {
    expect(code({ label: "  " })).toBe("invalid_promo_label");
    expect(code({ code: "ab" })).toBe("invalid_promo_code");
    expect(code({ percent: "91" })).toBe("invalid_promo_percent");
    expect(code({ percent: "0" })).toBe("invalid_promo_percent");
    expect(code({ percent: "12.5" })).toBe("invalid_promo_percent");
    expect(code({ startsOn: "30/12/2026" })).toBe("invalid_promo_date");
    expect(code({ startsOn: "2027-02-30" })).toBe("invalid_promo_date");
    expect(code({ endsOn: "2026-12-01" })).toBe("invalid_promo_dates");
    expect(code({ maxDiscountEgp: "0" })).toBe("invalid_promo_cap");
    expect(code({ maxDiscountEgp: "10.5" })).toBe("invalid_promo_cap");
    expect(code({ scope: "agencies" })).toBe("promo_targets_required");
  });

  it("takes no end and a cap", () => {
    expect(promoCodeSchema.parse({ ...valid, endsOn: " ", maxDiscountEgp: "1000" })).toMatchObject({
      endsOn: null,
      maxDiscountEgp: 1000,
    });
  });
});
