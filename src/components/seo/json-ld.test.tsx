import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd } from "./json-ld";

// Spec 0018 AC-8, rule 11 (slice review 0018 m8): the one component allowed raw HTML writes a single
// data block whose text can never close the script element, whatever an agency or admin typed.

describe("JsonLd", () => {
  it("writes one escaped ld+json block that still parses to the same data", () => {
    const title = "</script><script>alert(1)</script><!-- x";
    const html = renderToStaticMarkup(
      <JsonLd nodes={[{ "@type": "TouristTrip", name: title, description: "a < b" }]} />,
    );
    const match = /^<script type="application\/ld\+json">([\s\S]*)<\/script>$/.exec(html);
    expect(match).not.toBeNull();
    const text = match![1]!;
    expect(text).not.toContain("<");
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(JSON.parse(text)).toEqual({
      "@context": "https://schema.org",
      "@graph": [{ "@type": "TouristTrip", name: title, description: "a < b" }],
    });
  });

  it("renders nothing without nodes", () => {
    expect(renderToStaticMarkup(<JsonLd nodes={[]} />)).toBe("");
  });
});
