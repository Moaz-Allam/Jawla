// `npm run build`. Runs `next build`, with webpack in place of Turbopack on Hostinger.
// Hostinger's builder (64 visible cores) stopped three times on 2026-12-21 at "Creating an
// optimized production build" until its 15 minute limit, with no error, also with Turbopack's
// threads capped. The webpack build finishes in under 2 minutes here. Hostinger is the only
// place that sets DEPLOY_ENV without VERCEL (see src/lib/site.ts), so Vercel, CI and local
// builds keep Turbopack.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const onHostinger = Boolean(process.env.DEPLOY_ENV) && !process.env.VERCEL;
const args = ["build", ...(onHostinger ? ["--webpack"] : []), ...process.argv.slice(2)];

if (onHostinger) console.log("[build] DEPLOY_ENV set outside Vercel: building with webpack");
const result = spawnSync(process.execPath, [nextBin, ...args], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
