// Maps a Supabase Auth sign in error to the one message the login page shows (AC-2). A wrong email
// and a wrong password look the same, so the page never reveals whether an email has an account.

export type SignInErrorCode =
  "invalid_credentials" | "access_disabled" | "rate_limited" | "unexpected";

export function mapSignInError(error: { code?: string; status?: number }): SignInErrorCode {
  if (error.code === "user_banned") return "access_disabled";
  if (error.code === "over_request_rate_limit" || error.status === 429) return "rate_limited";
  if (
    error.code === "invalid_credentials" ||
    error.code === "email_not_confirmed" ||
    error.code === "user_not_found" ||
    error.code === "validation_failed"
  ) {
    return "invalid_credentials";
  }
  return "unexpected";
}
