// Server action results (code-standards: expected failures are return values). `code` maps to a
// message in messages/*.json; unexpected errors throw so Sentry captures them.

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; code: string };

/** Initial state for useActionState: nothing submitted yet. */
export type FormState<T = undefined> = ActionResult<T> | null;

export function ok<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}

export function fail(code: string): { ok: false; code: string } {
  return { ok: false, code };
}
