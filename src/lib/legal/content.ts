import { z } from "zod";
import type { AppLocale } from "@/i18n/routing";
import cancellation from "@/content/legal/cancellation.json";
import privacy from "@/content/legal/privacy.json";
import terms from "@/content/legal/terms.json";

// The owner's legal documents (Privacy Policy v1.0, Customer Terms and Conditions v1.2, effective
// 6 November 2026; Terms v1.3 changed section 7 on 22 December 2026, v1.4 added section 10.1 on promo codes and v1.5 section 10.2 on add-ons priced by nationality, both on 30 December 2026, and v1.6 a paragraph on add-on prices in dollars or euros to 10.2 on 31 December 2026), converted from the owner's Word files word for word: an English and an Arabic
// version each. Draft and review notes removed at the owner's request (2026-12-21). Rendered as escaped text only (rule 11); links and emails stay plain text.

const run = z.object({ text: z.string().min(1), bold: z.literal(true).optional() });
const block = z.object({
  type: z.enum(["h2", "h3", "p", "li"]),
  runs: z.array(run).min(1),
});
const version = z.object({ title: z.string().min(1), blocks: z.array(block).min(1) });
const document = z.object({ en: version, ar: version });

export type LegalKind = "terms" | "privacy" | "cancellation";
export type LegalRun = z.infer<typeof run>;
export type LegalBlock = z.infer<typeof block>;
export type LegalVersion = z.infer<typeof version>;

const extract = z.object({
  sections: z.array(z.string().regex(/^\d+$/)).min(1),
  en: z.object({ title: z.string().min(1), intro: z.string().min(1) }),
  ar: z.object({ title: z.string().min(1), intro: z.string().min(1) }),
});

const TERMS = document.parse(terms);

/**
 * The Cancellation and Refund Policy (owner 2026-12-21): the Terms' own cancellation and refund
 * sections, word for word, under a title and one line saying the Terms govern. Never a second text
 * that could drift from the Terms (rule 2).
 */
function termsSections(version: LegalVersion, numbers: readonly string[]): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let keep = false;
  for (const block of version.blocks) {
    if (block.type === "h2") {
      const number = block.runs
        .map((run) => run.text)
        .join("")
        .match(/^(\d+)\./)?.[1];
      keep = number !== undefined && numbers.includes(number);
    }
    if (keep) blocks.push(block);
  }
  return blocks;
}

function cancellationPolicy(): z.infer<typeof document> {
  const source = extract.parse(cancellation);
  const version = (locale: AppLocale): LegalVersion => {
    const blocks = termsSections(TERMS[locale], source.sections);
    const headings = blocks.filter((block) => block.type === "h2").length;
    if (headings !== source.sections.length) {
      throw new Error(
        `Cancellation policy: ${headings} of ${source.sections.length} Terms sections found (${locale}).`,
      );
    }
    return {
      title: source[locale].title,
      blocks: [{ type: "p", runs: [{ text: source[locale].intro }] }, ...blocks],
    };
  };
  return { en: version("en"), ar: version("ar") };
}

const DOCUMENTS: Record<LegalKind, z.infer<typeof document>> = {
  terms: TERMS,
  privacy: document.parse(privacy),
  cancellation: cancellationPolicy(),
};

/** The day both documents took effect; the sitemap's last modified date. */
export const LEGAL_EFFECTIVE_DATE = "2026-11-06";

/** Terms v1.6 (owner 2026-12-31, spec 0039: 10.2, add-on prices in dollars or euros; v1.5 2026-12-30: section 10.2, add-ons by nationality; v1.4 section 10.1, promo codes; v1.3 2026-12-22: section 7); the terms page's last modified date. */
export const TERMS_UPDATED_DATE = "2026-12-31";

/** Paths of the legal pages, unprefixed (English) form. */
export const LEGAL_PATHS: Record<LegalKind, string> = {
  terms: "/terms",
  privacy: "/privacy",
  cancellation: "/cancellation-policy",
};

export function legalDocument(kind: LegalKind, locale: AppLocale): LegalVersion {
  return DOCUMENTS[kind][locale];
}

/** Blocks grouped for rendering: consecutive list items become one list. */
export type LegalSection =
  | { kind: "heading"; level: 2 | 3; runs: LegalRun[] }
  | { kind: "paragraph"; runs: LegalRun[] }
  | { kind: "list"; items: LegalRun[][] };

export function legalSections(blocks: readonly LegalBlock[]): LegalSection[] {
  const sections: LegalSection[] = [];
  for (const item of blocks) {
    if (item.type === "li") {
      const last = sections.at(-1);
      if (last?.kind === "list") last.items.push(item.runs);
      else sections.push({ kind: "list", items: [item.runs] });
    } else if (item.type === "p") {
      sections.push({ kind: "paragraph", runs: item.runs });
    } else {
      sections.push({ kind: "heading", level: item.type === "h2" ? 2 : 3, runs: item.runs });
    }
  }
  return sections;
}
