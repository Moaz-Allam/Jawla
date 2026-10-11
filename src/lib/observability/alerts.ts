import "server-only";
import * as Sentry from "@sentry/nextjs";
import { logger } from "./logger";
import { scrubPii } from "./pii";

// Things the team must act on (spec 0004: refund failures, amount mismatches, emails skipped for
// missing settings). Logged and raised in Sentry as one issue per message, never with PII (rule 3):
// identify bookings by reference and records by id.

type Attributes = Record<string, string | number | boolean | null | undefined>;

export function raiseAlert(
  message: string,
  attributes: Attributes = {},
  level: "warning" | "error" = "error",
): void {
  const clean = scrubPii(attributes);
  if (level === "warning") logger.warn(message, clean);
  else logger.error(message, clean);
  Sentry.captureMessage(message, { level, extra: clean, fingerprint: ["alert", message] });
}
