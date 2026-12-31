# 0037. Continue with Google for customers

**Date**: 2026-12-31
**Status**: Proposed (owner, 2026-12-31 11:07 UTC "can I add continue with Google?"; approved as the
second change 11:47 UTC, "Build all four"; merge once tested, 13:35 UTC). Not merged.
**Branch**: `claude/google-sign-in`
**Builds on**: [spec 0036](0036-sign-in-page-layout.md), [spec 0012](0012-tourist-accounts.md),
[spec 0020](0020-sign-in-from-confirmation-email.md) (sign in on the server)
**Migration**: none. **No Supabase Auth setting changes**: sign ups stay off and no provider is turned
on in Supabase.

## Summary

"Continue with Google" on `/sign-in` signs a customer in with their Google account's verified email.
Our server runs Google's OAuth flow itself and then signs in the tourist account of that email the
same way the confirmation email's link does (spec 0020): `prepareTouristSignIn` (staff emails and
unmarked users get nothing, a new email gets a tourist account) and `verifyOtp` with the token hash,
on the server. So Supabase Auth's public sign up stays off, a Google identity is never linked to a
staff login, and there is no new account kind: the account is the same one the emailed code reaches.

## Owner steps

1. Google Cloud (done 2026-12-31 in the owner's own Google account, project "Leal", OAuth client
   "Leal website"): the client's **Authorized redirect URI** is
   `https://leal.world/api/auth/google/callback` (and the JavaScript origin `https://leal.world`).
2. Hostinger, leal.world, Node.js environment variables: `GOOGLE_OAUTH_CLIENT_ID` and
   `GOOGLE_OAUTH_CLIENT_SECRET` from the client's JSON file, then a new build. Until both are set the
   button does not show.
3. Google's consent screen starts in Testing (only listed test users can sign in). Publishing the app
   ("In production") lets every Google account use it; with only the `openid email` scopes Google
   needs no review.

## Acceptance criteria

- **AC-1.** Without both settings, no button shows and the two routes only send the browser back to
  `/sign-in`.
- **AC-2.** `/api/auth/google/start?locale=&next=`: a tourist already signed in goes to `next`, any
  other session to `/staff`; otherwise `tgoogle:ip:<client hash>` (`platform.googleSignIn`, 10 per 10
  minutes), a signed httpOnly cookie (`__Host-leal_google` on deployments, `SameSite=Lax`, ten minutes)
  with a random state, PKCE verifier, nonce, the page language and the safe `next`
  (`afterSignInPath`), then Google's authorize page with `scope=openid email`, S256, and
  `prompt=select_account`.
- **AC-3.** `/api/auth/google/callback`: the cookie is cleared on every answer; a missing, changed, or
  expired cookie, a state that differs, or no code ends on `/sign-in?notice=google_failed`.
- **AC-4.** The code is traded at Google's token endpoint with the client secret and the verifier; the
  ID token's issuer, audience (and `azp` with several), expiry, nonce, and `email_verified` must hold.
- **AC-5.** A staff session, a session cookie whose claims can't be read, and a tourist signed in with
  another email are never replaced; the same email goes on to `next`.
- **AC-6.** Otherwise `prepareTouristSignIn` and a server `verifyOtp`; the session must be that
  tourist's (sub, mark, email) or it is signed out; the saved display currency is set; then `next`.
- **AC-7.** The client secret is read only in `src/lib/auth/google.ts` (lint enforced); errors carry
  a stage and a code only, never the email or the code.
- **AC-8.** Privacy Policy: Google gives us only the email address and that it is verified.
