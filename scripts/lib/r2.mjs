// Cloudflare R2 for owner scripts (spec 0021): uploads and deletes media files with SigV4 signed
// requests, as the app does in src/lib/storage/r2.ts (which scripts cannot import: it is
// server-only TypeScript). The same AWS example vector tests both signers. Never prints a key.
//
// Settings: `--local` uses local Supabase Storage's S3 endpoint (the stand-in, ./local-supabase.mjs);
// a cloud run reads R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET from an env
// file the owner names, or from the shell.

import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const hmac = (key, value) => createHmac("sha256", key).update(value, "utf8").digest();
const sha256Hex = (value) => createHash("sha256").update(value, "utf8").digest("hex");

function encode(value, keepSlash = false) {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%2F/g, keepSlash ? "/" : "%2F");
}

/** SigV4 query signing (UNSIGNED-PAYLOAD), the same algorithm as presignSigV4 in the app. */
export function presign({
  method,
  host,
  path,
  region,
  service = "s3",
  accessKeyId,
  secretAccessKey,
  expiresSeconds = 300,
  now = new Date(),
  protocol = "https:",
  query: extra = {},
  headers: extraHeaders = {},
}) {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const date = stamp.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const headers = { host };
  for (const [name, value] of Object.entries(extraHeaders)) {
    headers[name.toLowerCase()] = String(value).trim().replace(/\s+/g, " ");
  }
  const headerNames = Object.keys(headers).sort();
  const signedHeaders = headerNames.join(";");
  const query = {
    ...extra,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${encode(name)}=${encode(query[name])}`)
    .join("&");
  const canonicalPath = encode(path, true);
  const canonicalRequest = [
    method,
    canonicalPath,
    canonicalQuery,
    headerNames.map((name) => `${name}:${headers[name]}\n`).join(""),
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, date), region), service),
    "aws4_request",
  );
  const signature = createHmac("sha256", key).update(stringToSign, "utf8").digest("hex");
  return `${protocol}//${host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** R2 settings from an env file (or the shell), checked before anything changes. */
export function cloudR2Settings(envFile) {
  const env = envFile ? parseEnv(readFileSync(envFile, "utf8")) : process.env;
  const accountId = env.R2_ACCOUNT_ID?.trim() ?? "";
  const settings = {
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    region: "auto",
    bucket: env.R2_BUCKET?.trim() ?? "",
    accessKeyId: env.R2_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim() ?? "",
  };
  const missing = [
    /^[0-9a-f]{32}$/.test(accountId) ? null : "R2_ACCOUNT_ID",
    settings.bucket ? null : "R2_BUCKET",
    settings.accessKeyId ? null : "R2_ACCESS_KEY_ID",
    settings.secretAccessKey ? null : "R2_SECRET_ACCESS_KEY",
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(`Missing or invalid R2 settings: ${missing.join(", ")} (spec 0021).`);
  }
  return settings;
}

/** The local stand-in's settings from ./local-supabase.mjs's readLocalSupabase(). */
export function localR2Settings(local) {
  return {
    endpoint: local.s3Url,
    region: local.s3Region,
    bucket: "media",
    accessKeyId: local.s3AccessKeyId,
    secretAccessKey: local.s3SecretAccessKey,
  };
}

function signed(settings, method, key, headers = {}) {
  const endpoint = new URL(settings.endpoint);
  const prefix = endpoint.pathname.replace(/\/+$/, "");
  return presign({
    method,
    host: endpoint.host,
    path: `${prefix}/${settings.bucket}/${key}`,
    region: settings.region,
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    protocol: endpoint.protocol,
    headers,
  });
}

export const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Uploads one file (overwriting a copy from a run that stopped part way). */
export async function putObject(settings, key, body, contentType) {
  const headers = { "content-type": contentType, "cache-control": MEDIA_CACHE_CONTROL };
  const response = await fetch(signed(settings, "PUT", key, headers), {
    method: "PUT",
    body,
    headers,
  });
  if (!response.ok) throw new Error(`Uploading a file failed (${response.status}).`);
}

/** Deletes one file; a missing file counts as deleted. */
export async function deleteObject(settings, key) {
  const response = await fetch(signed(settings, "DELETE", key), { method: "DELETE" });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Deleting a file failed (${response.status}).`);
  }
}
