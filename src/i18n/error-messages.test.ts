import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

// Error messages a person reads (owner 2026-12-12): they say what happened and what to do next,
// never how the system failed, and the Arabic one carries the same values as the English one.

type Tree = { [key: string]: string | Tree };

function entries(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [[path, value] as [string, string]] : entries(value, path);
  });
}

// Codes an action returns, under <area>.errors (the top level `errors` holds page labels and buttons).
const isError = (key: string) => /\.errors\./.test(key);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\s*[,}]/g)].map((m) => m[1]);
const valueSet = (text: string) => [...new Set(placeholders(text))].sort().join();

const enErrors = entries(en as Tree).filter(([key]) => isError(key));
const arErrors = entries(ar as Tree).filter(([key]) => isError(key));
const enByKey = new Map(enErrors);

describe("error messages", () => {
  it.each([
    ["en", enErrors],
    ["ar", arErrors],
  ] as const)("%s: no internals and no bare 'something went wrong'", (_locale, list) => {
    const internals =
      /\b(P0001|SQLSTATE|exception|stack trace|null|undefined|NaN|RLS|supabase|postgres)\b/i;
    const vague = /^(Something went wrong|حدث خطأ ما)/;
    expect(list.filter(([, text]) => internals.test(text) || vague.test(text))).toEqual([]);
  });

  it.each([
    ["en", enErrors],
    ["ar", arErrors],
  ] as const)("%s: every message is a full sentence", (_locale, list) => {
    expect(list.filter(([, text]) => !/[.!?؟)}]$/.test(text.trim()))).toEqual([]);
  });

  it("every Arabic error has an English one with the same values", () => {
    const mismatched = arErrors.filter(([key, text]) => {
      const english = enByKey.get(key);
      return english === undefined || valueSet(english) !== valueSet(text);
    });
    expect(mismatched).toEqual([]);
  });

  it("every customer and agency error is in Arabic", () => {
    // Admin screens and the admin two step page are English only (spec 0002 AC-14); admin.errors
    // in Arabic covers the agency portal, which reuses them, and falls back to English otherwise.
    const englishOnly = /^(admin\.|twoStep\.)/;
    const arKeys = new Set(arErrors.map(([key]) => key));
    expect(enErrors.filter(([key]) => !englishOnly.test(key) && !arKeys.has(key))).toEqual([]);
  });
});
