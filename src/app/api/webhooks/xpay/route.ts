import { after } from "next/server";
import { handleWebhookRequest } from "@/lib/bookings/webhook";

// XPay webhooks (spec 0004 AC-22): `XPay-Signature` verified over the raw body; refunds and emails
// run after the answer. Registered in XPay's dashboard at https://leal.world/api/webhooks/xpay.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleWebhookRequest(request, "xpay", (work) => after(work));
}
