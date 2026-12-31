import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Rule 4 (project-overview §4): one door per risky system. These rules make a second door a lint error.

// Any mention of a guarded setting name: process.env.X, process.env["X"], `X`, const { X } = process.env.
function settingSyntax(names, place) {
  return names.flatMap((name) => {
    const message = `${name} may only be read in ${place} (rule 4).`;
    return [
      { selector: `Identifier[name='${name}']`, message },
      { selector: `Literal[value='${name}']`, message },
      { selector: `TemplateElement[value.raw='${name}']`, message },
    ];
  });
}

const secretKeySyntax = settingSyntax(
  ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
  "src/lib/supabase/admin.ts",
);
// Spec 0004 security model: XPay settings stay in the payments door, the Resend key in the email door.
const xpaySyntax = settingSyntax(
  ["XPAY_SECRET_KEY", "XPAY_WEBHOOK_SECRET", "XPAY_API_BASE"],
  "src/lib/payments/",
);
const resendSyntax = settingSyntax(["RESEND_API_KEY"], "src/lib/email/");
// Spec 0038: the AI key and its account are read only in the AI door.
const aiSyntax = settingSyntax(["WORKERS_AI_TOKEN", "WORKERS_AI_ACCOUNT_ID"], "src/lib/ai/");
// Spec 0018: the IndexNow key is public by protocol, but read from env in one module (owner).
const indexNowSyntax = settingSyntax(["INDEXNOW_KEY"], "src/lib/seo/indexnow.ts");
// Spec 0027: the R2 keys are read only in the storage door, where the bucket is only in its
// location module (not secret; next.config.ts uses it for the upload origin in the CSP).
const r2KeySyntax = settingSyntax(
  ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"],
  "src/lib/storage/r2.ts",
);
const r2LocationSyntax = settingSyntax(
  ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ENDPOINT", "R2_REGION"],
  "src/lib/storage/r2-location.ts",
);
const r2Syntax = [...r2KeySyntax, ...r2LocationSyntax];
// Spec 0037: the Google OAuth client is read only in its door.
const googleSyntax = settingSyntax(
  ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
  "src/lib/auth/google.ts",
);
// Rule 11 (spec 0018): raw HTML only in the JSON-LD component, which escapes every `<`. The JSX
// attribute, the same key in an object (spread props, createElement), and DOM HTML writes.
const rawHtmlMessage =
  "Raw HTML is refused (rule 11). Structured data goes through <JsonLd> in src/components/seo/json-ld.tsx.";
const rawHtmlSyntax = [
  "JSXAttribute[name.name='dangerouslySetInnerHTML']",
  "Property[key.name='dangerouslySetInnerHTML']",
  "Property[key.value='dangerouslySetInnerHTML']",
  "AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]",
  "CallExpression[callee.property.name='insertAdjacentHTML']",
].map((selector) => ({ selector, message: rawHtmlMessage }));
// Flat config replaces `no-restricted-syntax` in each later block, so every door block below spreads
// these back in (security review 0018).
const everywhereSyntax = [
  ...rawHtmlSyntax,
  ...indexNowSyntax,
  ...r2Syntax,
  ...aiSyntax,
  ...googleSyntax,
];

// Door internals: anything under payments/, email/, or ai/ except the door itself (index).
const doorInternals = String.raw`(^|/)(payments|email|ai)/(?!index$)[^/]+$`;
const doorImportSyntax = {
  selector: `ImportExpression[source.value=/${doorInternals.replaceAll("/", "\\/")}/]`,
  message:
    "Import payments/email/ai only from their door ('@/lib/payments', '@/lib/email', '@/lib/ai') (rule 4).",
};

const doorImportPatterns = [
  {
    regex: doorInternals,
    message:
      "Import payments/email/ai only from their door ('@/lib/payments', '@/lib/email', '@/lib/ai') (rule 4).",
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
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...r2Syntax,
        ...googleSyntax,
        ...rawHtmlSyntax,
        doorImportSyntax,
      ],
      "no-restricted-imports": [
        "error",
        { patterns: doorImportPatterns, paths: [supabaseClientPath] },
      ],
    },
  },
  // The Google door (spec 0037) and its test read the Google OAuth client settings.
  {
    files: ["src/lib/auth/google.ts", "src/lib/auth/google.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...r2Syntax,
        ...rawHtmlSyntax,
        doorImportSyntax,
      ],
    },
  },
  // The one module that reads the IndexNow key, and its tests.
  {
    files: ["src/lib/seo/indexnow.ts", "src/lib/seo/indexnow.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...r2Syntax,
        ...rawHtmlSyntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
    },
  },
  // The one component that writes raw HTML: a JSON-LD data block, escaped by serializeJsonLd.
  {
    files: ["src/components/seo/json-ld.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...r2Syntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
    },
  },
  // admin.ts is the one place the secret key is read.
  {
    files: ["src/lib/supabase/admin.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...xpaySyntax,
        ...resendSyntax,
        ...everywhereSyntax,
        doorImportSyntax,
      ],
    },
  },
  // src/lib/supabase/ may create Supabase clients, but still may not reach into other doors.
  {
    files: ["src/lib/supabase/**"],
    rules: { "no-restricted-imports": ["error", { patterns: doorImportPatterns }] },
  },
  // Inside a door, its own internals and its own settings are allowed.
  {
    files: ["src/lib/payments/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [supabaseClientPath] }],
      "no-restricted-syntax": ["error", ...secretKeySyntax, ...resendSyntax, ...everywhereSyntax],
    },
  },
  {
    files: ["src/lib/email/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [supabaseClientPath] }],
      "no-restricted-syntax": ["error", ...secretKeySyntax, ...xpaySyntax, ...everywhereSyntax],
    },
  },
  // The AI door (spec 0038).
  {
    files: ["src/lib/ai/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [supabaseClientPath] }],
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...indexNowSyntax,
        ...r2Syntax,
        ...rawHtmlSyntax,
        ...googleSyntax,
      ],
    },
  },
  // The storage door (spec 0027) reads the R2 keys, its location module the bucket's place; their
  // test names both. Every other door rule stays.
  {
    files: ["src/lib/storage/r2.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...r2LocationSyntax,
        ...rawHtmlSyntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
    },
  },
  {
    files: ["src/lib/storage/r2-location.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...r2KeySyntax,
        ...rawHtmlSyntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
    },
  },
  {
    files: ["src/lib/storage/r2.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...indexNowSyntax,
        ...rawHtmlSyntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
    },
  },
  // Files that name the keys without reading them: this config, the local-env generator. The raw
  // HTML rule still applies.
  {
    files: ["eslint.config.mjs", "scripts/local-supabase-env.mjs"],
    rules: { "no-restricted-syntax": ["error", ...rawHtmlSyntax] },
  },
  // Documented exception (spec 0015 AC-6): the owner's read only XPay account check reads the XPay
  // settings from the env file the owner passes; the Supabase and Resend rules stay.
  {
    files: [
      "scripts/xpay-check.mjs",
      "scripts/xpay-saved-cards.mjs",
      "scripts/xpay-check.test.ts",
      "scripts/xpay-saved-cards.test.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...resendSyntax,
        ...everywhereSyntax,
        doorImportSyntax,
      ],
      "no-restricted-imports": ["error", { patterns: doorImportPatterns }],
    },
  },
  // Documented exception (spec 0027): owner scripts can't load the server-only R2 door, so the
  // showcase script's R2 client reads the R2 settings from the env file the owner passes (or, for
  // --local, writes the local stand-in's); local-supabase.mjs names the stand-in's settings for
  // db:env and e2e. The Supabase, XPay, and Resend rules stay.
  {
    files: ["scripts/lib/r2.mjs", "scripts/lib/local-supabase.mjs", "scripts/r2-script.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...secretKeySyntax,
        ...xpaySyntax,
        ...resendSyntax,
        ...aiSyntax,
        ...rawHtmlSyntax,
        ...indexNowSyntax,
        ...googleSyntax,
        doorImportSyntax,
      ],
      "no-restricted-imports": ["error", { patterns: doorImportPatterns }],
    },
  },
  // Documented exceptions (spec 0002): plain Node scripts can't load the server-only door, so they
  // create their own secret key client. db:seed and the e2e wrapper refuse non local URLs;
  // admin:create and admin:reset-two-step (spec 0011) print the target host and require
  // --production for a cloud project.
  // Only the secret-key and Supabase-client rules are lifted; the payments/email door rules stay.
  {
    files: ["scripts/db-seed.mjs", "scripts/admin-create.mjs", "scripts/admin-reset-two-step.mjs"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...xpaySyntax,
        ...resendSyntax,
        ...everywhereSyntax,
        doorImportSyntax,
      ],
      "no-restricted-imports": ["error", { patterns: doorImportPatterns }],
    },
  },
  {
    files: ["scripts/e2e.mjs"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...xpaySyntax,
        ...resendSyntax,
        ...everywhereSyntax,
        doorImportSyntax,
      ],
    },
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
