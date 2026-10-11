import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeployment } from "@/lib/site";
import type { RenderedEmail } from "./templates";

// How an email leaves (spec 0004 configuration): Resend's REST API through fetch on deployments (no
// SDK, AGENTS.md), or the outbox locally and in CI, which writes each email as JSON under `.outbox/`
// for tests. Without its settings on a deployment, email is off: skipped with a warning, and the
// booking flow continues (AC-35).

export type EmailSettings =
  | { mode: "resend"; apiKey: string; from: string; ops: string | null }
  | { mode: "outbox"; dir: string; from: string; ops: string | null }
  | { mode: "off"; reason: string; ops: null };

const RESEND_URL = "https://api.resend.com/emails";
const REQUEST_TIMEOUT_MS = 10_000;

type Env = Record<string, string | undefined>;

const deployed = (env: Env) => isDeployment(env);

export function resolveEmailSettings(env: Env): EmailSettings {
  const provider = env.EMAIL_PROVIDER || (deployed(env) ? "resend" : "outbox");
  const ops = env.OPS_EMAIL?.trim() || null;

  if (provider === "outbox") {
    // The outbox writes local files: never on a deployment.
    if (deployed(env)) return { mode: "off", reason: "outbox_refused", ops: null };
    return {
      mode: "outbox",
      dir: env.EMAIL_OUTBOX_DIR || ".outbox",
      from: env.EMAIL_FROM || "Leal <bookings@leal.local>",
      ops: ops ?? "ops@leal.local",
    };
  }
  if (provider !== "resend") return { mode: "off", reason: "unknown_provider", ops: null };

  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!apiKey || !from) return { mode: "off", reason: "not_configured", ops: null };
  return { mode: "resend", apiKey, from, ops };
}

export class EmailSendError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "EmailSendError";
    this.status = status;
  }
}

export type OutgoingEmail = {
  to: string;
  email: RenderedEmail;
  idempotencyKey: string;
  kind: string;
};

/** Resend accepted it (or already had it under this key). Throws otherwise; the caller retries later. */
export async function sendWithResend(
  settings: Extract<EmailSettings, { mode: "resend" }>,
  message: OutgoingEmail,
  doFetch: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await doFetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": message.idempotencyKey,
      },
      body: JSON.stringify({
        from: settings.from,
        to: [message.to],
        subject: message.email.subject,
        html: message.email.html,
        text: message.email.text,
        tags: [{ name: "kind", value: message.kind }],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new EmailSendError(`Resend unreachable for a ${message.kind} email.`);
  }
  if (response.ok) return;
  if (response.status === 409) {
    const name = await response
      .json()
      .then((body: { name?: unknown }) => (typeof body?.name === "string" ? body.name : null))
      .catch(() => null);
    // The key was used with a different payload: the first email under it was accepted already
    // (booking emails read live trip content, so a retry can differ). Nothing to resend.
    if (name === "invalid_idempotent_request") return;
    // Still being sent under this key (`concurrent_idempotent_requests`), or unknown: not confirmed
    // yet, so it is not marked sent and the next retry asks again.
    throw new EmailSendError(`Resend has not confirmed a ${message.kind} email yet (409).`, 409);
  }
  throw new EmailSendError(
    `Resend refused a ${message.kind} email (${response.status}).`,
    response.status,
  );
}

/** File name from the idempotency key, so a resend under the same key never writes a second email. */
export function outboxFileName(idempotencyKey: string): string {
  return `${idempotencyKey.replace(/[^A-Za-z0-9_-]/g, "_")}.json`;
}

export async function writeToOutbox(
  settings: Extract<EmailSettings, { mode: "outbox" }>,
  message: OutgoingEmail,
): Promise<void> {
  const dir = path.resolve(settings.dir);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, outboxFileName(message.idempotencyKey));
  const body = JSON.stringify(
    {
      kind: message.kind,
      idempotencyKey: message.idempotencyKey,
      from: settings.from,
      to: message.to,
      subject: message.email.subject,
      html: message.email.html,
      text: message.email.text,
      sentAt: new Date().toISOString(),
    },
    null,
    2,
  );
  try {
    await writeFile(file, body, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
