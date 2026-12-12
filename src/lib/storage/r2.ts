import "server-only";
import { createHash, createHmac } from "node:crypto";

// Cloudflare R2 door (rule 4; spec 0021, draft): the one module that reads the R2 settings and signs
// requests to R2's S3 compatible API. Requests are signed with AWS Signature Version 4 as query
// parameters (a presigned URL), so a browser can upload one exact object without ever seeing a key,
// and the server uses the same URLs for HEAD, DELETE, and LIST. No SDK: node:crypto only.
//
// Settings (server only, never NEXT_PUBLIC_): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
// R2_BUCKET. Public reads go through the bucket's public domain (NEXT_PUBLIC_MEDIA_BASE_URL), not
// through this module.

export type R2Settings = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

export type PresignInput = {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  /** Object key without a leading slash, e.g. `trips/<id>/<name>.jpg`. Empty for a bucket request. */
  key: string;
  expiresSeconds: number;
  /** Extra query parameters (e.g. `list-type`, `prefix`), signed with the rest. */
  query?: Record<string, string>;
  /**
   * Headers the request must carry exactly, signed with the URL: a PUT signed with
   * `content-type` and `content-length` refuses any other type or size (R2 checks them).
   */
  headers?: Record<string, string>;
  now?: Date;
};

/** Thrown when the R2 settings are missing: storage is not configured on this deployment. */
export class R2NotConfiguredError extends Error {
  constructor() {
    super("R2 storage is not configured.");
    this.name = "R2NotConfiguredError";
  }
}

export function r2Settings(env: Record<string, string | undefined> = process.env): R2Settings {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) throw new R2NotConfiguredError();
  if (!/^[0-9a-f]{32}$/.test(accountId)) throw new Error("R2_ACCOUNT_ID is not an account id.");
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
    throw new Error("R2_BUCKET is not a bucket name.");
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** RFC 3986 encoding as SigV4 wants it; `/` kept in object paths. */
function encode(value: string, keepSlash = false): string {
  const encoded = encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replaceAll("%2F", "/") : encoded;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function amzDate(now: Date): { date: string; stamp: string } {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return { date: stamp.slice(0, 8), stamp };
}

/**
 * Generic SigV4 query signing. Exported for the test against AWS's published example; the app
 * calls presignR2Url.
 */
export function presignSigV4(input: {
  method: string;
  host: string;
  path: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresSeconds: number;
  now: Date;
  query?: Record<string, string>;
  headers?: Record<string, string>;
}): string {
  if (!Number.isInteger(input.expiresSeconds) || input.expiresSeconds < 1) {
    throw new Error("A signed URL needs a positive whole number of seconds.");
  }
  if (input.expiresSeconds > 604800) throw new Error("A signed URL lasts at most 7 days.");
  const { date, stamp } = amzDate(input.now);
  const scope = `${date}/${input.region}/${input.service}/aws4_request`;

  const headers: Record<string, string> = { host: input.host };
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    headers[name.toLowerCase()] = value.trim().replace(/\s+/g, " ");
  }
  const headerNames = Object.keys(headers).sort();
  const signedHeaders = headerNames.join(";");

  const query: Record<string, string> = {
    ...input.query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${input.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(input.expiresSeconds),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${encode(name)}=${encode(query[name] ?? "")}`)
    .join("&");

  const canonicalPath = encode(input.path, true);
  const canonicalRequest = [
    input.method,
    canonicalPath,
    canonicalQuery,
    headerNames.map((name) => `${name}:${headers[name]}\n`).join(""),
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, date), input.region), input.service),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");
  return `https://${input.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** A presigned URL for one request to the configured bucket (path style). */
export function presignR2Url(input: PresignInput, settings: R2Settings = r2Settings()): string {
  if (input.key.startsWith("/") || input.key.includes("..") || /[\u0000-\u001f]/.test(input.key)) {
    throw new Error("Refused an unsafe object key.");
  }
  return presignSigV4({
    method: input.method,
    host: `${settings.accountId}.r2.cloudflarestorage.com`,
    path: `/${settings.bucket}${input.key ? `/${input.key}` : ""}`,
    region: "auto",
    service: "s3",
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    expiresSeconds: input.expiresSeconds,
    now: input.now ?? new Date(),
    query: input.query,
    headers: input.headers,
  });
}

/** Size and type of an object, or null when it does not exist. */
export async function headR2Object(
  key: string,
  settings: R2Settings = r2Settings(),
): Promise<{ size: number; contentType: string | null; lastModified: Date | null } | null> {
  const response = await fetch(
    presignR2Url({ method: "HEAD", key, expiresSeconds: 60 }, settings),
    {
      method: "HEAD",
      cache: "no-store",
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`R2 HEAD failed (${response.status}).`);
  const size = Number(response.headers.get("content-length"));
  const modified = response.headers.get("last-modified");
  return {
    size: Number.isFinite(size) ? size : 0,
    contentType: response.headers.get("content-type"),
    lastModified: modified ? new Date(modified) : null,
  };
}

/** Deletes one object; deleting a missing object succeeds (S3 semantics). */
export async function deleteR2Object(
  key: string,
  settings: R2Settings = r2Settings(),
): Promise<void> {
  const response = await fetch(
    presignR2Url({ method: "DELETE", key, expiresSeconds: 60 }, settings),
    {
      method: "DELETE",
      cache: "no-store",
    },
  );
  if (!response.ok && response.status !== 404)
    throw new Error(`R2 DELETE failed (${response.status}).`);
}

/** Up to 1000 objects under a prefix (ListObjectsV2), with their sizes and upload times. */
export async function listR2Objects(
  prefix: string,
  settings: R2Settings = r2Settings(),
): Promise<{ key: string; size: number; lastModified: Date }[]> {
  const url = presignR2Url(
    { method: "GET", key: "", expiresSeconds: 60, query: { "list-type": "2", prefix } },
    settings,
  );
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`R2 LIST failed (${response.status}).`);
  const xml = await response.text();
  return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, entry = ""]) => ({
    key: decodeXml(/<Key>([\s\S]*?)<\/Key>/.exec(entry)?.[1] ?? ""),
    size: Number(/<Size>(\d+)<\/Size>/.exec(entry)?.[1] ?? 0),
    lastModified: new Date(/<LastModified>([^<]+)<\/LastModified>/.exec(entry)?.[1] ?? 0),
  }));
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}
