import "server-only";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { after } from "next/server";
import { getLogProvider } from "./otel";
import { scrubPii } from "./pii";

// The only way server code logs (context/code-standards.md). Attributes are scrubbed of PII (rule 3).

type Attributes = Record<string, string | number | boolean | null | undefined>;
type Level = "debug" | "info" | "warn" | "error";

const severity: Record<Level, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

function emit(level: Level, message: string, attributes: Attributes = {}) {
  const clean = scrubPii(attributes);
  const provider = getLogProvider();

  if (!provider) {
    if (process.env.NODE_ENV !== "production") console[level](message, clean);
    return;
  }

  provider.getLogger("jawla-web").emit({
    severityNumber: severity[level],
    severityText: level.toUpperCase(),
    body: message,
    attributes: clean,
  });

  try {
    // Flush once the response is sent; outside a request scope `after` throws and the
    // batch processor's timer flushes instead.
    after(() => provider.forceFlush());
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
