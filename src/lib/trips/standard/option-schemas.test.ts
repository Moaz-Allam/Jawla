import { describe, expect, it } from "vitest";
import { OPTION_TEXT, optionRow, optionSchema } from "./option-schemas";

// Spec 0031: an admin's words in the lists become sentences on every page that uses them.

const DESTINATION = "d0000000-0000-4000-8000-000000000001";
const place = {
  kind: "place",
  id: null,
  label: "  Magic   Lake ",
  labelAr: "البحيرة المسحورة",
  destinationId: DESTINATION,
  line: "a salt lake between golden dunes",
  lineAr: "بحيرة بين الكثبان",
  see: "Magic Lake among the dunes",
  seeAr: "البحيرة المسحورة",
  do: ["walk", "photo_stop"],
};
const activity = {
  kind: "activity",
  id: null,
  label: "Kayaking",
  labelAr: "التجديف",
  verb: "paddle a kayak",
  noun: "Kayaking",
  nounAr: "التجديف",
  headline: "",
  headlineAr: "",
  gear: "a kayak and a life vest",
  gearAr: "كاياك وسترة نجاة",
  free: false,
  bring: ["swimwear"],
};
const point = {
  kind: "meeting_point",
  id: null,
  label: "Go Bus, Tahrir",
  labelAr: "جو باص، التحرير",
  city: "cairo",
  mapUrl: "https://maps.app.goo.gl/abc123",
};

describe("optionSchema", () => {
  it("tidies spaces and turns each kind into its row", () => {
    expect(optionRow(optionSchema.parse(place))).toEqual({
      kind: "place",
      label: "Magic Lake",
      label_ar: "البحيرة المسحورة",
      destination_id: DESTINATION,
      city: null,
      details: {
        line: "a salt lake between golden dunes",
        line_ar: "بحيرة بين الكثبان",
        see: "Magic Lake among the dunes",
        see_ar: "البحيرة المسحورة",
        do: ["walk", "photo_stop"],
      },
    });
    const row = optionRow(optionSchema.parse(activity));
    expect(row.details).toMatchObject({ gear: "a kayak and a life vest", bring: ["swimwear"] });
    expect(row.details).not.toHaveProperty("headline");
    expect(row.details).not.toHaveProperty("free");
    expect(optionRow(optionSchema.parse(point))).toMatchObject({
      city: "cairo",
      details: { map_url: point.mapUrl },
    });
  });

  it("needs both languages, or neither for the optional words", () => {
    for (const broken of [
      { ...place, labelAr: " " },
      { ...place, lineAr: "" },
      { ...activity, gearAr: "" },
      { ...activity, headline: "Kayaking" },
    ]) {
      expect(optionSchema.safeParse(broken).success).toBe(false);
    }
  });

  it("keeps words short enough for a title, and a place needs something to do", () => {
    expect(
      optionSchema.safeParse({ ...place, label: "x".repeat(OPTION_TEXT.label + 1) }).success,
    ).toBe(false);
    expect(optionSchema.safeParse({ ...place, do: [] }).success).toBe(false);
  });

  it("takes only Google Maps links", () => {
    for (const mapUrl of [
      "http://maps.app.goo.gl/abc",
      "https://example.com/maps",
      "javascript:alert(1)",
      "https://google.com.evil.test/maps",
    ]) {
      expect(optionSchema.safeParse({ ...point, mapUrl }).success, mapUrl).toBe(false);
    }
  });
});
