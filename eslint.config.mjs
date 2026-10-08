import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Rule 4 (project-overview §4): one door per risky system. These rules make a second door a lint error.
const secretKeyNames = ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

// Any mention of a secret key name: process.env.X, process.env["X"], `X`, const { X } = process.env.
const secretKeySyntax = secretKeyNames.flatMap((name) => {
  const message = `${name} may only be read in src/lib/supabase/admin.ts (rule 4).`;
  return [
    { selector: `Identifier[name='${name}']`, message },
    { selector: `Literal[value='${name}']`, message },
    { selector: `TemplateElement[value.raw='${name}']`, message },
  ];
});

// Door internals: anything under payments/ or email/ except the door itself (index).
const doorInternals = String.raw`(^|/)(payments|email)/(?!index$)[^/]+$`;
const doorImportSyntax = {
  selector: `ImportExpression[source.value=/${doorInternals.replaceAll("/", "\\/")}/]`,
  message: "Import payments/email only from their door ('@/lib/payments', '@/lib/email') (rule 4).",
};

const doorImportPatterns = [
  {
    regex: doorInternals,
    message:
      "Import payments/email only from their door ('@/lib/payments', '@/lib/email') (rule 4).",
  },
];
const supabaseClientPath = {
  name: "@supabase/supabase-js",
  importNames: ["createClient"],
  message: "Create Supabase clients only in src/lib/supabase/ (rule 4).",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    rules: {
      "no-restricted-syntax": ["error", ...secretKeySyntax, doorImportSyntax],
      "no-restricted-imports": [
        "error",
        { patterns: doorImportPatterns, paths: [supabaseClientPath] },
      ],
    },
  },
  // admin.ts is the one place the secret key is read.
  {
    files: ["src/lib/supabase/admin.ts"],
    rules: { "no-restricted-syntax": ["error", doorImportSyntax] },
  },
  // src/lib/supabase/ may create Supabase clients, but still may not reach into other doors.
  {
    files: ["src/lib/supabase/**"],
    rules: { "no-restricted-imports": ["error", { patterns: doorImportPatterns }] },
  },
  // Inside a door, its own internals are allowed.
  {
    files: ["src/lib/payments/**", "src/lib/email/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [supabaseClientPath] }],
      "no-restricted-syntax": ["error", ...secretKeySyntax],
    },
  },
  // Files that name the keys without reading them: this config, the local-env generator.
  {
    files: ["eslint.config.mjs", "scripts/local-supabase-env.mjs"],
    rules: { "no-restricted-syntax": "off" },
  },
  // Documented exceptions (spec 0002): plain Node scripts can't load the server-only door, so they
  // create their own secret key client. db:seed and the e2e wrapper refuse non local URLs;
  // admin:create prints the target host and requires --production for a cloud project.
  // Only the secret-key and Supabase-client rules are lifted; the payments/email door rules stay.
  {
    files: ["scripts/db-seed.mjs", "scripts/admin-create.mjs"],
    rules: {
      "no-restricted-syntax": ["error", doorImportSyntax],
      "no-restricted-imports": ["error", { patterns: doorImportPatterns }],
    },
  },
  {
    files: ["scripts/e2e.mjs"],
    rules: { "no-restricted-syntax": ["error", doorImportSyntax] },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    "supabase/.temp/**",
    "src/lib/supabase/database.types.ts",
  ]),
]);
