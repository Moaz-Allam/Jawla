import { describe, expect, it } from "vitest";
import { cairoDay, cairoDayEnd, cairoDayStart, cairoLastDay } from "./cairo-dates";

describe("promo code Cairo days (spec 0032)", () => {
  it("starts a winter day at 22:00 UTC the day before", () => {
    expect(cairoDayStart("2026-12-30")).toBe("2026-12-29T22:00:00.000Z");
  });

  it("ends Jan 31 at the start of Feb 1, Egypt time", () => {
    expect(cairoDayEnd("2027-01-31")).toBe("2027-01-31T22:00:00.000Z");
    expect(cairoLastDay(cairoDayEnd("2027-01-31"))).toBe("2027-01-31");
  });

  it("follows summer time (UTC+3)", () => {
    expect(cairoDayStart("2027-07-15")).toBe("2027-07-14T21:00:00.000Z");
  });

  it("reads an instant's Cairo day", () => {
    expect(cairoDay("2026-12-29T22:30:00.000Z")).toBe("2026-12-30");
  });
});
