// Showcase data for demos (owner, 2026-12-08): seeds or erases two sample agencies, two published
// trips in every destination, their photos and departures, and the destinations' photos and Arabic
// names (scripts/showcase/data.mjs). Runs through the Supabase CLI: `--local` for the local stack, or
// `--production` for the linked cloud project (checked to be Leal's), with the CLI's own login.
//
//   npm run showcase:seed -- --local | --production
//   npm run showcase:erase -- --local | --production [--with-destinations]
//
// Erase removes exactly the rows and files with the ids in data.mjs, plus anything created under the
// sample agencies afterwards (test bookings and their payments, agency logins). It must run before
// live XPay keys go in (docs/launch-checklist.md §5). `--with-destinations` also clears the
// destination photos this script set; the Arabic destination names stay.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENCIES, DESTINATIONS, PHOTO_SIZE, PHOTOS, TRIPS } from "./data.mjs";

const PROJECT_REF = "ulfnkgkmlmegqrciciqe";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
// Inside the repo (ignored by git): the CLI reads a Windows drive letter as a URL scheme, so every
// file it gets is a path relative to the repo root.
const WORK = join(ROOT, "node_modules", ".cache", "leal-showcase");
const fromRoot = (file) => relative(ROOT, file).replace(/\\/g, "/");

const [command, ...flags] = process.argv.slice(2);
const local = flags.includes("--local");
const production = flags.includes("--production");
if (!["seed", "erase"].includes(command) || local === production) {
  console.error("Usage: run.mjs <seed|erase> --local | --production [--with-destinations]");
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

/** Runs one SQL statement and returns its rows. */
function query(sql) {
  mkdirSync(WORK, { recursive: true });
  const file = join(WORK, `query-${Date.now()}.sql`);
  writeFileSync(file, sql);
  let out;
  try {
    out = supabase(["db", "query", target, "-f", fromRoot(file), "-o", "json"]);
  } catch (error) {
    const detail = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
    throw new Error(`SQL failed (a failed block changes nothing):\n${detail}`);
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

/** Uploads one file; a file already at that path (from a run that stopped part way) is kept. */
function upload(localFile, path, contentType) {
  try {
    supabase([
      "storage",
      "cp",
      fromRoot(localFile),
      `ss:///media/${path}`,
      target,
      "--experimental",
      "--content-type",
      contentType,
    ]);
  } catch (error) {
    if (!String(error.stdout).includes("KeyAlreadyExists")) throw error;
  }
}

function removeFolder(bucket, path) {
  try {
    supabase(["storage", "rm", "-r", `ss:///${bucket}/${path}`, target, "--experimental", "--yes"]);
    return true;
  } catch {
    return false; // nothing there
  }
}

/**
 * Runs statements as one `do` block: the CLI sends a single statement, and a block is atomic, so
 * either every statement takes effect or none does.
 */
function block(statements, declare = "") {
  query(
    [
      "do $showcase$",
      declare ? `declare ${declare}` : "",
      "begin",
      "perform set_config('lock_timeout', '5s', true);",
      ...statements,
      "end",
      "$showcase$;",
    ].join("\n"),
  );
}

// ---------------------------------------------------------------------------------------- SQL

const lit = (value) =>
  value === null || value === undefined ? "null" : `'${String(value).replace(/'/g, "''")}'`;
const json = (value) => `${lit(JSON.stringify(value))}::jsonb`;
const textArray = (items) =>
  items.length ? `array[${items.map(lit).join(", ")}]::text[]` : `'{}'::text[]`;
const egp = (amount) => (amount === null || amount === undefined ? "null" : String(amount * 100));
const agencyIds = AGENCIES.map((a) => lit(a.id)).join(", ");
const tripIds = TRIPS.map((t) => lit(t.id)).join(", ");

// ------------------------------------------------------------------------------------- photos

/** Fetches one photo from Unsplash's CDN, cut to PHOTO_SIZE as JPEG, cached between runs. */
async function photoFile(key) {
  const { id } = PHOTOS[key];
  const file = join(WORK, "photos", `${id}-${PHOTO_SIZE.width}x${PHOTO_SIZE.height}.jpg`);
  if (!existsSync(file)) {
    const url =
      `https://images.unsplash.com/photo-${id}?w=${PHOTO_SIZE.width}&h=${PHOTO_SIZE.height}` +
      "&fit=crop&crop=entropy&q=80&fm=jpg";
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Photo ${key} (${id}): HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const size = jpegSize(bytes);
    if (!size || size.width !== PHOTO_SIZE.width || size.height !== PHOTO_SIZE.height) {
      throw new Error(
        `Photo ${key} (${id}) is not a ${PHOTO_SIZE.width}x${PHOTO_SIZE.height} JPEG.`,
      );
    }
    if (bytes.length > 5 * 1024 * 1024) throw new Error(`Photo ${key} is over 5 MB.`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return file;
}

/** Width and height from a JPEG's start of frame marker, or null when it is not a JPEG. */
function jpegSize(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i < bytes.length - 9) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const length = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

// --------------------------------------------------------------------------------- departures

/** Cairo calendar dates: in two days, then every `every` days for twelve weeks, at most 30. */
function departureDates(every) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const start = new Date(`${today}T00:00:00Z`);
  const dates = [];
  for (let offset = 2; offset <= 86 && dates.length < 30; offset += every) {
    dates.push(new Date(start.getTime() + offset * 86400000).toISOString().slice(0, 10));
  }
  return dates;
}

// --------------------------------------------------------------------------------------- seed

async function seed() {
  const existing = query(
    `select count(*)::int as n from public.agencies where id in (${agencyIds});`,
  );
  if (existing[0]?.n > 0) {
    console.error("The showcase agencies already exist. Run erase first.");
    process.exit(1);
  }
  const destinations = Object.fromEntries(
    query("select id, slug from public.destinations;").map((row) => [row.slug, row.id]),
  );
  for (const d of DESTINATIONS) {
    if (!destinations[d.slug]) throw new Error(`Destination ${d.slug} does not exist.`);
  }

  // Files first: the database checks each file is in storage before it accepts the row.
  const files = [];
  for (const d of DESTINATIONS) {
    files.push({ key: d.photo, path: `destinations/${destinations[d.slug]}/${d.file}.jpg` });
  }
  for (const a of AGENCIES) {
    files.push({ logo: a.logo.source, path: `agencies/${a.id}/logo-${a.logo.file}.png` });
    for (const p of a.photos) files.push({ key: p.photo, path: `agencies/${a.id}/${p.file}.jpg` });
  }
  for (const t of TRIPS) {
    for (const p of t.photos) files.push({ key: p.photo, path: `trips/${t.id}/${p.file}.jpg` });
  }
  console.log(`Uploading ${files.length} files...`);
  for (const [index, f] of files.entries()) {
    const localFile = f.logo ? join(HERE, "logos", f.logo) : await photoFile(f.key);
    upload(localFile, f.path, f.logo ? "image/png" : "image/jpeg");
    if ((index + 1) % 10 === 0) console.log(`  ${index + 1}/${files.length}`);
  }

  const { width, height } = PHOTO_SIZE;
  const sql = [];
  for (const d of DESTINATIONS) {
    sql.push(
      `update public.destinations set name_ar = ${lit(d.nameAr)}, image_path = ${lit(
        `destinations/${destinations[d.slug]}/${d.file}.jpg`,
      )} where slug = ${lit(d.slug)};`,
    );
  }
  for (const a of AGENCIES) {
    sql.push(
      `insert into public.agencies (id, slug, name, name_ar, tagline, about, office_area, founded_year, logo_path) values (${[
        a.id,
        a.slug,
        a.name,
        a.nameAr,
        a.tagline,
        a.about,
        a.officeArea,
      ]
        .map(lit)
        .join(", ")}, ${a.foundedYear}, ${lit(`agencies/${a.id}/logo-${a.logo.file}.png`)});`,
    );
    a.photos.forEach((p, position) => {
      sql.push(
        `insert into public.agency_media (agency_id, kind, storage_path, position, width, height) values (${lit(
          a.id,
        )}, 'photo', ${lit(`agencies/${a.id}/${p.file}.jpg`)}, ${position}, ${width}, ${height});`,
      );
    });
  }
  for (const t of TRIPS) {
    const i = t.inclusions;
    const extras = t.extraCosts.map((c) => ({
      label: c.label,
      mandatory: c.mandatory,
      per: c.per,
      ...(c.amountEgp ? { amount_piasters: c.amountEgp * 100 } : {}),
    }));
    sql.push(
      `insert into public.trips (id, agency_id, destination_id, slug, title, title_ar, summary, summary_ar, description, description_ar, price_per_person_piasters, child_price_per_person_piasters, child_max_age, duration_hours, duration_days, duration_nights, incl_transport, incl_guide, incl_meals, incl_accommodation, incl_equipment, incl_entry_tickets, included_other, not_included_other, itinerary, extra_costs, pickup_area, pickup_instructions, is_featured) values (${[
        lit(t.id),
        lit(t.agency),
        `(select id from public.destinations where slug = ${lit(t.destination)})`,
        lit(t.slug),
        lit(t.title),
        lit(t.titleAr),
        lit(t.summary),
        lit(t.summaryAr),
        lit(t.description),
        lit(t.descriptionAr),
        egp(t.priceEgp),
        egp(t.child?.priceEgp),
        t.child ? String(t.child.maxAge) : "null",
        t.durationHours ?? "null",
        t.durationDays ?? "null",
        t.durationNights ?? "null",
        lit(i.transport),
        lit(i.guide),
        lit(i.meals),
        lit(i.accommodation),
        lit(i.equipment),
        lit(i.entry_tickets),
        textArray(t.includedOther),
        textArray(t.notIncludedOther),
        json(t.itinerary),
        json(extras),
        lit(t.pickupArea),
        lit(t.pickupInstructions),
        t.featured ? "true" : "false",
      ].join(", ")});`,
    );
    t.photos.forEach((p, position) => {
      sql.push(
        `insert into public.trip_media (trip_id, kind, storage_path, position, width, height) values (${lit(
          t.id,
        )}, 'photo', ${lit(`trips/${t.id}/${p.file}.jpg`)}, ${position}, ${width}, ${height});`,
      );
    });
  }
  // Inserted trips are drafts (the database's rule); publishing needs the photos above.
  sql.push(`update public.trips set status = 'published' where id in (${tripIds});`);
  for (const t of TRIPS) {
    const { every, time, seats } = t.departures;
    const values = departureDates(every).map(
      (date) =>
        `(${lit(t.id)}, (date ${lit(date)} + time ${lit(time)}) at time zone 'Africa/Cairo', ${seats})`,
    );
    sql.push(
      `insert into public.departures (trip_id, departs_at, allocated_seats) values ${values.join(", ")};`,
    );
  }
  sql.push(
    "insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value) " +
      `values (null, 'system', 'system.showcase_seed', 'system', 'showcase', null, jsonb_build_object('agencies', ${AGENCIES.length}, 'trips', ${TRIPS.length}, 'run_by', session_user, 'decision', 'owner 2026-12-08: sample listings for demos'));`,
  );
  block(sql);
  const [result] = query(
    `select (select count(*) from public.agencies where id in (${agencyIds}))::int as agencies, ` +
      `(select count(*) from public.trips where id in (${tripIds}) and status = 'published')::int as published_trips, ` +
      `(select count(*) from public.trip_media where trip_id in (${tripIds}))::int as trip_photos, ` +
      `(select count(*) from public.departures where trip_id in (${tripIds}))::int as departures, ` +
      "(select count(*) from public.destinations where image_path is not null)::int as destination_photos;",
  );
  console.log("Seeded:", result);
}

// -------------------------------------------------------------------------------------- erase

const ERASE_TABLES = [
  ["payment_events", "payment_id in (select id from sc_payments)"],
  [
    "refunds",
    "booking_id in (select id from sc_bookings) or payment_id in (select id from sc_payments)",
  ],
  [
    "settlements",
    "booking_id in (select id from sc_bookings) or agency_id in (select id from sc_agencies)",
  ],
  ["cancellation_requests", "booking_id in (select id from sc_bookings)"],
  // Spec 0022: the showcase never seeds a review, but a demo booking completed and reviewed would.
  [
    "review_replies",
    "review_id in (select id from public.reviews where booking_id in (select id from sc_bookings))",
  ],
  ["reviews", "booking_id in (select id from sc_bookings)"],
  ["review_requests", "booking_id in (select id from sc_bookings)"],
  ["booking_link_uses", "booking_id in (select id from sc_bookings)"],
  ["booking_notes", "booking_id in (select id from sc_bookings)"],
  ["booking_travelers", "booking_id in (select id from sc_bookings)"],
  ["payments", "id in (select id from sc_payments)"],
  ["bookings", "id in (select id from sc_bookings)"],
  ["departures", "trip_id in (select id from sc_trips)"],
  ["trip_media", "trip_id in (select id from sc_trips)"],
  ["trips", "id in (select id from sc_trips)"],
  ["agency_media", "agency_id in (select id from sc_agencies)"],
  ["agency_contacts", "agency_id in (select id from sc_agencies)"],
  ["agency_verification_items", "agency_id in (select id from sc_agencies)"],
  ["agency_verifications", "agency_id in (select id from sc_agencies)"],
];

function erase() {
  const withDestinations = flags.includes("--with-destinations");
  const sql = [
    "create temp table sc_agencies on commit drop as " +
      `select id from public.agencies where id in (${agencyIds});`,
    "create temp table sc_trips on commit drop as " +
      `select id from public.trips where id in (${tripIds}) or agency_id in (select id from sc_agencies);`,
    "create temp table sc_bookings on commit drop as select id from public.bookings " +
      "where agency_id in (select id from sc_agencies) or trip_id in (select id from sc_trips);",
    "create temp table sc_payments on commit drop as " +
      "select id from public.payments where booking_id in (select id from sc_bookings);",
    "create temp table sc_staff on commit drop as " +
      "select user_id from public.staff_members where agency_id in (select id from sc_agencies);",
    "select jsonb_build_object(" +
      "'agencies', (select count(*) from sc_agencies), 'trips', (select count(*) from sc_trips), " +
      "'departures', (select count(*) from public.departures where trip_id in (select id from sc_trips)), " +
      "'bookings', (select count(*) from sc_bookings), 'payments', (select count(*) from sc_payments), " +
      "'agency logins', (select count(*) from sc_staff)) into erased;",
  ];
  // The guards that keep these records permanent in normal use are off for each delete only, as in
  // the G3 wipe (scripts/g3/2-wipe.sql); the whole run is one transaction.
  for (const [table, where] of ERASE_TABLES) {
    sql.push(
      `alter table public.${table} disable trigger user;`,
      `delete from public.${table} where ${where};`,
      `alter table public.${table} enable trigger user;`,
    );
  }
  sql.push(
    "alter table public.staff_members disable trigger user;",
    "delete from auth.users where id in (select user_id from sc_staff);",
    "alter table public.staff_members enable trigger user;",
    "alter table public.agencies disable trigger user;",
    "delete from public.agencies where id in (select id from sc_agencies);",
    "alter table public.agencies enable trigger user;",
  );
  if (withDestinations) {
    for (const d of DESTINATIONS) {
      sql.push(
        `update public.destinations set image_path = null where slug = ${lit(d.slug)} ` +
          `and image_path = 'destinations/' || id::text || ${lit(`/${d.file}.jpg`)};`,
      );
    }
  }
  sql.push(
    "insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value) " +
      "values (null, 'system', 'system.showcase_erase', 'system', 'showcase', erased, " +
      `jsonb_build_object('run_by', session_user, 'with_destinations', ${withDestinations}));`,
    "if exists (select 1 from pg_trigger t where t.tgrelid = any (array[" +
      [...ERASE_TABLES.map(([t]) => t), "staff_members", "agencies"]
        .map((t) => `'public.${t}'::regclass`)
        .join(", ") +
      "]) and not t.tgisinternal and t.tgenabled = 'D') then " +
      "raise exception 'A trigger is still off: nothing was changed.'; end if;",
  );
  block(sql, "erased jsonb;");
  const [result] = query(
    "select old_value as erased from public.audit_log where action = 'system.showcase_erase' " +
      "order by id desc limit 1;",
  );
  console.log("Erased rows:", result?.erased);

  let removed = 0;
  for (const a of AGENCIES) {
    if (removeFolder("media", `agencies/${a.id}`)) removed += 1;
    removeFolder("verification", a.id);
  }
  for (const t of TRIPS) if (removeFolder("media", `trips/${t.id}`)) removed += 1;
  if (withDestinations) {
    const destinations = query("select id, slug from public.destinations;");
    for (const d of DESTINATIONS) {
      const row = destinations.find((r) => r.slug === d.slug);
      if (row) {
        try {
          supabase([
            "storage",
            "rm",
            `ss:///media/destinations/${row.id}/${d.file}.jpg`,
            target,
            "--experimental",
            "--yes",
          ]);
        } catch {
          // already gone
        }
      }
    }
  }
  console.log(`Removed ${removed} storage folders.`);
}

if (command === "seed") await seed();
else erase();
// A fingerprint of the data, so a run's output says which version of data.mjs it used.
console.log(
  "Data version:",
  createHash("sha256")
    .update(readFileSync(join(HERE, "data.mjs")))
    .digest("hex")
    .slice(0, 12),
);
