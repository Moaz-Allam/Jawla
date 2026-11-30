import { expect, type Page } from "@playwright/test";

// Spec 0010 AC-4, AC-5: read the events the local ingest sink (ingest-sink.mjs) captured. Tests run in
// parallel, so always filter on a property unique to the test (a trip id, a booking reference).

export type CapturedEvent = { event: string; properties: Record<string, unknown> };

const sink = `http://127.0.0.1:${process.env.E2E_INGEST_PORT ?? 3199}`;

export async function capturedEvents(): Promise<CapturedEvent[]> {
  const response = await fetch(`${sink}/__events`);
  return (await response.json()) as CapturedEvent[];
}

/** Waits until exactly one `event` matching `match` arrived, and returns it. */
export async function expectOneEvent(
  event: string,
  match: Record<string, unknown>,
): Promise<CapturedEvent> {
  const matching = async () =>
    (await capturedEvents()).filter(
      (item) =>
        item.event === event &&
        Object.entries(match).every(([key, value]) => item.properties[key] === value),
    );
  await expect.poll(async () => (await matching()).length, { timeout: 15_000 }).toBe(1);
  return (await matching())[0]!;
}

/**
 * The visitor's anonymous PostHog id, read from PostHog's own storage in the page once it has loaded
 * (events are matched on it, because other tests send the same events in parallel).
 */
export async function posthogDistinctId(page: Page): Promise<string> {
  const read = () =>
    page.evaluate(() => {
      const stored = Object.keys(localStorage)
        .filter((key) => /^ph_.+_posthog$/.test(key))
        .map((key) => localStorage.getItem(key));
      const cookies = document.cookie
        .split("; ")
        .filter((pair) => /^ph_.+_posthog=/.test(pair))
        .map((pair) => decodeURIComponent(pair.slice(pair.indexOf("=") + 1)));
      for (const value of [...stored, ...cookies]) {
        try {
          const id = (JSON.parse(value ?? "") as { distinct_id?: unknown }).distinct_id;
          if (typeof id === "string" && id) return id;
        } catch {
          // Not PostHog's JSON: try the next one.
        }
      }
      return "";
    });
  await expect.poll(read, { timeout: 15_000 }).not.toBe("");
  return read();
}

const EMAIL = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;

/**
 * Rule 3: no email address, and none of the test's own personal values (its traveler names and phone
 * digits), in any property of these events. A generic phone pattern would match PostHog's timestamps.
 */
export function expectNoPersonalData(events: CapturedEvent[], personal: string[] = []) {
  for (const item of events) {
    const text = JSON.stringify(item.properties);
    expect(text, `${item.event} carries an email address`).not.toMatch(EMAIL);
    for (const value of personal) {
      expect(text, `${item.event} carries personal data`).not.toContain(value);
    }
  }
}
