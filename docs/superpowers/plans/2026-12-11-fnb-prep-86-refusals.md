# Prep list, 86 board and Refusals log Implementation Plan

> **For agentic workers:** executed inline by the owner's instruction ("Do not put agents to work… You do everything"), using superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Three Food & Beverage tools inside the Daily Operations module: a kitchen prep list, an 86 board and an alcohol refusals log.

**Architecture:** New `fnb_*` tables in `public` with RLS through the set-based `private.rls_*` helpers, five new permission keys, module check `module_enabled('daily_operations')`. Prep and 86 are written directly under RLS; refusals only through `SECURITY DEFINER` functions (no update or delete grants). Action Centre kinds and a daily retention job are added in SQL. App pages use `runAction()` and appear under Food & Beverage.

**Tech stack:** Supabase Postgres 17 (local harness `scripts/db-local`), Next.js 16, next-intl, Zod, Vitest, Playwright + axe-core.

**Spec:** `docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md` (approved 11/12/2026).

## Global constraints

- Every table: `organisation_id`, `location_id`, RLS on, explicit policies and grants, nothing to `anon`; cross-tenant tests.
- `SECURITY DEFINER` functions: `set search_path = ''`, fully qualified names, caller checked.
- No customer names or photos in refusals; the app never claims to make the premises compliant.
- Dates Europe/London; times stored as `timestamptz` (UTC).
- One concern per migration; never edit a migration once applied anywhere.
- **The live database is not touched without the owner's separate permission.** All SQL runs on the local harness.
- Push only to `claude/mint-redesign` after the full checks, build and leak check.

## Review focus

1. A member of another business, or of another property without access, can read or count nothing.
2. A refusal cannot be changed or deleted by any app role, including the owner; only the retention job removes it.
3. An 86 item marked at 23:30 still shows until 04:00, and one marked at 04:30 lasts until the next morning (London time, including the clock-change days).
4. Department scoping on prep tasks: a pastry chef without access to the grill section's department sees only theirs.
5. Allergens or Stock switched off: the tools still work with free-text names; links to recipes or stock items are refused.

---

### Task 1: SQL suite first
**Files:** new `supabase/tests/fnb_test.sql`
- [ ] Write the suite against the tables and functions below (target ~20 tests): isolation per table, role limits per key, `anon` nothing, refusals immutable, notes append-only, review by `fnb.refusals_view` only, 86 expiry, retention deletes only old rows, department scoping, module off → no access.
- [ ] `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh fnb_test` — fails (tables missing).

### Task 2: Prep tables
**Files:** migration `…_fnb_prep.sql`
- [ ] `fnb_prep_items`, `fnb_prep_lists` (unique location/date/period), `fnb_prep_tasks`; policies, grants; function `fnb_build_prep_list(location, date, period)` copying active items at par.

### Task 3: 86 table
**Files:** migration `…_fnb_eighty_six.sql`
- [ ] `fnb_eighty_six` with `expires_at` default from a tested helper `private.fnb_next_reset(timestamptz)` (04:00 Europe/London next).

### Task 4: Refusals
**Files:** migration `…_fnb_refusals.sql`
- [ ] `fnb_refusals`, `fnb_refusal_notes`; functions `fnb_record_refusal(...)`, `fnb_review_refusal(id)`, `fnb_add_refusal_note(id, text)`; select policies (own for recorders, all for viewers).

### Task 5: Permissions, Action Centre, exports, retention
**Files:** migrations `…_fnb_permissions.sql`, `…_fnb_attention.sql`, `…_fnb_retention.sql`
- [ ] Keys `fnb.prep`, `fnb.prep_manage`, `fnb.eighty_six`, `fnb.refusals_record`, `fnb.refusals_view` with role-template defaults.
- [ ] Action Centre kinds `refusal_review` and `prep_open`; `log_export` kind `refusals`.
- [ ] Daily cron job: delete 86 history and refusals older than 12 months.
- [ ] Suite green; then `catalogue_test`, `table_grants_test`, `action_centre_test`, `export_audit_test` on the harness.

### Task 6: Check the official sources for the refusals wording
- [ ] Read the current Section 182 guidance (Licensing Act 2003) and Challenge 25 sources; record what they say with [V]/[S] tags in `docs/COMPLIANCE_CHECKLIST.md`, plus record-of-processing, retention and privacy-notice items. Screen text says only what the sources support.

### Task 7: App — permissions, actions, types
**Files:** `src/core/permissions.ts`, messages `permissionGroups`, `src/modules/fnb/` (actions with `runAction()` + Zod, tests), database types
- [ ] Failing Vitest for the Zod schemas and pure helpers (prep progress, 86 active, refusal reasons), then implement.

### Task 8: App — pages and hub cards
**Files:** `kitchen/prep`, `eighty-six`, `bar/refusals` routes; `_hubs/plan.ts` and `load.ts`
- [ ] Prep list: library, build today's list, tick tasks, assign, close.
- [ ] 86 board: mark and back, reason, who and when; read-only for people without `fnb.eighty_six`.
- [ ] Refusals: quick form (phone first), list, review, notes, download (audited).
- [ ] Hubs: Kitchen gets Prep progress and 86; Restaurant and Bar get 86 and refusals today. Plan tests first.

### Task 9: Verify and report
- [ ] Full checks and build; browser checks at 360 and desktop, light and dark, 0 axe violations; self-review (no agents) with test-first fixes.
- [ ] Docs: CHANGELOG, DATABASE_SCHEMA migration log, ARCHITECTURE decision, ROADMAP + shared checklist, help guide.
- [ ] Commit and push to `claude/mint-redesign`; report. **Ask the owner before applying the migrations to the live database.**
