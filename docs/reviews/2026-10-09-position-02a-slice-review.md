# Slice review: position 02a (spec 0003)

*2026-10-09 · `slice-reviewer` on Sonnet (fresh context, read only; the code was written on Opus) · branch `pos/02a-trips`, before the first commit*

Verdict at review time: **fix then merge.** No critical findings, no rule 1 to 7 violation.

## Acceptance criteria

AC-1 to AC-8, AC-10, AC-11, AC-13 to AC-17 met at review time. **AC-9 partly met** (preview not
faithful on desktop, no media showed a red box instead of the neutral block) and **AC-12 partly met**
(focus did not return to the viewer's opener). Both fixed below.

## Findings and resolution

| Severity | Finding | Resolution |
|---|---|---|
| Major | Gallery viewer did not return focus to its opener: focus was restored while the modal dialog still made the page inert (AC-12) | **Fixed.** The viewer closes the dialog first, then unmounts and refocuses the opener. e2e asserts the Gallery button is focused after Escape |
| Minor | `addTripMedia` cleanup could delete a live file on a duplicate path | **Fixed** (security review #1) |
| Minor | Upload loop had no `try/finally`: an unexpected error left the pickers disabled | **Fixed.** Each file is wrapped; failures report `upload_failed`, the loop always finishes |
| Minor | "+ mandatory fees paid on site" links were small tap targets | **Fixed.** 44px target in the price block; an enlarged hit area in the bottom bar |
| Minor | Raw values (`shadow-[...]`, `max-w-[75rem]`) | **Fixed.** Tokens `--shadow-bar` and `--container-page` (`shadow-bar`, `max-w-page`); `22rem` sidebar width kept as a layout value, as elsewhere in the app |
| Minor | Preview: `overflow-hidden` broke the sticky sidebar; fixed bars overlaid the admin shell | **Fixed.** Wrapper no longer clips; the phone bottom bar is sticky inside the preview frame |
| Minor | Preview with no media showed a red "Missing" box instead of the neutral empty gallery block | **Fixed.** Neutral block with a small "Missing: photos" note |
| Minor | Stray secret file pattern in `.gitignore` | **Fixed** |
| Minor | 33 MB of design screenshots and an unignored `daemon.pid` would be committed | **Fixed.** Screenshots converted to JPEG (5.7 MB, owner decision), `daemon.pid` ignored |
| Nit | No change save still bumps `updated_at` | Accepted (the list order is "newest change first"; harmless) |
| Nit | Itinerary rendered twice in the HTML (phone copy, desktop sidebar copy), one hidden by CSS | Accepted for 02a; revisit with 02b's JSON-LD |
| Nit | Media counts hard coded the limits in the message | **Fixed.** Counts interpolate `MEDIA_LIMITS` |
| Nit | `TicketIcon` unused | **Fixed.** Removed |
| Nit | `deleteTrip` confirmation checked in the UI only | **Fixed.** The action requires `confirm=yes` |
| Nit | Spec says file removal failures are logged "with the path"; code logs ids (code standards) | Recorded: ids are deliberate (paths trip the PII scrubber); spec wording to align at the next spec touch |

## Gaps still open

Desktop layout, swipe, and video tap to play have no automated test (verified by hand and in
screenshots); `trip_viewed` is untested end to end (analytics off in e2e); the migration must be
applied to the cloud project and the storage checks rerun there.
