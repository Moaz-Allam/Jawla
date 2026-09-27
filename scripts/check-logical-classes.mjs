#!/usr/bin/env node
// Fails on physical-direction Tailwind classes in src/ so RTL (Arabic) works by construction
// (spec 0001, AC-18). Use logical classes: ms-/me-/ps-/pe-/start-/end-/text-start/rounded-s-...

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Tailwind spacing/position values: numbers/fractions, px, auto, full, [arbitrary], (--css-var).
const VALUE = String.raw`(?:\d[\w./]*|px|auto|full|\[[^\]\s]+\]|\([^)\s]+\))`;
const PHYSICAL = new RegExp(
  String.raw`(?<![\w-])-?(?:` +
    String.raw`(?:ml|mr|pl|pr|left|right|scroll-m[lr]|scroll-p[lr])-${VALUE}` +
    String.raw`|(?:border|rounded)-[lr](?:-[\w[\].%/-]+)?` +
    String.raw`|rounded-(?:tl|tr|bl|br)(?:-[\w[\].%/-]+)?` +
    String.raw`|(?:text|float|clear)-(?:left|right)` +
    String.raw`)(?![\w-])`,
  "g",
);

const SUGGEST = {
  ml: "ms",
  mr: "me",
  pl: "ps",
  pr: "pe",
  left: "start",
  right: "end",
  "text-left": "text-start",
  "text-right": "text-end",
};

/** Returns the physical-direction class tokens found in `text`. */
export function findPhysicalClasses(text) {
  return [...text.matchAll(PHYSICAL)].map((m) => m[0]);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|jsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  let problems = 0;
  for (const file of walk(join(root, "src"))) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const cls of findPhysicalClasses(line)) {
          problems++;
          const base = cls.replace(/^-/, "").split("-")[0];
          const hint = SUGGEST[cls] ?? SUGGEST[base];
          console.error(
            `${relative(root, file)}:${i + 1}  "${cls}" is physical${hint ? `; use "${hint}-…"` : ""}`,
          );
        }
      });
  }
  if (problems) {
    console.error(`\n${problems} physical-direction class(es). Use logical classes for RTL.`);
    process.exit(1);
  }
  console.log("RTL check: no physical-direction classes in src/.");
}
