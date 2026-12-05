import { describe, expect, it } from "vitest";
import { collageBlocks } from "./collage";

const sizes = (total: number) =>
  collageBlocks(total).map((block) => (block.kind === "feature" ? "F" : String(block.count)));

describe("the agency header collage", () => {
  it("covers every item once, in order, with no holes", () => {
    for (let total = 0; total <= 14; total += 1) {
      const blocks = collageBlocks(total);
      let next = 0;
      for (const block of blocks) {
        expect(block.start).toBe(next);
        next += block.kind === "feature" ? 5 : block.count;
        if (block.kind === "row") expect(block.count).toBeGreaterThanOrEqual(1);
        if (block.kind === "row") expect(block.count).toBeLessThanOrEqual(4);
      }
      expect(next).toBe(total);
    }
  });

  it("alternates feature blocks and rows of three, the large tile switching sides", () => {
    expect(sizes(0)).toEqual([]);
    expect(sizes(3)).toEqual(["3"]);
    expect(sizes(5)).toEqual(["F"]);
    expect(sizes(7)).toEqual(["F", "2"]);
    expect(sizes(9)).toEqual(["F", "4"]);
    expect(sizes(13)).toEqual(["F", "3", "F"]);
    expect(sizes(14)).toEqual(["F", "3", "F", "1"]);
    const features = collageBlocks(13).filter((block) => block.kind === "feature");
    expect(features.map((block) => block.mirrored)).toEqual([false, true]);
  });
});
