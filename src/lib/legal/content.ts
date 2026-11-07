import { z } from "zod";
import type { AppLocale } from "@/i18n/routing";
import privacy from "@/content/legal/privacy.json";
import terms from "@/content/legal/terms.json";

// The owner's legal documents (Privacy Policy v1.0, Customer Terms and Conditions v1.2, effective
// 6 November 2026), converted from the owner's Word files word for word: an English and an Arabic
// version each. Rendered as escaped text only (rule 11); links and emails stay plain text.

const run = z.object({ text: z.string().min(1), bold: z.literal(true).optional() });
const block = z.object({
  type: z.enum(["h2", "h3", "p", "li"]),
  runs: z.array(run).min(1),
});
const version = z.object({ title: z.string().min(1), blocks: z.array(block).min(1) });
const document = z.object({ en: version, ar: version });

export type LegalKind = "terms" | "privacy";
export type LegalRun = z.infer<typeof run>;
export type LegalBlock = z.infer<typeof block>;
export type LegalVersion = z.infer<typeof version>;

const DOCUMENTS: Record<LegalKind, z.infer<typeof document>> = {
  terms: document.parse(terms),
  privacy: document.parse(privacy),
};

/** The day both documents took effect; the sitemap's last modified date. */
export const LEGAL_EFFECTIVE_DATE = "2026-11-06";

/** Paths of the legal pages, unprefixed (English) form. */
export const LEGAL_PATHS: Record<LegalKind, string> = {
  terms: "/terms",
  privacy: "/privacy",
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
