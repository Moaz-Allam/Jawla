// Destination photos with credits (spec 0026, owner 2026-12-22): downloads each photo listed in
// data.mjs from Wikimedia Commons, shrinks it like the admin upload does (JPEG, 2400px long edge,
// at most 5 MB), uploads it to the destination's folder in the `media` bucket, and sets the
// destination's image and credit in one write. Runs through the Supabase CLI and its own login,
// like the showcase script: `--local` for the local stack, `--production` for the linked cloud
// project (checked to be Leal's).
//
//   npm run destinations:photos -- --local | --production [--replace]
//
// A destination that already has a different image is skipped unless `--replace` is given (its
// old file then stays in storage, harmless). Running it again changes nothing.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PHOTOS } from "./data.mjs";

const PROJECT_REF = "ulfnkgkmlmegqrciciqe";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
// Inside the repo (ignored by git), as the showcase script: the CLI gets paths relative to the root.
const WORK = join(ROOT, "node_modules", ".cache", "leal-destination-photos");
const fromRoot = (file) => relative(ROOT, file).replace(/\\/g, "/");
// Wikimedia asks automated clients to say who they are.
const USER_AGENT = "LealDestinationPhotos/1.0 (https://leal.world)";
const MAX_EDGE = 2400;
const MAX_BYTES = 5 * 1024 * 1024;

const flags = process.argv.slice(2);
const local = flags.includes("--local");
const production = flags.includes("--production");
const replace = flags.includes("--replace");
if (local === production) {
  console.error("Usage: run.mjs --local | --production [--replace]");
  process.exit(2);
}
const target = local ? "--local" : "--linked";

if (production) {
  const refFile = join(ROOT, "supabase", ".temp", "project-ref");
  const ref = existsSync(refFile) ? readFileSync(refFile, "utf8").trim() : "(not linked)";
  if (ref !== PROJECT_REF) {
    console.error(`Refusing: the CLI is linked to ${ref}, not Leal's project ${PROJECT_REF}.`);
    process.exit(1);
  }
}
console.log(`Target: ${local ? "local Supabase" : `production project ${PROJECT_REF}`}`);

// ------------------------------------------------------------------------------------- the CLI

function supabase(args) {
  // On Windows npx is a .cmd file, which needs a shell; quote anything with a space.
  const quoted =
    process.platform === "win32" ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args;
  return execFileSync("npx", ["supabase", ...quoted], {
    cwd: ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function query(sql) {
  mkdirSync(WORK, { recursive: true });
  const file = join(WORK, `query-${Date.now()}.sql`);
  writeFileSync(file, sql);
  let out;
  try {
    out = supabase(["db", "query", target, "-f", fromRoot(file), "-o", "json"]);
  } catch (error) {
    const detail = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
    throw new Error(`SQL failed (a failed statement changes nothing):\n${detail}`);
  }
  return parseRows(out);
}

/**
 * Rows from `supabase db query -o json`: the local stack prints `{ "boundary", "rows" }`, a linked
 * project a bare array of rows, either after the CLI's own status lines.
 */
function parseRows(out) {
  const starts = [out.indexOf("{"), out.indexOf("[")].filter((i) => i !== -1);
  if (starts.length === 0) return [];
  const parsed = JSON.parse(out.slice(Math.min(...starts)));
  return Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
}

function upload(localFile, path) {
  try {
    supabase([
      "storage",
      "cp",
      fromRoot(localFile),
      `ss:///media/${path}`,
      target,
      "--experimental",
      "--content-type",
      "image/jpeg",
    ]);
  } catch (error) {
    // A run that stopped part way left this file: keep it.
    if (!/KeyAlreadyExists|already exists/i.test(`${error.stdout}${error.stderr}`)) throw error;
  }
}

const lit = (value) =>
  value === null || value === undefined ? "null" : `'${String(value).replace(/'/g, "''")}'`;

// ------------------------------------------------------------------------------------- photos

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The original file from Commons, cached between runs; retries politely when rate limited. */
async function original(photo) {
  const file = join(WORK, "originals", photo.file.replace(/[^\w.-]/g, "_"));
  if (existsSync(file)) return readFileSync(file);
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(photo.file)}`;
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
      return bytes;
    }
    if (response.status !== 429 || attempt === 5) {
      throw new Error(`${photo.file}: HTTP ${response.status}`);
    }
    const wait = Number(response.headers.get("retry-after")) || 15 * attempt;
    console.log(`  rate limited, waiting ${wait}s...`);
    await sleep(wait * 1000);
  }
}

/** JPEG at most MAX_EDGE on its long edge and under 5 MB, like the admin's browser upload. */
async function shrink(bytes, out) {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    throw new Error("This script needs sharp, which Next.js installs: run `npm ci` first.");
  }
  for (const quality of [84, 78, 70]) {
    const jpeg = await sharp(bytes)
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    if (jpeg.length <= MAX_BYTES) {
      writeFileSync(out, jpeg);
      return;
    }
  }
  throw new Error(`${out}: still over 5 MB after shrinking.`);
}

// ---------------------------------------------------------------------------------------- run

const columns = query(
  "select count(*)::int as n from information_schema.columns " +
    "where table_schema = 'public' and table_name = 'destinations' and column_name = 'image_credit';",
);
if (columns[0]?.n !== 1) {
  console.error("The destination_image_credit migration is not on this database yet.");
  process.exit(1);
}

const rows = Object.fromEntries(
  query("select id, slug, image_path, image_credit from public.destinations;").map((row) => [
    row.slug,
    row,
  ]),
);

let done = 0;
for (const photo of PHOTOS) {
  const row = rows[photo.slug];
  if (!row) {
    console.log(`- ${photo.slug}: no such destination, skipped`);
    continue;
  }
  const path = `destinations/${row.id}/${photo.uuid}.jpg`;
  if (row.image_path === path && row.image_credit === photo.credit) {
    console.log(`- ${photo.slug}: already set`);
    continue;
  }
  if (row.image_path && row.image_path !== path && !replace) {
    console.log(`- ${photo.slug}: has its own image, skipped (--replace to change it)`);
    continue;
  }
  console.log(`- ${photo.slug}: ${photo.file}`);
  const shrunk = join(WORK, "shrunk", `${photo.uuid}.jpg`);
  if (!existsSync(shrunk)) {
    mkdirSync(dirname(shrunk), { recursive: true });
    await shrink(await original(photo), shrunk);
  }
  // The file first: the database checks it is in storage before it accepts the image.
  upload(shrunk, path);
  query(
    `update public.destinations set image_path = ${lit(path)}, image_credit = ${lit(
      photo.credit,
    )}, image_credit_url = ${lit(
      `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.file.replace(/ /g, "_"))}`,
    )} where id = ${lit(row.id)};`,
  );
  done += 1;
}
console.log(`Set ${done} destination photos.`);
