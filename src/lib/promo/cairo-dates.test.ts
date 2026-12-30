import { describe, expect, it } from "vitest";
import { cairoDay, cairoDayEnd, cairoDayStart, cairoLastDay, promoDayLabel } from "./cairo-dates";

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

  // Egypt's clocks go forward at midnight on the last Friday of April, and back at the end of the
  // last Thursday of October. A day still starts where the day before ended.
  it.each(["2027-04-30", "2027-10-29", "2027-10-28"])(
    "keeps %s whole across a clock change",
    (day) => {
      const start = cairoDayStart(day);
      expect(cairoDay(start)).toBe(day);
      expect(cairoLastDay(cairoDayEnd(day))).toBe(day);
      const before = new Date(Date.parse(start) - 1).toISOString();
      expect(cairoDay(before)).not.toBe(day);
    },
  );

  it("names the last day of a code, not the next morning", () => {
    expect(promoDayLabel(cairoDayEnd("2027-01-31"), { last: true })).toBe("Sun, Jan 31, 2027");
  });
});
