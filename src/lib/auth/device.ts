// Spec 0023 AC-9: a rough, human description of a browser for the "new sign in" email ("Chrome on
// Windows"). Only the family names are kept, never versions or the raw user agent. Unit tested in
// device.test.ts.

const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Linux/, "Linux"],
];

function first(table: [RegExp, string][], userAgent: string): string | null {
  return table.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
}

/** "Chrome on Windows", "Safari on iOS", or null when nothing is recognized. */
export function describeDevice(userAgent: string | null | undefined): {
  browser: string | null;
  system: string | null;
} {
  const ua = (userAgent ?? "").slice(0, 512);
  return { browser: first(BROWSERS, ua), system: first(SYSTEMS, ua) };
}

/** A new device id: 32 hex characters from the platform's random source. */
export function newDeviceId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A device id this app made (anything else in the cookie is replaced). */
export function isDeviceId(value: string | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}
