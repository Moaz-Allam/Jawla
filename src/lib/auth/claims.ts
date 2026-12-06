// Reading Supabase Auth's signed access token claims (spec 0012). Both values below are written by
// Supabase Auth itself, never by the user: `app_metadata` only by the secret key (our server marks
// tourists there, AC-3), and `amr` from the session's recorded sign in methods (kept on refresh,
// proved in AC-0). `user_metadata` is user editable and is never read for access. Pure, so both the
// staff session helper and the tourist pages use the same rules (unit tested in claims.test.ts).

type Claims = { app_metadata?: unknown; amr?: unknown } | null | undefined;

/** AC-10: a session whose user carries the tourist mark (`app_metadata.account = "tourist"`). */
export function isTouristClaims(claims: Claims): boolean {
  const meta = claims?.app_metadata;
  return (
    typeof meta === "object" &&
    meta !== null &&
    (meta as { account?: unknown }).account === "tourist"
  );
}

/**
 * AC-17: the session was signed in with a password (Supabase's `amr` lists `{ method: "password" }`).
 * A session made from an emailed code or link lists only `otp`, so it never counts as staff; the
 * database applies the same rule in `private.current_login()`.
 */
export function hasPasswordSignIn(claims: Claims): boolean {
  const amr = claims?.amr;
  return (
    Array.isArray(amr) &&
    amr.some(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        (entry as { method?: unknown }).method === "password",
    )
  );
}
