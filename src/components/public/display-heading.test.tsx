import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayHeading, headingText, headingWords } from "./display-heading";

describe("DisplayHeading (spec 0013 AC-3, AC-8)", () => {
  it("joins the parts into one sentence", () => {
    expect(headingText({ before: "Trips worth ", accent: "taking", after: " in Egypt" })).toBe(
      "Trips worth taking in Egypt",
    );
    expect(headingText({ accent: "Only" })).toBe("Only");
  });

  it("numbers words in reading order and marks the accent", () => {
    expect(headingWords({ before: "Trips worth", accent: "taking now", after: "here" })).toEqual([
      { word: "Trips", accent: false, i: 0 },
      { word: "worth", accent: false, i: 1 },
      { word: "taking", accent: true, i: 2 },
      { word: "now", accent: true, i: 3 },
      { word: "here", accent: false, i: 4 },
    ]);
  });

  it("splits Arabic on spaces only, keeping each word whole", () => {
    const words = headingWords({ before: "رحلات تستحق", accent: "التجربة" });
    expect(words.map((w) => w.word)).toEqual(["رحلات", "تستحق", "التجربة"]);
  });

  it("names a revealed heading with the whole sentence and hides the word spans", () => {
    const html = renderToStaticMarkup(
      <DisplayHeading as="h1" parts={{ before: "See", accent: "Egypt" }} reveal />,
    );
    expect(html).toContain('aria-label="See Egypt"');
    expect(html).toContain('data-reveal=""');
    expect(html).toContain('<span aria-hidden="true">');
    expect(html).toMatch(/--i:1/);
  });

  it("renders plain text with the accent span when not revealed", () => {
    const html = renderToStaticMarkup(
      <DisplayHeading parts={{ before: "Book", accent: "with care", after: "today" }} />,
    );
    expect(html).not.toContain("aria-label");
    expect(html).toContain("Book <span");
    expect(html).toContain("with care</span> today");
  });
});
