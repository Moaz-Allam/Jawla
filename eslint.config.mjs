import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Rule 4 (project-overview §4): one door per risky system. These rules make a second door a lint error.
const secretKeyNames = ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

const singleDoorRules = {
  "no-restricted-syntax": [
    "error",
    ...secretKeyNames.map((name) => ({
      selector: `MemberExpression[property.name='${name}']`,
      message: `${name} may only be read in src/lib/supabase/admin.ts (rule 4).`,
    })),
  ],
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: ["@/lib/payments/*", "**/lib/payments/*"],
          message: "Import payments only from '@/lib/payments' (rule 4: single door).",
        },
        {
          group: ["@/lib/email/*", "**/lib/email/*"],
          message: "Import email only from '@/lib/email' (rule 4: single door).",
        },
      ],
      paths: [
        {
          name: "@supabase/supabase-js",
          importNames: ["createClient"],
          message: "Create Supabase clients only in src/lib/supabase/ (rule 4).",
        },
      ],
    },
  ],
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["**/*.{ts,tsx,js,jsx,mjs}"], rules: singleDoorRules },
  // Inside a door, its own internals and secrets are allowed.
  {
    files: ["src/lib/supabase/admin.ts"],
    rules: { "no-restricted-syntax": "off", "no-restricted-imports": "off" },
  },
  { files: ["src/lib/supabase/**"], rules: { "no-restricted-imports": "off" } },
  { files: ["src/lib/payments/**", "src/lib/email/**"], rules: { "no-restricted-imports": "off" } },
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
