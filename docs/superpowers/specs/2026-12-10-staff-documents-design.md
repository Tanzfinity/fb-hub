# Staff documents: design (10/12/2026)

## Intent
HR managers need one safe place for a person's employment documents (right-to-work copies, contracts, other HR papers) so they can prove checks were done and find the paperwork later, without keeping copies in email or on desktops. Owner, 10/12/2026: "just get going"; **leave and sickness documents are out of scope permanently: staff must not upload leave notes or sick notes.** The roadmap item "Leave: document uploads" is closed as not building.

## Goals
- HR managers (`hr.view` with two-step sign-in, `private.hr_can`) add, open and remove a person's documents.
- The person can see and open their own documents (no upload, no delete).
- Types: right to work, contract, other. Optional "check again on" date (a time-limited right to work needs a follow-up check before the permission ends).
- Every add, list view, open, removal and purge is written to the HR access log (no file names or values).
- Files deleted when the retention period ends: right to work 2 years after employment ends [V GOV.UK]; contracts and other documents 6 years after [A, limitation period, to confirm with the solicitor].
- HR managers are notified 28 days before a "check again on" date.

## Non-goals and anti-goals
- No leave, sick, fit-note or other health documents anywhere; the upload form says not to upload health information.
- No staff self-upload, no document templates, no e-signature, no AI reading of documents, no business events (HR data stays out of AI Core).
- Never says a person "has the right to work"; it stores evidence of a check the employer made.

## Approaches considered
1. **Private HR table + private bucket + daily SQL sweep + generic storage-purge Edge Function (picked).** Same rules as the rest of HR (private schema, `hr_*` functions, aal2, access log). Supabase does not allow deleting storage files from SQL, so the sweep queues file paths and a small service-role Edge Function deletes them. The queue is generic so later buckets can reuse it.
2. Public table with RLS like supplier documents. Simpler, but breaks the HR rule that sensitive HR data lives in `private` reached only through functions.
3. Delete files only when a manager next opens the page. No new function to deploy, but deletion would depend on someone visiting: not acceptable for a legal retention limit.

## Design
- `private.staff_documents` (org, membership, kind, title, path, mime, size, check_again_on, reminded_on, uploaded_by, uploaded_at). Files in private bucket `staff-docs` at `{org}/{membership}/{uuid}.{pdf|jpg|jpeg|png|webp}`, 10 MB.
- Functions: `hr_documents_list(p_membership)`, `hr_add_document(...)`, `hr_open_document(p_id)` (returns the path, logs), `hr_remove_document(p_id)`.
- Storage policies: insert and delete (unreferenced files only) for `hr.view` + aal2 in the org's `hr_pay` module; select for those managers or the person's own folder. Signed links last 60 seconds.
- Retention: employment end = `memberships.ends_on`, else the date the person was deleted. Daily cron `staff-documents-sweep` deletes due rows, queues their paths in `private.storage_purge_queue`, logs `purge_document`, and sends the follow-up reminders. Cron `storage-purge` calls the Edge Function `storage-purge`, which reads `storage_purge_due()` and marks `storage_purge_done()` (service role only). Removal by a manager also queues the path and removes the file at once.
- UI: a "Documents" card on the person's profile under the HR panel; HR log page shows the new actions.
- Demo: no files (would need real stored objects).

## Left to the builder
Copy, layout within the existing card pattern, batch sizes.
