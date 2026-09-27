import { describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs script without type declarations
import { findPhysicalClasses } from "./check-logical-classes.mjs";

describe("findPhysicalClasses (AC-18)", () => {
  it("flags physical-direction utilities", () => {
    expect(
      findPhysicalClasses('className="ml-4 pr-2 text-left left-0 rounded-l-md border-r -mr-1"'),
    ).toEqual(["ml-4", "pr-2", "text-left", "left-0", "rounded-l-md", "border-r", "-mr-1"]);
  });

  it("flags Tailwind v4 CSS-variable shorthand", () => {
    expect(findPhysicalClasses('className="ml-(--gutter) left-(--x) ms-(--gutter)"')).toEqual([
      "ml-(--gutter)",
      "left-(--x)",
    ]);
  });

  it("allows logical utilities and unrelated words", () => {
    expect(
      findPhysicalClasses(
        'className="ms-4 pe-2 text-start start-0 rounded-s-md border-e mx-auto px-4" // copyright left-handed',
      ),
    ).toEqual([]);
  });
});
