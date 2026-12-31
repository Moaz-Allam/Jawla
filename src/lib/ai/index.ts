import "server-only";
import { logger } from "@/lib/observability/logger";
import { isDeployment } from "@/lib/site";
import { askFake } from "./fake";
import type { AiReply, AiRequest } from "./types";
import { askWorkersAi, type WorkersAiConfig } from "./workers-ai";

// The single door to AI models (rule 4, spec 0038). Everything outside src/lib/ai/ imports from here
// only. What a person wrote and what the model answered are never logged.
export type { AiFailure, AiReply, AiRequest } from "./types";

type Env = Record<string, string | undefined>;
type AiSettings =
  { mode: "cloudflare"; config: WorkersAiConfig } | { mode: "fake" } | { mode: "off" };

export function resolveAiSettings(env: Env): AiSettings {
  const provider = env.AI_PROVIDER?.trim() || (isDeployment(env) ? "cloudflare" : "fake");
  // The fake answers from a fixed list, so on a deployment it would fill trips with made up answers.
  if (provider === "fake") return isDeployment(env) ? { mode: "off" } : { mode: "fake" };
  const accountId = env.WORKERS_AI_ACCOUNT_ID?.trim() ?? "";
  const token = env.WORKERS_AI_TOKEN?.trim() ?? "";
  // The account id goes into the address, so nothing but an id is accepted.
  if (provider !== "cloudflare" || !/^[0-9a-f]{32}$/i.test(accountId) || !token) {
    return { mode: "off" };
  }
  return { mode: "cloudflare", config: { accountId, token } };
}

/** False when nothing is set up, so a use is not counted for nothing. */
export function aiReady(env: Env = process.env): boolean {
  return resolveAiSettings(env).mode !== "off";
}

export async function askForJson(request: AiRequest): Promise<AiReply> {
  const settings = resolveAiSettings(process.env);
  if (settings.mode === "off") return { ok: false, reason: "off" };
  if (settings.mode === "fake") return askFake(request);
  return askWorkersAi(settings.config, request, {
    onProblem: (detail) => logger.warn("ai.request_failed", { request: request.name, detail }),
  });
}
