# Regulatory Intelligence R3 (AI analysis) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner rule: no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explain regulatory documents and answer questions about them without any AI service now. AI analysis is built in but stays switched off until the owner approves a provider and a budget.

**Architecture:**
- Analyses are written to the existing immutable `reg_analyses` table:
  - `ai_practice`: a deterministic explanation built from the document's own text, which costs nothing;
  - `ai_live`: an answer from the AI Core gateway with a fixed JSON form, whose claims are checked against the extract.
- A platform admin starts analysis with a Console button (owner decision, 11/12/2026). There is no cron path and no new secret.
- Live analysis needs four things: the AI Core flags (`liveAvailable()`), the existing server proof (`private.ai_server_proof_ok`), and a platform monthly budget above zero in `private.app_settings` (default 0, which means off).
- Four read-only Assistant tools let people ask about regulations, under their own RLS. Practice mode answers from those tools as it does today.

**Tech Stack:** Supabase Postgres (migration + SQL suite), Next.js 16 server actions, AI Core (`src/core/ai`), Zod, Vitest, next-intl.

**Spec:** docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md §8 (Analysis), §13 R3, §14.4.

## Global Constraints

- Information only. Every explanation and answer carries this fixed line: "This is information, not legal advice. Taventra is not a solicitor or regulator." (en-GB messages).
- Never presented as a guarantee of compliance. Missing evidence is stated, never filled in.
- Every claim cites anchors present in the extract. A claim whose quoted text is not found in the cited sections is dropped, and "Still to verify" gains a line.
- Fetched content is untrusted. It reaches a model only inside a delimited untrusted-content block, and live analysis runs with no tools.
- Businesses see an AI analysis (`ai_practice` or `ai_live`) only for a version a platform admin has verified. Rules analyses stay visible as today.
- Cost:
  - per-run cap is the AI Core's 20p (`RUN_COST_LIMIT_MILLIPENCE`);
  - the platform monthly budget is `reg_ai_monthly_budget_pence`, default `0`;
  - live analysis is refused when the cost recorded this month plus the run cap would pass the budget.
- No HR, pay or health data. The tools' sensitivity is `operational`, and regulatory content is public information.
- New permission keys: none (the tools use `regulatory.view`). The module key is `regulatory_intelligence`.
- British English, DD/MM/YYYY, all strings in `src/messages/en-GB.json`.
- Migration `20261213003900_reg_ai_analysis.sql`. Applying it to live needs the owner's approval at the time.

## Review Focus

1. **A quote that is close but not exact** (extra spaces, curly quotes, a different case). The checker must normalise whitespace and quotes. Anything else not found is dropped.
2. **A version with no sections, or only a withdrawn notice.** No analysis is recorded; the queue skips it and does not loop.
3. **A model reply that is not valid JSON or breaks the schema.** The run is recorded as failed with no analysis stored, and the version stays waiting.
4. **The budget reached partway through a batch.** The remaining versions are left waiting and nothing is recorded as live.
5. **A business reader on an unverified version.** The reader shows no AI explanation; Rules classification is still shown.

---

### Task 1: Database: analysis queue, recording, budget, visibility, tool catalogue

**Files:**
- Create: `supabase/migrations/20261213003900_reg_ai_analysis.sql`
- Create: `supabase/tests/regulatory_r3_test.sql`

**Interfaces (produces):**
- `private.reg_ai_runs (id uuid pk, version_id uuid → reg_item_versions, actor uuid, method text check in ('ai_practice','ai_live'), model text, input_tokens int, output_tokens int, cost_millipence int not null default 0, outcome text check in ('recorded','failed','skipped'), error text check (length <= 500), created_at timestamptz)`. RLS on, no grants.
- `private.app_settings` row `reg_ai_monthly_budget_pence` = `'0'`.
- `public.reg_admin_analysis_queue(p_limit int default 10) returns jsonb`. Platform admin only. It returns current versions of items in `('awaiting_verification','verified','analysed')` that have sections and no `ai_practice`/`ai_live` analysis of the method asked for, oldest first. Each entry is `{version_id, item_id, title, authority, previous_version_id, sections:[{anchor, heading, body}]}`, with bodies capped at 60,000 characters in total per version.
- `public.reg_admin_ai_status() returns jsonb`. Platform admin only. It returns `{budget_pence, used_millipence_this_month, waiting_practice, waiting_live}`.
- `public.reg_admin_record_analysis(p_version uuid, p_method text, p_fields jsonb, p_run jsonb, p_proof text default null) returns uuid`. Platform admin only.
  - `p_method` must be `ai_practice` or `ai_live`, and `p_fields` must have the keys `points`, `duties`, `dates`, `still_to_verify` (arrays).
  - For `ai_live` it needs `private.ai_server_proof_ok(p_proof)`, and the cost recorded this month plus `p_run->>'cost_millipence'` must be within the budget. Otherwise it raises `ai_live_refused`.
  - It inserts `reg_ai_runs`, then `reg_analyses (method, ai_run_id, fields)`, then a `reg_events` row of kind `analysed`, and returns the analysis id.
- `public.reg_admin_record_analysis_failure(p_version uuid, p_method text, p_run jsonb)`. Inserts a `reg_ai_runs` row with outcome `failed`.
- The `reg_analyses` select policy is replaced. Readers see `method = 'rules'`, or rows whose version has a `reg_verifications` row with `decision = 'verified'`. Platform admins see all.
- `private.ai_core_tools` rows `reg_search`, `reg_item`, `reg_obligations`, `reg_controls`: operational, read, `regulatory.view`, `department`, modules `{regulatory_intelligence}`.

- [ ] **Step 1: Write the failing suite** `regulatory_r3_test.sql` (self-rolling-back `do` block, pattern of `regulatory_monitor_test.sql`). Tests:
  - T1 anon has no execute on the five new public functions.
  - T2 a business manager calling any `reg_admin_*` new function gets 42501.
  - T3 the queue lists a version with sections and no AI analysis, and skips a version with no sections.
  - T4 recording `ai_practice` returns an id, and the queue no longer lists that version for practice.
  - T5 bad `p_fields` (missing `duties`) raises `invalid_fields`.
  - T6 `ai_live` with a wrong proof raises `ai_live_refused`.
  - T7 `ai_live` with a good proof but budget `0` raises `ai_live_refused`.
  - T8 with budget 100p and 99,000 millipence used this month, a run costing 2,000 is refused.
  - T9 a business reader cannot see the `ai_practice` row of an unverified version but can see its `rules` row.
  - T10 after the version is verified, the reader sees the `ai_practice` row.
  - T11 `reg_ai_runs` has no grants to `authenticated` or `anon`.
  - T12 the four tool names are in `private.ai_core_tools` with permission `regulatory.view` and module `regulatory_intelligence`.
  - T13 `reg_analyses` stays immutable (update raises).

- [ ] **Step 2: Run on the local harness to see it fail.** Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh regulatory_r3_test`. Expected: FAIL (function `reg_admin_analysis_queue` does not exist).
- [ ] **Step 3: Write the migration** with the interfaces above. Every function is `security definer`, `set search_path = ''`, starts with `perform private.check_reg_admin()`, has fully qualified names and explicit revoke/grant (`authenticated` only).
- [ ] **Step 4: Run it to pass.** Run: `scripts/db-local/migrate.sh && scripts/db-local/test.sh regulatory_r3_test regulatory_test regulatory_monitor_test catalogue_test table_grants_test ai_core_test ai_readiness_test`. Expected: all `TESTS PASSED`.
- [ ] **Step 5: Commit** (`feat(regulatory): R3 analysis queue, recording and budget (database)`).

### Task 2: Pure analysis core: schema, citation check, practice explainer, prompt

**Files:**
- Create: `src/modules/regulatory/analysis/schema.ts`, `check.ts`, `practice.ts`, `prompt.ts`, each with a `*.test.ts` beside it.

**Interfaces (produces):**
- `schema.ts`: `analysisFieldsSchema` (Zod):
  - `{ points: Claim[] (≤8), duties: Claim[] (≤12), dates: DateClaim[] (≤8), still_to_verify: string[] (≤10, each ≤300) }`;
  - `Claim = { text: string ≤400, anchors: string[] 1–4, quote: string 8–400 }`;
  - `DateClaim = Claim & { date: "YYYY-MM-DD", kind: "in_force" | "deadline" | "consultation_closes" | "other" }`.
  - Type `AnalysisFields`.
- `check.ts`: `checkCitations(fields: AnalysisFields, sections: {anchor: string; body: string}[]): { fields: AnalysisFields; dropped: number }`.
  - It keeps a claim only if every cited anchor exists and the normalised quote is in the normalised body of at least one cited anchor. Normalising means: collapse whitespace, straighten curly quotes and dashes, lower-case.
  - Each dropped claim adds `"A statement could not be matched to the text and was removed."` to `still_to_verify`, once per run.
- `practice.ts`: `practiceAnalysis(sections, changes: {added?: string[]; changed?: string[]; removed?: string[]} | null): AnalysisFields`.
  - Points: the first sentence of up to 5 changed or added sections (or of the first 5 sections when there is no comparison), with the sentence as the quote.
  - Dates: every match of `/come(?:s)? into force on (\d{1,2})(?:st|nd|rd|th)? (January|…|December) (\d{4})/i`, as `in_force`.
  - Duties: sentences containing `\bmust\b|\bshall\b|\bis required to\b` (up to 8).
  - `still_to_verify` always holds `"Practice explanation: picked from the text automatically, not interpreted."`
  - Output always passes `checkCitations` with 0 dropped.
- `prompt.ts`: `buildAnalysisRequest(item: {title: string; authority: string}, sections, changes): { system: string; user: string }`.
  - The system prompt fixes the JSON schema, cite-only-anchors, "say what is missing" and no legal advice.
  - The user content wraps each section as `<untrusted_section anchor="…">…</untrusted_section>`, with any `</untrusted_section>` in a body escaped.

- [ ] **Step 1: Write the failing tests.**
  - `check.test.ts`: exact quote kept; curly-quote and extra-space quote kept; unknown anchor dropped with one `still_to_verify` line; quote from another section dropped.
  - `practice.test.ts`: the Environmental Permitting-style "come into force on 6th January 2027" gives date `2027-01-06`; output passes `checkCitations` with 0 dropped; empty sections give empty arrays plus the practice line.
  - `schema.test.ts`: rejects 13 duties and an empty `anchors`.
  - `prompt.test.ts`: a body containing `</untrusted_section>` is escaped; every anchor appears once.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/regulatory/analysis`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the four files to the interfaces.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** (`feat(regulatory): analysis schema, citation check, practice explainer`).

### Task 3: Runner and Console button

**Files:**
- Create: `src/modules/regulatory/analysis/run.ts` (+ `run.test.ts`)
- Modify: `src/app/admin/regulatory/actions.ts` (new `analyseWaiting` action), the Console regulatory page (status panel and button), `src/messages/en-GB.json`

**Interfaces:**
- Consumes: Task 1 RPCs; Task 2 `practiceAnalysis`, `checkCitations`, `buildAnalysisRequest`, `analysisFieldsSchema`; `AiGateway`, `liveAvailable()`, `runSecret()` and the anthropic provider from `src/core/ai`.
- Produces: `analyseWaiting(deps: { rpc: Rpc; live: { gateway: AiGateway; proof: string } | null }, limit = 10): Promise<{ recorded: number; failed: number; method: "ai_practice" | "ai_live"; stoppedForBudget: boolean }>`.
  - With `live` null, it records `ai_practice` for the practice queue.
  - With `live` set, it reads the live queue. For each version it calls the gateway (no tools), parses with `analysisFieldsSchema`, runs `checkCitations` and records `ai_live` with model, tokens and cost.
  - A parse failure is recorded with `reg_admin_record_analysis_failure`.
  - An `ai_live_refused` error stops the batch with `stoppedForBudget: true`.
- The server action uses the admin guard (`src/app/admin/guard.ts`). Live is used only when `liveAvailable()` and the status budget is above 0; otherwise it runs practice. It revalidates the Console page.

- [ ] **Step 1: Failing tests** in `run.test.ts` with fake `rpc` and the mock provider:
  - practice records one analysis per queued version;
  - a live reply with one unmatched quote records it with 1 dropped;
  - invalid JSON records a failure and continues;
  - `ai_live_refused` on the second version stops with `stoppedForBudget` and 1 recorded.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/regulatory/analysis/run.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `run.ts`, the action and the panel.
  - The panel shows: mode ("Practice: no AI service" or "Live AI"), budget and used this month (£, 2 dp), versions waiting, and the button "Analyse waiting versions".
  - The result is shown as a toast: "{n} explained, {f} failed".
- [ ] **Step 4: Run** the test file plus `pnpm vitest run src/app/admin`. Expected: PASS.
- [ ] **Step 5: Commit** (`feat(regulatory): analyse waiting versions from the Console`).

### Task 4: Reader: explanation panel and removed sections

**Files:**
- Modify: `src/modules/regulatory/items.ts` (load the latest visible AI analysis for the current version and the previous version's sections for `changes.removed`), the item reader component under `src/modules/regulatory/components/`, `src/messages/en-GB.json`
- Test: `src/modules/regulatory/queries.test.ts` or a new `explanation.test.ts` for the shaping function

**Interfaces:**
- Produces: `explanationFor(rows: {method: string; fields: unknown; created_at: string}[]): { method: "ai_practice" | "ai_live"; fields: AnalysisFields } | null`. It prefers the newest `ai_live`, then `ai_practice`, and ignores rows that fail the schema. The reader item gains `explanation` and `removedSections: {anchor; heading; body}[]`.
- UI:
  - An "Explanation" card above the sections, headed "Practice explanation (picked from the text, no AI)" or "AI explanation, checked against the text".
  - Each point, duty and date links to `#anchor`, with "Still to verify" listed and the fixed information-only line.
  - A "Removed in this version" list under the sections.
  - Uses existing tokens and components.

- [ ] **Step 1: Failing test** for `explanationFor`: newest `ai_live` wins over a newer `ai_practice`; a malformed row is ignored; none gives null.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** the loader, shaping and card. `items.ts` stays at one extra parallel query.
- [ ] **Step 4: Run** the regulatory vitest folder. Expected: PASS. Browser check at 360 px and desktop, light and dark, 0 axe violations, on a verified item after recording a practice analysis on the local server.
- [ ] **Step 5: Commit** (`feat(regulatory): explanation card and removed sections in the reader`).

### Task 5: Assistant tools

**Files:**
- Create: `src/core/ai/tools/regulatory.ts` (+ `regulatory.test.ts`)
- Modify: `src/core/ai/tools/operational.ts` (append `REGULATORY_TOOLS` to `OPERATIONAL_TOOLS`), `src/core/ai/providers/practice.ts` (`TOOL_KEYWORDS`), the compose wording for these tools in `src/core/ai/compose.ts`, parity tests in `src/core/ai/eval/staff-wiring.test.ts` and `src/core/ai/gate.test.ts`, `src/messages/en-GB.json`

**Interfaces (all read, Level 1, `regulatory.view`, modules `["regulatory_intelligence"]`, minLevel `department`, `departmentScoped: false`, sensitivity `operational`):**
- `reg_search` `{ query: string 2–80, category?: RegCategory }`. Up to 10 items from `reg_items` the reader can see, with status in `verified`/`analysed`, `title ilike %query%` (`%` and `_` escaped), and jurisdiction overlapping the business's nations when set. Returns `{ items:[{id,title,authority,status,categories,jurisdictions,effective_from}] }`, source path `/regulatory/item/{id}`.
- `reg_item` `{ itemId: uuid }`. The item, its verified facts, the official summary, the explanation (Task 4 `explanationFor`, verified versions only) and up to 5 section headings.
- `reg_obligations` `{ status?: "open" | "all" }`. The business's `reg_obligations` (`requirement`, item title, `responsible_role`, `effective_from`, `review_due`, `status`; "open" means `action_required`), up to 25, ordered by `review_due` nulls last, then id.
- `reg_controls` `{ itemId: uuid }`. `reg_control_links` for this business's obligations on that item (`kind` and `ref_id`), with the linked record's title resolved through the existing `src/modules/regulatory/controls.ts` helpers, up to 25.
- Practice keywords:
  - `reg_search`: `/\b(regulat\w*|legislation|laws?|guidance|rules? on|new rules|compliance|legal requirements?)\b/i`
  - `reg_obligations`: `/\b(obligations?|what do we need to do|duties|deadlines?)\b/i`
- Composed statements are labelled "Verified fact" (verified items), "Not yet verified" (analysed) or "Suggestion". Every regulatory answer ends with the information-only line.

- [ ] **Step 1: Failing tests** in `regulatory.test.ts` with a fake db:
  - search escapes `%`;
  - search drops `awaiting_verification`;
  - `reg_item` returns no explanation for an unverified version;
  - every tool passes `defineTool`.
- [ ] **Step 2: Failing parity tests:** add the four names to the expected lists in `staff-wiring.test.ts`/`gate.test.ts`. Run `pnpm vitest run src/core/ai`. Expected: FAIL.
- [ ] **Step 3: Implement** the tools, keywords and compose wording.
- [ ] **Step 4: Run** `pnpm vitest run src/core/ai src/modules/regulatory`. Expected: PASS.
- [ ] **Step 5: Commit** (`feat(ai): regulatory Assistant tools`).

### Task 6: Verify, docs, review, ask for live

- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`. All 0.
- [ ] Local harness: `regulatory_r3_test`, `regulatory_test`, `regulatory_monitor_test`, `ai_core_test`, `ai_readiness_test`, `catalogue_test`, `table_grants_test` all pass.
- [ ] Docs:
  - CHANGELOG;
  - DATABASE_SCHEMA migration log (not yet live);
  - ARCHITECTURE decisions table ("R3 analysis is started by a platform admin from the Console; live needs flags, proof and a platform budget");
  - COMPLIANCE_CHECKLIST (AI explanation wording, citation check);
  - CLAUDE.md suite list (`regulatory_r3_test.sql`);
  - ACTIVATION (how to switch live analysis on);
  - ROADMAP and shared checklist (build-07a) ticked only once live.
- [ ] Self-review of the whole branch (owner rule: no subagents), findings fixed test-first.
- [ ] Commit, leak check 0, push both branches fast-forward.
- [ ] Ask the owner to approve applying `20261213003900_reg_ai_analysis` to live (then run `regulatory_r3_test` only if development-safe, plus `catalogue_test` and `table_grants_test` on live, and `get_advisors`).
