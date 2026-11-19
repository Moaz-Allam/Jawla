import { describe, expect, it } from "vitest";
import ar from "../../../messages/ar.json";

// Spec 0007 AC-14: Arabic portal messages show numbers the page formats itself (Western digits). The
// plural count only picks the form: a `#` or a plural argument printed as text would let the message
// format the number with the Arabic locale, which can turn into Arabic-Indic digits.

type Tree = { [key: string]: string | Tree };

function strings(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value]] : strings(value, `${prefix}${key}.`),
  );
}

describe("Arabic portal messages", () => {
  const entries = strings((ar as unknown as { portal: Tree }).portal, "portal.");

  it("never print a number through #", () => {
    expect(entries.filter(([, text]) => text.includes("#")).map(([key]) => key)).toEqual([]);
  });

  it("never print a plural argument as text", () => {
    const leaks = entries.filter(([, text]) => {
      const plurals = [...text.matchAll(/\{(\w+), plural,/g)].map((match) => match[1]!);
      return plurals.some((name) =>
        text.replace(new RegExp(`\{${name}, plural,`, "g"), "").includes(`{${name}}`),
      );
    });
    expect(leaks.map(([key]) => key)).toEqual([]);
  });
});
