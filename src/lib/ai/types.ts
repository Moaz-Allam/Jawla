/** One question to the model. The reply must be JSON of the given schema. */
export type AiRequest = {
  /** Names the request in the logs. Never holds anything a person wrote. */
  name: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens: number;
};

/**
 * `off`: not set up. `used_up`: today's free amount is gone. `busy`: no room at the provider right now.
 * `failed`: slow, refused, or a reply that is not JSON.
 */
export type AiFailure = "off" | "used_up" | "busy" | "failed";
export type AiReply =
  { ok: true; value: unknown; neurons: number } | { ok: false; reason: AiFailure };
