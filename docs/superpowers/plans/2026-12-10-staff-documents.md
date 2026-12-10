# Staff documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** HR managers keep right-to-work, contract and other documents per person, with logged access and automatic deletion at the end of retention.
**Architecture:** private HR table + private bucket + `hr_*` functions; daily SQL sweep queues file paths; generic `storage-purge` Edge Function deletes them.
**Tech Stack:** Postgres 17 (Supabase), Deno Edge Function, Next.js 16 server actions.
**Spec:** docs/superpowers/specs/2026-12-10-staff-documents-design.md

## Global Constraints
- HR rule: anyone but the person needs `hr.view` and aal2 (`private.hr_can`); no direct grants on `private` tables; access log holds no values or file names.
- Definer functions `set search_path = ''`; set-based `private.rls_*` helpers in storage policies.
- Retention: right to work end + 2 years; contract/other end + 6 years.
- British English; next-intl messages; design tokens; signed links 60 s.

## Review Focus
- A manager of org B, or an aal1 manager of org A, reaching a document or file (path guessing in storage).
- A person reaching a colleague's file through their own folder rule.
- A file left in storage after its record is removed or purged.
- A person with no end date never purged; an end date in the future not purged early.
- A reminder sent twice.

### Task 1: Database (test first)
**Files:** `supabase/tests/staff_documents_test.sql`, `supabase/migrations/20261213001900_staff_documents.sql`
- [ ] Write the suite (cross-tenant, aal1 refused, self read-only, path checks, storage policies, log actions, sweep retention boundaries, reminder once, queue, service-role-only purge functions, anon nothing). Run: `scripts/db-local/test.sh staff_documents_test` → fails (functions missing).
- [ ] Write the migration. Run the suite → `STAFF DOCUMENTS TESTS PASSED`; run `hr_pay_test catalogue_test table_grants_test`.
- [ ] Commit.

### Task 2: storage-purge Edge Function + crons
**Files:** `supabase/functions/storage-purge/index.ts`, `supabase/migrations/20261213002000_storage_purge_cron.sql`
- [ ] Function lists `storage_purge_due(100)`, removes per bucket, calls `storage_purge_done(ids)`, logs counts only. Crons: sweep 05:13 daily, purge 05:43 daily (skipped without `functions_base_url`).
- [ ] Commit.

### Task 3: App
**Files:** `src/modules/hr/documents/{constants.ts,actions.ts,actions.test.ts}`, `src/modules/hr/components/staff-documents.tsx` (+ client upload form), staff profile page, HR log page, `src/messages/en-GB.json`, `database.types.ts`
- [ ] Vitest for the action rules (path prefix, Zod, signed link) first; then actions and card. `pnpm test`, typecheck, lint, browser check 360 px/desktop.
- [ ] Commit.

### Task 4: Docs, review, push
- [ ] DATABASE_SCHEMA log, CHANGELOG, ARCHITECTURE decision (leave uploads dropped; storage purge queue), COMPLIANCE 3.7/5.6/1.8, ROADMAP + shared checklist, CLAUDE.md suite list, help copy.
- [ ] Full harness, build, code review, push both branches; ask before applying to live and deploying the Edge Function.
