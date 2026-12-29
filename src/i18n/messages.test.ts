import { createTranslator, IntlErrorCode, type IntlError } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

// A message next-intl cannot parse renders as its own key (an unescaped `<` reads as a tag): every
// message in both languages must parse. Missing values and rich text tags are not checked here.

type Tree = { [key: string]: string | Tree };

function keysOf(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : keysOf(value, path);
  });
}

describe.each([
  ["en", en],
  ["ar", ar],
] as const)("messages/%s.json", (locale, messages) => {
  it("parses every message", () => {
    const invalid: string[] = [];
    const t = createTranslator({
      locale,
      messages,
      onError: (error: IntlError) => {
        if (error.code === IntlErrorCode.INVALID_MESSAGE) invalid.push(error.message);
      },
    });
    for (const key of keysOf(messages as Tree)) t(key as never);
    expect(invalid).toEqual([]);
  });
});

// A key only one language has shows as its raw name to the other language's visitors. The admin pages
// are English only; a heading's last words are optional, and the page asks for them with `t.has`.
it("customer texts exist in both languages", () => {
  const OPTIONAL = ["destinations.title.after"];
  const customerKeys = (tree: Tree) =>
    keysOf(tree).filter((key) => !key.startsWith("admin.") && !OPTIONAL.includes(key));
  expect(customerKeys(ar as Tree).sort()).toEqual(customerKeys(en as Tree).sort());
});
