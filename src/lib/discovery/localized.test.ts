import { describe, expect, it } from "vitest";
import { destinationName, localized, localizedOptional, tripText } from "./localized";

// Spec 0018 AC-12: each Arabic field shows on Arabic pages when set, else its English field; each
// result carries the language of the text it holds, so the page marks it `lang` and `dir` correctly.

describe("localized", () => {
  it("uses the Arabic text on Arabic pages when it is set", () => {
    expect(localized("Luxor", "الأقصر", "ar")).toEqual({ text: "الأقصر", lang: "ar" });
  });

  it("falls back to English on Arabic pages when the Arabic text is empty", () => {
    expect(localized("Luxor", null, "ar")).toEqual({ text: "Luxor", lang: "en" });
    expect(localized("Luxor", undefined, "ar")).toEqual({ text: "Luxor", lang: "en" });
    expect(localized("Luxor", "", "ar")).toEqual({ text: "Luxor", lang: "en" });
  });

  it("never shows the Arabic text on English pages", () => {
    expect(localized("Luxor", "الأقصر", "en")).toEqual({ text: "Luxor", lang: "en" });
  });
});

describe("localizedOptional", () => {
  it("is null when neither language has text", () => {
    expect(localizedOptional(null, null, "ar")).toBeNull();
    expect(localizedOptional(null, null, "en")).toBeNull();
  });

  it("shows Arabic text on an Arabic page even when the English field is empty", () => {
    expect(localizedOptional(null, "ملخص", "ar")).toEqual({ text: "ملخص", lang: "ar" });
  });

  it("shows nothing on an English page when only the Arabic field is set", () => {
    expect(localizedOptional(null, "ملخص", "en")).toBeNull();
  });
});

describe("tripText", () => {
  const trip = {
    title: "Luxor day trip",
    title_ar: "رحلة يوم إلى الأقصر",
    summary: "Temples and tombs",
    summary_ar: null,
    description: "A long day.",
    description_ar: "يوم طويل.",
  };

  it("falls back field by field on Arabic pages", () => {
    expect(tripText(trip, "ar")).toEqual({
      title: { text: "رحلة يوم إلى الأقصر", lang: "ar" },
      summary: { text: "Temples and tombs", lang: "en" },
      description: { text: "يوم طويل.", lang: "ar" },
    });
  });

  it("is all English on English pages", () => {
    expect(tripText(trip, "en")).toEqual({
      title: { text: "Luxor day trip", lang: "en" },
      summary: { text: "Temples and tombs", lang: "en" },
      description: { text: "A long day.", lang: "en" },
    });
  });

  it("reads camel case listing rows too", () => {
    const row = { title: "Dahab", titleAr: "دهب", summary: null, summaryAr: null };
    expect(tripText(row, "ar")).toEqual({
      title: { text: "دهب", lang: "ar" },
      summary: null,
      description: null,
    });
  });
});

describe("destinationName", () => {
  it("uses the Arabic name on Arabic pages when set", () => {
    expect(destinationName({ name: "Aswan", nameAr: "أسوان" }, "ar")).toEqual({
      text: "أسوان",
      lang: "ar",
    });
  });

  it("falls back to the English name", () => {
    expect(destinationName({ name: "Aswan", nameAr: null }, "ar")).toEqual({
      text: "Aswan",
      lang: "en",
    });
  });

  it("reads the snake case trip page row", () => {
    expect(destinationName({ name: "Siwa", name_ar: "سيوة" }, "ar")).toEqual({
      text: "سيوة",
      lang: "ar",
    });
  });
});
