// Spec 0010 AC-4: the local PostHog stand in for e2e runs. The e2e build points the app's `/ingest`
// proxy here (next.config.ts, LEAL_E2E_INGEST), so every page, browser context, and beacon lands on
// this machine and nothing reaches PostHog. Captured events are kept in memory; tests read them with
// GET /__events (e2e/support/analytics.ts). Started by playwright.config.ts as a second web server.

import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

const port = Number(process.env.E2E_INGEST_PORT ?? 3199);
/** @type {{ event: string; properties: Record<string, unknown> }[]} */
const events = [];

/** posthog-js sends gzip (`compression=gzip-js`), base64 form data (`data=`), or plain JSON. */
function decode(url, body) {
  if (body.length === 0) return [];
  let text;
  if (url.searchParams.get("compression") === "gzip-js") text = gunzipSync(body).toString("utf8");
  else {
    text = body.toString("utf8");
    if (text.startsWith("data=")) {
      text = Buffer.from(decodeURIComponent(text.slice(5)), "base64").toString("utf8");
    }
  }
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.batch)
      ? parsed.batch
      : [parsed];
  return list
    .filter((item) => item && typeof item.event === "string")
    .map((item) => ({ event: item.event, properties: item.properties ?? {} }));
}

createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    if (url.pathname === "/__events") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(events));
      return;
    }
    if (request.method === "POST") {
      try {
        events.push(...decode(url, Buffer.concat(chunks)));
      } catch {
        // Not an event body (or one we cannot read): accept it so posthog-js does not retry.
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end('{"status":1}');
      return;
    }
    if (url.pathname.endsWith(".js")) {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end("");
      return;
    }
    // Remote config and feature flags: nothing enabled.
    response.writeHead(200, { "content-type": "application/json" });
    response.end('{"featureFlags":{},"sessionRecording":false,"supportedCompression":[]}');
  });
}).listen(port, "127.0.0.1");
