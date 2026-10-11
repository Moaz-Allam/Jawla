import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";

// Fixed window limits kept in Postgres (Q23, spec 0004 AC-12): `api.consume_rate_limit` counts the
// attempt and returns 0 when it is allowed, else the seconds left in the window.

type AdminClient = ReturnType<typeof createAdminClient>;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

export async function consumeRateLimit(
  supabase: AdminClient,
  key: string,
  limit: { attempts: number; windowMinutes: number },
): Promise<RateLimitResult> {
  const { data, error } = await supabase.schema("api").rpc("consume_rate_limit", {
    p_key: key,
    p_max: limit.attempts,
    p_window_seconds: limit.windowMinutes * 60,
  });
  if (error) throw new Error(`consumeRateLimit failed (${error.code ?? "unknown"}).`);
  return data === 0 ? { ok: true } : { ok: false, retryAfterSeconds: data };
}

/** Whole minutes to show for a wait, at least 1. */
export function retryMinutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

/**
 * Whether the key is already over its limit in the current window, without counting (spec 0004
 * AC-28: the booking page refuses token checks from an address that failed too often).
 */
export async function rateLimitRetryAfter(
  supabase: AdminClient,
  key: string,
  limit: { attempts: number; windowMinutes: number },
): Promise<RateLimitResult> {
  const { data, error } = await supabase.schema("api").rpc("rate_limit_retry_after", {
    p_key: key,
    p_max: limit.attempts,
    p_window_seconds: limit.windowMinutes * 60,
  });
  if (error) throw new Error(`rateLimitRetryAfter failed (${error.code ?? "unknown"}).`);
  return data === 0 ? { ok: true } : { ok: false, retryAfterSeconds: data };
}
