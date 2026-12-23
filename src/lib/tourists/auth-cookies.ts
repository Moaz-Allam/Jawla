import "server-only";
import { cookies } from "next/headers";

// Supabase's auth cookies (`sb-<project>-auth-token`, its chunks, and the code verifier).
const AUTH_COOKIE = /^sb-.+-auth-token/;

/** Removes this browser's auth cookies when Supabase's own sign out could not. */
export async function clearAuthCookies() {
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (AUTH_COOKIE.test(name)) store.delete(name);
  }
}
