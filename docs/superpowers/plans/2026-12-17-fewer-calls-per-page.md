# Fewer database calls per page: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner rule: no subagents) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every workspace page makes one shell database call (`workspace_context`) instead of five; the approvals and Regulatory badges arrive with the once-a-minute counts request.

**Architecture:** `workspace_context` gains `locations` and `aup_versions` (same function, `SECURITY INVOKER`, caller's RLS). The app reads them from the `Workspace` and falls back to today's queries when they are missing. The counts GET route also returns the two badges; a small browser store keeps badges per business and tab counts per area for 60 seconds and feeds the tabs, the approvals menu badge and the Regulatory button.

**Tech Stack:** Postgres 17 (Supabase), Next.js 16 App Router, React 19, Vitest, local DB harness.

**Spec:** `docs/superpowers/specs/2026-12-16-fewer-calls-per-page-design.md`

## Global Constraints

- British English in code comments and docs; all UI strings through next-intl (no new strings are expected).
- Migration in `supabase/migrations`, one concern, new timestamp; body copied from `20261210600200_workspace_level_rule.sql` plus the two keys; `set search_path = ''`; never edit an applied migration.
- Live migration only after the owner approves at the time. On live run only `workspace_context_test.sql`, `catalogue_test.sql`, `table_grants_test.sql`; everything else on the local harness.
- The acceptable use policy check stays server-side (database); no cookie.
- A badge or count that cannot be read shows nothing, never a wrong 0.
- No server-side caching across requests or people.
- Before each commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; UI/config changes also `rm -rf .next && pnpm build`; leak check prints 0; push to both branches fast-forward only.

## Review Focus

1. A person assigned to one property: the picker still offers only their properties (the app filter on `locations.access_all` / `assignedLocationIds` is unchanged).
2. Deploy before the migration: keys missing → properties and policy check fall back to their own queries; no one is wrongly sent to `/account/terms`.
3. Anonymous demo sessions are never asked to accept the policy (unchanged).
4. Someone without approve permissions or without Regulatory access gets no badge values from the counts route (the route checks, not only the UI).
5. After approving something on the Approvals pages, the approvals badge is not a minute stale (store reads fresh while the person is on `/approvals`).

---

### Task 1: `workspace_context` returns locations and policy acceptances

**Files:**
- Modify: `supabase/tests/workspace_context_test.sql`
- Create: `supabase/migrations/20261217090000_workspace_context_shell_reads.sql`

**Interfaces:**
- Produces: `workspace_context(p_slug)` JSON keys `locations: [{id, name, created_at}]` (non-archived, the caller's RLS view, ordered by `name, id`) and `aup_versions: text[]` (distinct `version` of the caller's own `legal_acceptances` rows with `document = 'acceptable-use-policy'`).

- [ ] **Step 1: Write the failing tests** — add W5–W8 to the suite (total 8), each raising `WC TEST FAILED: Wn …`:
  - W5 owner of org A gets `locations` with exactly org A's non-archived sites (create a second site, archive a third: length 2, no archived id), each object has `id`, `name`, `created_at`.
  - W6 no site of org B appears in org A's `locations` (cross-tenant), and `ub` calling with A's slug still gets null.
  - W7 `aup_versions` is `[]` before acceptance; after inserting one acceptance for `ua` (version `'9.9'`, the column only takes `n.n`) it is `["9.9"]`; an acceptance by `us` never shows in `ua`'s result.
  - W8 a team member (`us`) gets `locations` and `aup_versions` keys (arrays) and only their own acceptance.
  - Change the final line to `… PASSED: % of 8 checks …`.
- [ ] **Step 2: Run to see it fail** — `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh workspace_context` → expect `WC TEST FAILED: W5`.
- [ ] **Step 3: Write the migration** — `create or replace function public.workspace_context(p_slug text)` with the 20261210600200 body plus the two keys. Header comment: why (16/12/2026 stalls), what is unchanged.
- [ ] **Step 4: Run** — `scripts/db-local/test.sh workspace_context workspace_level catalogue table_grants rls_core legal_acceptances` → all PASSED (workspace_context 8/8).
- [ ] **Step 5: Commit** — `git add` the two files; message `feat(db): workspace_context returns locations and policy acceptances`.

### Task 2: The app reads them from the workspace

**Files:**
- Modify: `src/core/tenancy.ts`, `src/core/properties.ts`, `src/core/legal.ts`, `src/app/app/[orgSlug]/layout.tsx`
- Test: `src/core/workspace-shell-reads.test.ts` (new)

**Interfaces:**
- Consumes: Task 1 keys.
- Produces: `Workspace.locations: Property[] | null` (null when the key is missing) and `Workspace.acceptedAupVersions: ReadonlySet<string> | null`; `hasAcceptedAcceptableUseIn(ws: Workspace): Promise<boolean>` in `legal.ts` (uses the set when present, else the existing query; anonymous → true). `hasAcceptedAcceptableUse(userId, isAnonymous)` stays for `/account/terms`.

- [ ] **Step 1: Failing tests** (mock `@/lib/supabase/server` so any `.from()` call is recorded):
  - `listMyProperties` with `ws.locations` set makes no query and returns the assigned subset for a non-`access_all` workspace, all for `access_all`.
  - `listMyProperties` with `ws.locations === null` queries `locations` (today's behaviour).
  - `hasAcceptedAcceptableUseIn` returns true when `acceptedAupVersions` has `LEGAL_VERSION`, false when it lacks it, with no query; falls back to the query when null; true for anonymous without a query.
- [ ] **Step 2: Run** `pnpm vitest run src/core/workspace-shell-reads.test.ts` → FAIL (functions/fields missing).
- [ ] **Step 3: Implement** — map the keys in `getWorkspace` (`Array.isArray` → value, else null); `listMyProperties` uses `ws.locations ?? <query>`; layout calls `hasAcceptedAcceptableUseIn(workspace)`. Fix any test fixtures that build a `Workspace` (`pnpm typecheck` lists them) with `locations: null, acceptedAupVersions: null`.
- [ ] **Step 4: Run** the new test, then `pnpm typecheck && pnpm test` → all pass.
- [ ] **Step 5: Commit** — `perf: properties and policy check come with the workspace`.

### Task 3: Badges come with the once-a-minute counts

**Files:**
- Modify: `src/components/app-shell/tab-counts.ts`, `src/components/app-shell/tab-counts-server.ts`, `src/app/app/[orgSlug]/tab-counts/route.ts`, `src/components/app-shell/area-tabs.tsx`, `src/components/app-shell/live-badge.tsx`, `src/components/app-shell/regulatory-button.tsx`, `src/components/app-shell/app-shell.tsx`
- Create: `src/components/app-shell/shell-counts.ts` (browser store)
- Test: `src/components/app-shell/shell-counts.test.ts` (new), update `area-tabs.test.tsx`, `live-badge.test.tsx`

**Interfaces:**
- Produces: route query `?h=<tab>`… plus optional `b=approvals` / `b=regulatory`; response `{ counts, late, badges?: { approvals?: number | null; regulatory?: number | null } }` (`TabCountsResult` gains optional `badges`). Server: `computeTabCounts(orgSlug, hrefs, badges: ("approvals" | "regulatory")[])` reads a badge only when `canApprove(ws)` / `showsRegulatory(ws)`, each `.catch(() => null)`; hrefs may be empty when only badges are asked.
- Store: `readShellCounts({ url, areaKey, badges, fresh }): Promise<{ counts, late, badges }>` — badges cached per URL, tab counts per area key, 60 s each; `fresh: true` skips both caches. `useShellCounts(...)` hook for components.

- [ ] **Step 1: Failing tests**:
  - store: two reads within 60 s → one fetch; after 60 s → second fetch; a second area within 60 s fetches tabs only (no `b=`); `fresh` always fetches; a failed fetch leaves badges `undefined` (no badge).
  - server: badges omitted when the workspace cannot approve / has no Regulatory access even if asked; `null` when the read throws.
  - live-badge: the approvals entry shows the store's number, nothing while loading or on null.
- [ ] **Step 2: Run** the three test files → FAIL.
- [ ] **Step 3: Implement** — app-shell stops starting `countApprovals` / `regulatoryBadgeCount`; passes `countsUrl`, `wantsApprovals = canApprove(ws)`, `wantsRegulatory = showsRegulatory(ws)` to a client `ShellCountsProvider` (replacing `LiveCountsProvider`'s promise) that reads the store once per navigation (`fresh` when the path starts with `<base>/approvals`); `AreaTabs` and `RegulatoryButton` take values from it. Keep the labels and markup unchanged.
- [ ] **Step 4: Run** tests, `pnpm typecheck && pnpm lint && pnpm test`, `rm -rf .next && pnpm build` → all pass.
- [ ] **Step 5: Commit** — `perf: shell badges come with the once-a-minute counts`.

### Task 4: Measure, check, document, ask before live

**Files:**
- Modify: `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md` (migration log), `docs/ARCHITECTURE.md` (decisions table), `CLAUDE.md` (suite count 8/8)

- [ ] **Step 1: Call count before/after** — against the local harness (`scripts/db-local`) with `log_statement = 'all'` on the harness only, load one workspace page as a member with the old build (main before Task 2) and the new build; count statements from PostgREST for that request. Expected: shell calls 5 → 1 for the page; badges and counts in one separate request.
- [ ] **Step 2: Browser check** — one workspace page at 360 px and desktop, light and dark: tabs, approvals badge and Regulatory button show their numbers; 0 axe violations; no sideways scroll.
- [ ] **Step 3: Docs** — CHANGELOG entry (why, what, numbers), migration log line, decision row (approach C, owner 16/12/2026).
- [ ] **Step 4: Self-review** of the branch diff against this plan's Review Focus; fix findings test-first.
- [ ] **Step 5: Commit and push** both branches (checks, leak check 0).
- [ ] **Step 6: Ask the owner** to apply the migration to live; once approved, apply it, run `workspace_context_test.sql`, `catalogue_test.sql`, `table_grants_test.sql` on live and read `get_advisors` (security).
