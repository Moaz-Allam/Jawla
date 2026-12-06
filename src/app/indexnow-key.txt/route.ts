import { connection } from "next/server";
import { indexNowKey } from "@/lib/seo/indexnow";

// Spec 0018 AC-14: the IndexNow key file. Engines fetch it from the `keyLocation` each ping names and
// accept the ping only when this text equals the key. Read at request time, so a deployment without
// a valid key answers 404 and never pings. The key is public by protocol; nothing else is served.
export async function GET(): Promise<Response> {
  await connection();
  const key = indexNowKey();
  if (!key) return new Response("Not found", { status: 404 });
  return new Response(key, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
