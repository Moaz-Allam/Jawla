import { describe, expect, it } from "vitest";
import { cardBrand, cardExpiry } from "./card-label";

describe("saved card labels (spec 0029 AC-A5)", () => {
  it("names the brand and prints the expiry as on the card", () => {
    expect(cardBrand("visa")).toBe("Visa");
    expect(cardBrand("american express")).toBe("American Express");
    expect(cardBrand("unionpay")).toBe("Unionpay");
    expect(cardExpiry({ expMonth: 9, expYear: 2030 })).toBe("09/30");
  });
});
