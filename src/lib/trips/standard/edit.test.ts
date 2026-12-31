import { describe, expect, it } from "vitest";
import type { Stop } from "./answers";
import { addStop, canMoveStop, moveItem, moveStop } from "./edit";

// Spec 0039: the plan by days.
const stop = (place: string, day?: number): Stop => ({
  place,
  doing: [],
  ...(day === undefined ? {} : { day }),
});
const names = (stops: Stop[]) => stops.map((item) => `${item.day ?? "-"}:${item.place}`);

describe("the plan by days (spec 0039)", () => {
  const plan = [stop("a", 1), stop("c", 2), stop("b", 1), stop("d", 3)];

  it("adds a place at the end of its day, and keeps the list in the plan's order", () => {
    expect(names(addStop(plan, stop("e"), true, 2))).toEqual(["1:a", "1:b", "2:c", "2:e", "3:d"]);
    expect(names(addStop([stop("a")], stop("b"), false, 1))).toEqual(["-:a", "-:b"]);
  });

  it("moves a place within its day", () => {
    expect(names(moveStop(plan, 2, -1, true, 3))).toEqual(["1:b", "1:a", "2:c", "3:d"]);
  });

  it("moves the first or last place of a day to the day before or after", () => {
    // "c" is day 2's only place: up, it ends day 1; down, it starts day 3.
    expect(names(moveStop(plan, 1, -1, true, 3))).toEqual(["1:a", "1:b", "1:c", "3:d"]);
    expect(names(moveStop(plan, 1, 1, true, 3))).toEqual(["1:a", "1:b", "3:c", "3:d"]);
  });

  it("never leaves the trip's days", () => {
    expect(canMoveStop(plan, 0, -1, true, 3)).toBe(false);
    expect(canMoveStop(plan, 3, 1, true, 3)).toBe(false);
    expect(canMoveStop(plan, 3, -1, true, 3)).toBe(true);
    expect(names(moveStop(plan, 0, -1, true, 3))).toEqual(["1:a", "1:b", "2:c", "3:d"]);
  });

  it("moves a day trip's places as listed", () => {
    const day = [stop("a"), stop("b")];
    expect(names(moveStop(day, 1, -1, false, 1))).toEqual(["-:b", "-:a"]);
    expect(canMoveStop(day, 0, -1, false, 1)).toBe(false);
  });

  it("moves an activity up or down its list", () => {
    expect(moveItem(["x", "y", "z"], 2, -1)).toEqual(["x", "z", "y"]);
    expect(moveItem(["x", "y"], 0, -1)).toEqual(["x", "y"]);
  });
});
