import { describe, expect, it } from "vitest";
import { audienceList, childrenAllowed, isMapUrl } from "./audience";

// Owner 2026-12-21: audience, minimum age, and the meeting point's map link.

describe("trip audience", () => {
  it("offers children unless the minimum age leaves no child age", () => {
    expect(childrenAllowed(null, null)).toBe(true);
    expect(childrenAllowed(null, 11)).toBe(true);
    expect(childrenAllowed(6, 11)).toBe(true);
    expect(childrenAllowed(11, 11)).toBe(true);
    expect(childrenAllowed(12, 11)).toBe(false);
    expect(childrenAllowed(17, null)).toBe(true);
    expect(childrenAllowed(18, null)).toBe(false);
  });

  it("keeps known values in the fixed order", () => {
    expect(audienceList(["solo", "adults", "pets"])).toEqual(["adults", "solo"]);
  });

  it("takes Google Maps links only", () => {
    expect(isMapUrl("https://maps.app.goo.gl/AbCd123")).toBe(true);
    expect(isMapUrl("https://www.google.com/maps/place/Siwa/@29.2,25.5,13z")).toBe(true);
    expect(isMapUrl("https://google.com.eg/maps?q=29.2,25.5")).toBe(true);
    expect(isMapUrl("https://goo.gl/maps/AbCd")).toBe(true);
    expect(isMapUrl("https://maps.google.com")).toBe(true);
    expect(isMapUrl("https://www.google.com/maps?q=29.2,25.5")).toBe(true);
    expect(isMapUrl("https://www.google.com/mapsx")).toBe(false);
    expect(isMapUrl("https://goo.gl/AbCd")).toBe(false);
    expect(isMapUrl("https://maps.google.com.attacker.example/")).toBe(false);
    expect(isMapUrl("https://www.google.com/maps/x y")).toBe(false);
    expect(isMapUrl("javascript:alert(1)")).toBe(false);
    expect(isMapUrl(`https://maps.app.goo.gl/${"a".repeat(500)}`)).toBe(false);
  });
});
