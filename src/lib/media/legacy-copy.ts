import "server-only";
import { MEDIA_PUBLIC_PATH } from "@/lib/media/image-config";
import {
  headR2Object,
  isSafeKey,
  type R2Settings,
  type StoredObject,
  signUpload,
} from "@/lib/storage/r2";

// Spec 0027, the move to R2 (2026-12-22): files uploaded to the old Supabase `media` bucket after
// the first copy (2026-12-12) are not in R2 yet. This copies every file the site still uses from the
// old public bucket to R2 under the same key, server to server, so no key or file passes through a
// browser. It only adds: a file already in R2 is left alone (the signed PUT carries
// `If-None-Match: *`), and nothing in the database changes (the migration already recorded these
// files as confirmed). Run by an admin from the admin Home page; running it again copies nothing.

export type LegacyCopyResult = {
  /** Files the site uses. */
  checked: number;
  /** Copied to R2 now. */
  copied: number;
  /** Already in R2. */
  present: number;
  /** Not in the old bucket either: nothing to copy. */
  missing: number;
  /** Could not be copied (logged by the caller); running again retries them. */
  failed: number;
};

/** The types the site stores; anything else in the old bucket is never copied. */
const COPY_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4"]);
/** The largest file the site stores (a 25 MiB video). */
const MAX_BYTES = 26214400;
const PARALLEL = 4;

export type LegacyCopyDeps = {
  fetch: typeof fetch;
  head: (key: string, settings: R2Settings) => Promise<StoredObject | null>;
};

const defaultDeps: LegacyCopyDeps = { fetch, head: headR2Object };

/** The old bucket's public address of one key, each path segment encoded. */
export function legacyMediaUrl(supabaseUrl: string, key: string): string {
  const base = supabaseUrl.replace(/\/+$/, "");
  return `${base}${MEDIA_PUBLIC_PATH}${key.split("/").map(encodeURIComponent).join("/")}`;
}

async function copyOne(
  key: string,
  supabaseUrl: string,
  settings: R2Settings,
  deps: LegacyCopyDeps,
): Promise<"copied" | "present" | "missing" | "failed"> {
  const stored = await deps.head(key, settings);
  if (stored && stored.size > 0) return "present";

  const source = await deps.fetch(legacyMediaUrl(supabaseUrl, key), { cache: "no-store" });
  if (source.status === 404 || source.status === 400) return "missing";
  if (!source.ok) return "failed";
  const contentType = source.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!COPY_TYPES.has(contentType)) return "failed";
  const body = new Uint8Array(await source.arrayBuffer());
  if (body.byteLength < 1 || body.byteLength > MAX_BYTES) return "failed";

  const upload = signUpload(key, contentType, body.byteLength, settings);
  const put = await deps.fetch(upload.url, {
    method: "PUT",
    headers: upload.headers,
    body,
    cache: "no-store",
  });
  // 412: another copy stored it first (If-None-Match: *); it is there either way.
  if (put.status === 412) return "present";
  return put.ok ? "copied" : "failed";
}

/** Copies each key missing in R2 from the old bucket; a few at a time. */
export async function copyLegacyMediaFiles(
  keys: string[],
  supabaseUrl: string,
  settings: R2Settings,
  deps: LegacyCopyDeps = defaultDeps,
): Promise<LegacyCopyResult> {
  const unique = [...new Set(keys)].filter(isSafeKey);
  const result: LegacyCopyResult = {
    checked: unique.length,
    copied: 0,
    present: 0,
    missing: 0,
    failed: 0,
  };
  let next = 0;
  async function worker() {
    while (next < unique.length) {
      const key = unique[next];
      next += 1;
      if (key === undefined) return;
      let outcome: Awaited<ReturnType<typeof copyOne>>;
      try {
        outcome = await copyOne(key, supabaseUrl, settings, deps);
      } catch {
        outcome = "failed";
      }
      result[outcome] += 1;
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, unique.length) }, worker));
  return result;
}
