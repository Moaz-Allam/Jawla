# 0036. Customer sign in page: the password first, Sign up and Forgot password by code

**Date**: 2026-12-31
**Status**: Proposed (owner, 2026-12-31 11:07 UTC; the four points approved 11:47 UTC, "Build all four"). Not merged.
**Branch**: `claude/sign-in-page`
**Amends**: [spec 0016](0016-account-menu-settings-currency-window.md) (the `/sign-in` page),
[spec 0029](0029-saved-cards-and-password-sign-in.md) part B (tourist passwords)
**Migration**: none. No Supabase Auth setting changes.

## Summary

The owner asked for the usual sign in layout: email and password first, then "Forgot password?
Continue with code" and "Don't have an account? Sign up", where Sign up is the email and code. A
question about Continue with Google was answered yes; it is a later, separate change (point 4).

## Owner decisions (2026-12-31)

| # | Point | Decision |
| --- | --- | --- |
| 1 | First view | The email and password form, then the two lines below it |
| 2 | Sign up | Email and an 8 digit code (the same server action as before: a code still creates the account on first use), then "Add a password (optional)", which can be skipped |
| 3 | Forgot password | "Continue with code" signs in by code, then "Set a new password", which can be skipped |
| 4 | Continue with Google | A second change once the owner has made the Google Cloud OAuth client; it needs checks so staff emails cannot use it |

## Acceptance criteria

- **AC-1.** `/sign-in` (English and Arabic) opens on the email and password form (spec 0029's
  `signInTouristWithPassword`, Turnstile action `tourist_password_sign_in`, unchanged). Under it:
  "Forgot password? Continue with code" and "Don't have an account? Sign up".
- **AC-2.** Both open the code steps (spec 0012, Turnstile action `tourist_sign_in`, unchanged), each
  with its own heading and line, and "Sign in with password" back to the form. The typed email is kept.
- **AC-3.** After a right code, the page shows "Add a password (optional)" (Sign up) or "Set a new
  password" (Forgot password), with "Save password" and "Skip for now". Saving goes through Settings'
  `saveTouristPassword` (a code typed in the last `codeMinutes`, the length rules, the change limit, the
  audit entry, every other session ended, this browser signed back in); the page then goes to `next`.
  Skipping goes to `next` with the code session. No new server action and no new way to set a password.
- **AC-4.** Settings' "Confirm it's you" code steps (`confirm`) are unchanged and never show that step.
- **AC-5.** Nothing typed is recorded (the password forms are `data-ph-mask` and `ph-no-capture`); the
  events stay `tourist_code_requested` and `tourist_signed_in`.
- **AC-6.** e2e: the first view, Sign up with a password saved, a password sign in with it, Forgot
  password replacing it, and a skip (Arabic); the existing journeys open the code steps and skip.
