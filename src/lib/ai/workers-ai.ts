import type { AiFailure, AiReply, AiRequest } from "./types";

// Cloudflare Workers AI over REST (spec 0038; docs read 2026-12-31). gpt-oss answers in the chat
// completions shape and holds to a JSON schema in `response_format`. On the Workers Free plan calls past
// 10,000 neurons a day are refused with error 3036, so nothing is ever charged. Prompts and replies are
// never logged here: only status and error numbers leave this file.

export const WORKERS_AI_MODEL = "@cf/openai/gpt-oss-120b";
/** Neurons for each million tokens, in and out (Cloudflare's price page). */
const NEURONS = { in: 31_818, out: 68_182 };
/** The model thinks a little first, and those tokens count too. */
const THINKING_TOKENS = 700;
const USED_UP = 3036;
const NO_CAPACITY = 3040;

/** The plan of a long text is a long reply: at 25 seconds it was often cut off (owner's try, 2026-12-31). */
const ONE_TRY_MS = 45_000;
const ALL_TRIES_MS = 50_000;
/** With less than this left, a second try would only make the person wait. */
const WORTH_TRYING_MS = 8_000;

export type WorkersAiConfig = { accountId: string; token: string };
type Try =
  | { ok: true; value: unknown; neurons: number }
  | { ok: false; reason: AiFailure; again: boolean; detail: string; neurons: number };

export async function askWorkersAi(
  config: WorkersAiConfig,
  request: AiRequest,
  {
    doFetch = fetch,
    now = Date.now,
    onProblem = () => {},
  }: {
    doFetch?: typeof fetch;
    now?: () => number;
    onProblem?: (detail: string) => void;
  } = {},
): Promise<AiReply> {
  const started = now();
  let neurons = 0;
  let reason: AiFailure = "failed";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const left = ALL_TRIES_MS - (now() - started);
    if (attempt > 1 && left < WORTH_TRYING_MS) break;
    const result = await once(config, request, attempt, Math.min(ONE_TRY_MS, left), doFetch);
    neurons += result.neurons;
    if (result.ok) return { ok: true, value: result.value, neurons: Math.round(neurons) };
    onProblem(result.detail);
    reason = result.reason;
    if (!result.again) break;
  }
  return { ok: false, reason };
}

async function once(
  config: WorkersAiConfig,
  request: AiRequest,
  attempt: number,
  timeoutMs: number,
  doFetch: typeof fetch,
): Promise<Try> {
  const problem = (reason: AiFailure, detail: string, again: boolean, neurons = 0): Try => ({
    ok: false,
    reason,
    again,
    detail,
    neurons,
  });
  let status: number;
  let body: unknown;
  try {
    const response = await doFetch(
      `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/run/${WORKERS_AI_MODEL}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          max_completion_tokens: request.maxTokens + THINKING_TOKENS,
          // The second try is a little warmer: at 0 the same text would fail the same way.
          temperature: attempt === 1 ? 0 : 0.4,
          reasoning_effort: "low",
          response_format: {
            type: "json_schema",
            json_schema: { name: request.name, schema: request.schema },
          },
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    status = response.status;
    body = await response.json().catch(() => null);
  } catch (error) {
    const slow = error instanceof Error && error.name === "TimeoutError";
    return problem("failed", slow ? "too slow" : "no connection", !slow);
  }
  if (status !== 200) {
    const code = errorCode(body);
    const detail = `status ${status}, error ${code ?? "unknown"}`;
    if (code === USED_UP) return problem("used_up", detail, false);
    if (code === NO_CAPACITY || status === 429) return problem("busy", detail, true);
    return problem("failed", detail, status >= 500);
  }
  const { content, tokensIn, tokensOut } = replyOf(body);
  const neurons = (tokensIn * NEURONS.in + tokensOut * NEURONS.out) / 1e6;
  const value = readJson(content);
  return value
    ? { ok: true, value, neurons }
    : problem("failed", "the reply was not JSON", true, neurons);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function errorCode(body: unknown): number | null {
  const first = isObject(body) && Array.isArray(body.errors) ? (body.errors[0] as unknown) : null;
  return isObject(first) && typeof first.code === "number" ? first.code : null;
}

function replyOf(body: unknown): { content: unknown; tokensIn: number; tokensOut: number } {
  const result = isObject(body) && isObject(body.result) ? body.result : {};
  const choice = Array.isArray(result.choices) ? (result.choices[0] as unknown) : null;
  const message = isObject(choice) && isObject(choice.message) ? choice.message : {};
  const usage = isObject(result.usage) ? result.usage : {};
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  return {
    content: message.content ?? result.response,
    tokensIn: count(usage.prompt_tokens),
    tokensOut: count(usage.completion_tokens),
  };
}

/** The reply as an object. Code fences or words around it are taken off. */
export function readJson(content: unknown): Record<string, unknown> | null {
  if (isObject(content)) return content;
  if (typeof content !== "string") return null;
  const from = content.indexOf("{");
  const to = content.lastIndexOf("}");
  if (from < 0 || to < from) return null;
  try {
    const value: unknown = JSON.parse(content.slice(from, to + 1));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}
