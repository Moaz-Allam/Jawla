/**
 * A provider call that failed: unreachable, timed out, or refused. The message names the operation
 * and the provider's error code only; never a key, a body, or personal data.
 */
export class PaymentProviderError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly requestId: string | null;

  constructor(
    message: string,
    details: { status?: number | null; code?: string | null; requestId?: string | null } = {},
  ) {
    super(message);
    this.name = "PaymentProviderError";
    this.status = details.status ?? null;
    this.code = details.code ?? null;
    this.requestId = details.requestId ?? null;
  }
}
