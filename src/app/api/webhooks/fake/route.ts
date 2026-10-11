import { after } from "next/server";
import { handleWebhookRequest } from "@/lib/bookings/webhook";

// The fake provider's webhooks (local machines and CI only; 404 on deployments and whenever another
// provider is active). Same path as XPay's, so tests exercise the real verification and database code.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleWebhookRequest(request, "fake", (work) => after(work));
}
