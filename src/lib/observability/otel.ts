import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";

// Server logs → PostHog Logs over OTLP (spec 0001, AC-20). Registered once from instrumentation.ts.
// Stored on globalThis because instrumentation and route code can be separate module instances.

const KEY = Symbol.for("leal.otel.loggerProvider");
type Holder = { [KEY]?: LoggerProvider };

export function initLogProvider(): void {
  const holder = globalThis as Holder;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  if (holder[KEY] || !token || !host) return;

  const exporter = new OTLPLogExporter({
    url: `${host}/otlp/v1/logs`,
    headers: { Authorization: `Bearer ${token}` },
  });

  holder[KEY] = new LoggerProvider({
    resource: resourceFromAttributes({
      "service.name": "leal-web",
      "deployment.environment":
        process.env.VERCEL_ENV ?? process.env.DEPLOY_ENV ?? process.env.NODE_ENV ?? "unknown",
      "deployment.hosting": process.env.VERCEL ? "vercel" : "node",
    }),
    // Batched, then flushed after each request (logger.ts) so serverless freeze doesn't drop logs.
    processors: [new BatchLogRecordProcessor({ exporter, scheduledDelayMillis: 1000 })],
  });
}

export function getLogProvider(): LoggerProvider | undefined {
  return (globalThis as Holder)[KEY];
}
