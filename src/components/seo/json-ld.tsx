import { type JsonLdNode, jsonLdGraph, serializeJsonLd } from "@/lib/seo/json-ld";

// Spec 0018 AC-8: the page's one structured data block (JSON-LD), as the Next.js guide renders it: a
// plain <script type="application/ld+json"> (data, never run, so the CSP does not apply), its text
// escaped by `serializeJsonLd` (no `<` survives, rule 11). The only place raw HTML is allowed (lint).
// Server component: the nodes come from the page's own server read.
export function JsonLd({ nodes }: { nodes: readonly JsonLdNode[] }) {
  if (nodes.length === 0) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdGraph(nodes)) }}
    />
  );
}
