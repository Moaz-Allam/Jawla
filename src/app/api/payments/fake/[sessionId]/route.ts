import { FAKE_ACTIONS, type FakeAction, getFakeCheckoutConsole } from "@/lib/payments";

// The fake provider's hosted page (local machines and CI only): Pay, Pay without webhook, Fail,
// Cancel, and Deliver the last event again. 404 whenever the fake is not the active provider.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () =>
  new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

type Context = { params: Promise<{ sessionId: string }> };

export async function GET(_request: Request, context: Context) {
  const fake = getFakeCheckoutConsole();
  if (!fake) return NOT_FOUND();
  const html = fake.page((await context.params).sessionId);
  if (!html) return NOT_FOUND();
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request, context: Context) {
  const fake = getFakeCheckoutConsole();
  if (!fake) return NOT_FOUND();
  const action = String((await request.formData()).get("action") ?? "");
  if (!(FAKE_ACTIONS as readonly string[]).includes(action)) return NOT_FOUND();
  const next = await fake.act((await context.params).sessionId, action as FakeAction);
  if (!next) return NOT_FOUND();
  return new Response(null, {
    status: 303,
    headers: { Location: next, "Cache-Control": "no-store" },
  });
}
