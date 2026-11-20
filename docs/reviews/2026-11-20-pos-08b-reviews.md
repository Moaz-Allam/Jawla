# Position 08b reviews: agency verification and the Verified Provider mark (spec 0006 slice 08b)

Two fresh context, read only reviews of branch `position-08b-verified-provider` (PR #21, commit `81ac657`) against `main` (`19a048e`), by the project agents `slice-reviewer` and `security-reviewer` (Claude Opus 5.5). Neither could write files, so this record is saved by the building session. CI on PR #21: pgTAP, typecheck, lint, unit, build, and the Vercel preview passed; e2e was pending when the slice review ran.

## Slice review

**Verdict: fix then merge.** No critical finding. AC-15, AC-16, AC-17 (link expiry untested), AC-19, AC-20, AC-21 met; AC-18 partly met (wording not owner approved). Rules 3, 4, 7, 10, 11 hold for this diff.

Major:
1. The migration must be on the cloud project before merge: the visible trips read, the trip page query, and the agency read now select `verified_at`, and previews share the production database.
2. The explanation says Leal "reviewed this agency's business documents", but Approved can be saved with 0 of 5 items checked (AC-15). The owner must approve wording that claims only what approval enforces, or require every item checked (rule 2, AC-18). Launch gate.

Minor:
3. `ban_sync_failed` from the Verification form pointed at the Access form's retry button, which is not shown there.
4. pgTAP "keeping an item checked keeps its original mark" compared with `now()`, fixed inside the transaction, so it proved nothing.
5. Two admins replacing one item's document at once could orphan a private file.
6. Hover: moving onto the explanation closed it (WCAG 1.4.13).
7. (nit) After keyboard focus, Enter never closed the explanation.
8. (nit) "Verification suspended" written twice in app code and matched as text.
9. (nit) The depth rule trusts any future trigger that updates `agencies`.
10. (nit) The `audit_log` comment still named one writer.
11. (nit) A test title promised a guard code it did not check.

Choices judged: clearing a mark when the value changes even if ticked in the same save (accepted: protects against stale forms); a dedicated audit trigger (justified); draft copy (fine to merge, not to launch).

Verification gaps: link expiry, the login ban after a Suspended save in e2e, storage delete denial for anon and agency logins, a concurrent Suspend and Enable.

## Security review

No critical, high, or medium finding.

Low:
1. The bucket's delete policy let an admin delete a file an item still points at; deleting and re uploading under the same name swaps a checked document with no guard or audit (and a crafted parallel call could delete another item's live file).
2. The type check compares the extension with Storage's declared mimetype (the uploader's Content-Type), not the file's bytes.

Guardrails:
3. The 60 second lifetime is a UI convention: any admin session can sign a longer link, and a signed link outlives a later ban.
4. Unsaved or failed uploads leave orphaned private files (possibly personal data); no sweep removes them.
5. The migration header and architecture overstated two things: the secret key bypasses RLS on `storage.objects`; a superuser can switch triggers off.
6. Rule 2: Approved with 0 checked items (as slice Major 2).
7. Older race tests create agencies in replica mode, so those fixtures have no verification record.

Checked and sound: the only writer of `verified_at`; fixed values in the status trigger; grants, RLS, and embeds; storage policies scoped to the bucket; three layers of path checks; the 10 MiB limit; Suspended, Enable refusal, ban sync, and the audit actor; audit and logs without values; every action behind `requireAdmin`; public components render only the mark.

## Resolution

Fixed in the follow-up commit (the migration was not yet applied, so the file itself changed):
- Delete policy refuses a file any item points at; pgTAP proves an admin cannot delete a used file, can delete it once unused, and an agency login can delete none (security 1, slice gap).
- `setVerificationDocument` reads the stored file's first bytes and refuses a signature that does not match the extension (`invalid_type`, upload removed) (security 2).
- The document replace is conditional on the path it read; a parallel replace returns `item_changed` and neither file is lost (slice 5).
- A Verification specific `ban_sync_failed` message: save again to retry (slice 3).
- pgTAP sets a known past mark (guard off for one write) and proves a re tick keeps it (slice 4).
- Hover covers the mark, the button, and the text; a click or Enter closes whatever opened it (slice 6, 7).
- `SUSPENDED_REASON` shared from `src/lib/verification/logic.ts` (slice 8); depth rule warning in the migration (slice 9); `audit_log` comment updated in this migration (slice 10); test title fixed (slice 11); migration header and architecture corrected (security 5).
- Migration applied to the cloud project before merge (slice 1).

Owner decision, launch gate (slice 2, security 6): approve the mark's wording in English and Arabic, and decide whether Approved should require every item checked. Today's draft claims only that Leal reviewed the agency's business documents and approved it.

Accepted for G1 (tracked in `context/progress-tracker.md`): the signed link lifetime as a UI convention, the orphaned upload sweep, link expiry and the post Suspended ban in e2e, a concurrent Suspend and Enable test, replica mode fixtures without a record.
