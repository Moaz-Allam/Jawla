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
    // Spec 0032: promo codes, at the end of section 10, before section 11.
    const promo = terms.indexOf("10.1 Promo codes");
    expect(terms[promo + 3]).toBe("10.2 Optional add-ons and prices by nationality");
    // Spec 0034: add-ons priced by each traveler's nationality, checked on the day, before section 11.
    expect(terms[promo + 5]).toContain("charge that traveler the difference on the day");
    // Spec 0039: add-on prices in dollars or euros are charged in pounds, fixed when chosen.
    expect(terms[promo + 6]).toContain("converted at the exchange rate shown at checkout");
    expect(terms[promo + 7]).toBe("11. PRICING ERRORS");
    expect(terms[promo + 2]).toContain("Leal pays the discount");
    expect(legalDocument("terms", "ar").blocks.map((b) => text(b.runs))).toContain(
      "10.1 أكواد الخصم",
    );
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

  it("says what a custom trip request collects, who gets it, and when it goes (spec 0033)", () => {
    const paragraph = (locale: "en" | "ar", start: string) =>
      legalDocument("privacy", locale)
        .blocks.map((block) => text(block.runs))
        .find((t) => t.startsWith(start));
    expect(paragraph("en", "Custom trips.")).toContain("without your name, email address or phone");
    expect(paragraph("en", "Custom trips.")).toContain("its offers 10 days later");
    expect(paragraph("ar", "رحلات حسب الطلب.")).toContain("أعمار الأطفال");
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
    expect(first?.runs.filter((run) => run.text === "\n")).toHaveLength(2);
  });

  it("carries no draft or review notes (owner 2026-12-21)", () => {
    for (const kind of ["terms", "privacy", "cancellation"] as const) {
      for (const locale of ["en", "ar"] as const) {
        const all = legalDocument(kind, locale)
          .blocks.map((b) => text(b.runs))
          .join("\n");
        expect(all).not.toMatch(/draft|legal review|before publication|production/i);
        expect(all).not.toMatch(/مسودة|قبل النشر|المراجعة القانونية/);
      }
    }
  });

  it("builds the cancellation policy from the Terms' own sections, word for word", () => {
    for (const locale of ["en", "ar"] as const) {
      const policy = legalDocument("cancellation", locale).blocks;
      const terms = legalDocument("terms", locale).blocks;
      const headings = policy.filter((b) => b.type === "h2").map((b) => text(b.runs));
      expect(headings.map((h) => h.split(".")[0])).toEqual(["16", "17", "18", "20", "21"]);
      // Every block after the intro is a block of the Terms, in the same order.
      const start = terms.findIndex((b) => text(b.runs) === headings[0]);
      expect(policy.slice(1, 1 + 34)).toEqual(terms.slice(start, start + 34));
      expect(policy.slice(1).every((b) => terms.includes(b))).toBe(true);
    }
    expect(legalDocument("cancellation", "en").title).toBe("LEAL CANCELLATION AND REFUND POLICY");
    const en = legalDocument("cancellation", "en").blocks.map((b) => text(b.runs));
    expect(en).toContain("16.1 Cancellation at least 24 hours before departure");
    expect(en).toContain("21. REFUNDS");
    expect(en).not.toContain("19. CHANGES TO AN EXPERIENCE");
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
