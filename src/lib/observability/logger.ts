import "server-only";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { after } from "next/server";
import { getLogProvider } from "./otel";
import { redactText, scrubPii } from "./pii";

// The only way server code logs (context/code-standards.md). Message and attributes are scrubbed of
// PII (rule 3).

type Attributes = Record<string, string | number | boolean | null | undefined>;
type Level = "debug" | "info" | "warn" | "error";

const severity: Record<Level, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

let flushScheduled = false;

function emit(level: Level, message: string, attributes: Attributes = {}) {
  const body = redactText(message);
  const clean = scrubPii(attributes);
  const provider = getLogProvider();

  if (!provider) {
    // No exporter (token unset, edge runtime): keep warnings and errors visible in platform logs.
    if (process.env.NODE_ENV !== "production" || level === "warn" || level === "error") {
      console[level](body, clean);
    }
    return;
  }

  provider.getLogger("jawla-web").emit({
    severityNumber: severity[level],
    severityText: level.toUpperCase(),
    body,
    attributes: clean,
  });

  if (flushScheduled) return;
  try {
    // One flush after the response is sent, however many lines the request logged. Outside a
    // request scope `after` throws and the batch processor's timer flushes instead.
    after(async () => {
      flushScheduled = false;
      await provider.forceFlush();
    });
    flushScheduled = true;
  } catch {
    // not in a request scope
  }
}

export const logger = {
  debug: (message: string, attributes?: Attributes) => emit("debug", message, attributes),
  info: (message: string, attributes?: Attributes) => emit("info", message, attributes),
  warn: (message: string, attributes?: Attributes) => emit("warn", message, attributes),
  error: (message: string, attributes?: Attributes) => emit("error", message, attributes),
};
