import { describe, expect, it } from "vitest";
import { legalDocument, legalSections } from "./content";

// The owner's documents load, in both languages, with the structure the Word files had.

function text(runs: readonly { text: string }[]) {
  return runs.map((run) => run.text).join("");
}

describe("legal documents", () => {
  it("has an English and an Arabic version of each, with the same section count", () => {
    for (const kind of ["terms", "privacy"] as const) {
      const en = legalDocument(kind, "en");
      const ar = legalDocument(kind, "ar");
      const headings = (blocks: typeof en.blocks) => blocks.filter((b) => b.type === "h2").length;
      expect(headings(en.blocks)).toBe(headings(ar.blocks));
    }
    expect(legalDocument("terms", "en").blocks.filter((b) => b.type === "h2")).toHaveLength(48);
    expect(legalDocument("privacy", "en").blocks.filter((b) => b.type === "h2")).toHaveLength(18);
  });

  it("keeps the titles and key clauses word for word", () => {
    expect(legalDocument("terms", "en").title).toBe("LEAL TERMS AND CONDITIONS");
    expect(legalDocument("privacy", "en").title).toBe("LEAL PRIVACY POLICY");
    expect(legalDocument("privacy", "ar").title).toBe("سياسة الخصوصية لمنصة LEAL");
    const terms = legalDocument("terms", "en").blocks.map((b) => text(b.runs));
    expect(terms).toContain("16.1 Cancellation at least 24 hours before departure");
    expect(terms).toContain("16.5 How to request cancellation.");
    expect(terms.join("\n")).toContain(
      "If the Customer cancels at least 24 hours before the scheduled Departure Time, the Customer is eligible for a 100% refund of the amount paid for the cancelled Booking.",
    );
  });

  it("carries the owner's reviews paragraphs in both languages (spec 0022 AC-12)", () => {
    const paragraphs = (kind: "terms" | "privacy", locale: "en" | "ar") =>
      legalDocument(kind, locale).blocks.map((b) => text(b.runs));
    const terms = paragraphs("terms", "en");
    const reviews = terms.findIndex((t) => t.startsWith("Reviews. After a completed trip"));
    // At the end of section 29, before section 30.
    expect(terms[reviews + 1]).toBe("30. INTELLECTUAL PROPERTY");
    expect(terms[reviews]).toContain("Leal never hides a review for being negative.");
    expect(paragraphs("terms", "ar").some((t) => t.startsWith("التقييمات. بعد انتهاء رحلة"))).toBe(
      true,
    );
    const privacy = paragraphs("privacy", "en").find((t) => t.startsWith("Reviews. If you post"));
    expect(privacy).toContain("Agencies see the same public review and nothing more about you.");
    expect(
      paragraphs("privacy", "ar").some((t) => t.startsWith("التقييمات. إذا نشرت تقييمًا")),
    ).toBe(true);
  });

  it("has no empty text and keeps the line breaks of the version lines", () => {
    for (const kind of ["terms", "privacy"] as const) {
      for (const locale of ["en", "ar"] as const) {
        for (const block of legalDocument(kind, locale).blocks) {
          expect(text(block.runs).trim()).not.toBe("");
        }
      }
    }
    const first = legalDocument("terms", "en").blocks[0];
    expect(first?.runs.filter((run) => run.text === "\n")).toHaveLength(3);
  });

  it("groups consecutive list items into one list", () => {
    const sections = legalSections([
      { type: "p", runs: [{ text: "By completing a Booking, you confirm that:" }] },
      { type: "li", runs: [{ text: "one;" }] },
      { type: "li", runs: [{ text: "two." }] },
      { type: "h2", runs: [{ text: "Next" }] },
      { type: "li", runs: [{ text: "three" }] },
    ]);
    expect(sections.map((section) => section.kind)).toEqual([
      "paragraph",
      "list",
      "heading",
      "list",
    ]);
    expect(sections[1]).toEqual({ kind: "list", items: [[{ text: "one;" }], [{ text: "two." }]] });
  });
});
