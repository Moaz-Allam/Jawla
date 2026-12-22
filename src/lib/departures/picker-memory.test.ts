import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import { parsePickerChoice } from "./picker-memory";

// Owner 2026-12-21: the trip page keeps the chosen date and travelers across a language switch.

const ID = "d0000000-0000-4000-8000-000000000001";

describe("stored picker choice", () => {
  it("reads a valid choice", () => {
    expect(parsePickerChoice(JSON.stringify({ departureId: ID, adults: 2, children: 1 }))).toEqual({
      departureId: ID,
      adults: 2,
      children: 1,
    });
    expect(
      parsePickerChoice(JSON.stringify({ departureId: null, adults: 1, children: 0 })),
    ).toEqual({ departureId: null, adults: 1, children: 0 });
  });

  it("ignores anything else", () => {
    expect(parsePickerChoice(null)).toBeNull();
    expect(parsePickerChoice("not json")).toBeNull();
    expect(parsePickerChoice("[]")).toBeNull();
    expect(
      parsePickerChoice(JSON.stringify({ departureId: ID, adults: 0, children: 0 })),
    ).toBeNull();
    expect(
      parsePickerChoice(JSON.stringify({ departureId: ID, adults: 1.5, children: 0 })),
    ).toBeNull();
    expect(
      parsePickerChoice(JSON.stringify({ departureId: "x", adults: 1, children: 0 })),
    ).toBeNull();
    expect(parsePickerChoice(JSON.stringify({ adults: 1, children: 0 }))).toBeNull();
    const max = platform.maxTravelersPerBooking;
    expect(
      parsePickerChoice(JSON.stringify({ departureId: ID, adults: max, children: 1 })),
    ).toBeNull();
  });
});
