import "server-only";
import { getPaymentProvider, type PaymentEvent, type ProviderName } from "@/lib/payments";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { isDeployment } from "@/lib/site";
import { handlePaymentEvent, PaymentNotFoundError } from "./payment-flow";

// Provider webhooks (spec 0004 AC-22, API surface). The signature is verified over the raw body
// before anything is parsed; a bad signature, a stale timestamp, or the wrong mode answers 400 and
// changes nothing. The answer is 200 once the database work committed; refund requests and emails
// run after the response. 500 when no payment matches (nothing is recorded, so a later delivery is
// processed) or the database fails: the provider delivers again, and the recheck is the safety net.

const plain = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
  });

export async function handleWebhookRequest(
  request: Request,
  expected: ProviderName,
  defer: (work: () => Promise<void>) => void,
): Promise<Response> {
  // The fake's secret is public: its route exists only on local machines and CI (AC-35).
  if (expected === "fake" && isDeployment()) return plain(404, "Not found");
  const provider = getPaymentProvider();
  if (provider.name !== expected) return plain(404, "Not found");

  const rawBody = await request.text();
  let event: PaymentEvent | null;
  try {
    event = await provider.verifyCallback({ headers: request.headers, rawBody });
  } catch (error) {
    raiseAlert("Verified payment event could not be read", {
      provider: expected,
      error: error instanceof Error ? error.message : "unknown",
    });
    return plain(500, "Unreadable event");
  }
  if (!event) {
    logger.warn("payment.webhook_refused", { provider: expected });
    return plain(400, "Invalid signature");
  }

  try {
    const after = await handlePaymentEvent(provider.name, event);
    if (after) defer(after);
    logger.info("payment.webhook_applied", {
      provider: expected,
      type: event.eventType,
      kind: event.kind,
    });
    return plain(200, "OK");
  } catch (error) {
    if (error instanceof PaymentNotFoundError) {
      raiseAlert("Payment event matches no payment", { provider: expected, type: event.eventType });
      return plain(500, "Unknown payment");
    }
    logger.error("payment.webhook_failed", {
      provider: expected,
      type: event.eventType,
      error: error instanceof Error ? error.message : "unknown",
    });
    return plain(500, "Not applied");
  }
}
