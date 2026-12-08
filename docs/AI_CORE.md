# Taventra AI Core (v0)

The AI Core is the shared layer that every assistant feature calls a model through. v0 runs the **Manager Copilot** and a **daily briefing** at **Level 1 (Recommend)** only. It extends the existing assistant module (`src/modules/assistant`); it is not a second assistant.

**Status (08/12/2026):** practice mode (deterministic, no model) is active. The live model adapter exists but is **disabled**; no model has been called and no API key exists. See _Activation_ below.

## Layout

| Path                                | What it is                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/ai/types.ts`              | Provider interface (`AiProvider.generate(AiRequest) → AiResponse`), message and tool-call blocks, `AiProviderError` kinds                     |
| `src/core/ai/models.ts`             | **The only file that names models.** Tiers (small, mid, top), routing per task class, prices [S] and the pence rate [A], cost estimate        |
| `src/core/ai/flags.ts`              | Kill switch, live flag, key presence, authority levels                                                                                       |
| `src/core/ai/gateway.ts`            | Every model call: timeout, retries with backoff, per-run cost cap, monthly budget remaining, usage and cost accounting                       |
| `src/core/ai/providers/practice.ts` | Deterministic practice provider: keyword planner and composer (the default, and the fallback for any live failure)                          |
| `src/core/ai/providers/mock.ts`     | Scripted provider for tests and evaluation                                                                                                   |
| `src/core/ai/providers/anthropic.ts` | Live adapter (server-only). Refuses with `not_configured` unless the kill switch is off, the flag is on and a key is present                 |
| `src/core/ai/tools/registry.ts`     | Tool definitions: name, description, zod input schema, modules, permission, sensitivity, read/write, maximum authority level                |
| `src/core/ai/tools/policy.ts`       | Policy engine: static refusal, input validation, property check, execution as the signed-in person, explicit "not permitted" results       |
| `src/core/ai/tools/operational.ts`  | The eight read-only Level 1 tools                                                                                                            |
| `src/core/ai/orchestrator.ts`       | Tool loop: at most 8 tool calls and 5 turns per run, source numbering (S1, S2, …), context pack and system prompt                            |
| `src/core/ai/answer.ts`             | Answer schema (labelled statements with citations) and the faithfulness guard                                                                |
| `src/core/ai/compose.ts`            | Deterministic statements from tool results (practice mode and the briefing)                                                                  |
| `src/core/ai/audit.ts`              | Audit store: Supabase (`ai_run_*` functions) and an in-memory twin for tests                                                                 |
| `src/core/ai/copilot.ts`            | `askManagerCopilot()` and `dailyBriefing()`: mode choice, fallback, guard, audit                                                             |
| `src/core/ai/eval/`                 | Golden cases and red-team tests (Vitest, mock and practice providers only)                                                                   |
| `src/modules/assistant/core.ts`     | Module glue: builds the Copilot's dependencies from the workspace; maps results to the assistant's `Answer`                                  |

Core does not import from modules. The allergen intercept (`isCopilotAllergenQuestion`) stays in the assistant module and runs before the AI Core is called.

## Answers

Every answer is a list of statements. Each has a **label** and **citations**:

| Label            | Meaning                                                           | Citation   |
| ---------------- | ----------------------------------------------------------------- | ---------- |
| `verified`       | Read directly from a record                                       | required   |
| `calculated`     | Worked out from records (for example planned hours minus budget) | required   |
| `forecast`       | A forecast held in the records (for example expected covers)     | required   |
| `recommendation` | A suggested next step                                             | optional   |
| `unknown`        | Could not be checked (refused, failed or not recorded)            | none       |

**Faithfulness guard** (`guardStatements`): a statement whose numbers do not all appear in this run's tool results, the question or today's date is removed, and the answer says so. A fact label without a valid source id is downgraded to `unknown`. The guard runs for every provider, including practice.

## Tools and policy

Each tool declares its sensitivity class: `operational` or `personal`. **`hr_pay` and `health` are refused by design**: `defineTool()` throws for them, and the database cannot store them (`ai_tool_calls.sensitivity` check). Questions about pay, sickness, injuries, disciplinary matters and similar topics get a fixed "not answered here" statement.

| Tool                    | Source                         | Modules                  | Permission             | Sensitivity |
| ----------------------- | ------------------------------ | ------------------------ | ---------------------- | ----------- |
| `action_centre_items`   | `action_items()`               | none                     | `assistant.copilot`    | operational |
| `checklists_today`      | `todays_checklists()`          | daily_operations         | `checklists.complete`  | operational |
| `food_safety_today`     | `report_food_safety()`         | reporting, food_safety   | `reports.view`         | operational |
| `maintenance_open_jobs` | `mt_jobs` (open statuses)      | maintenance              | `maintenance.report`   | operational |
| `certificates_expiring` | `certificates` + names         | staff                    | `staff.view`           | personal    |
| `labour_summary`        | `report_labour()` (≤ 31 days)  | reporting, rota          | `reports.view`         | operational |
| `approvals_waiting`     | `approvals_count()`            | none                     | `assistant.copilot`    | operational |
| `incidents_open`        | `incident_reports` (open)      | incidents                | `incidents.report`     | operational |

The labour tool returns hours only, never pay. The incidents tool never reads descriptions and labels accident reports "Accident report".

The policy engine runs every call **as the signed-in person** (the server Supabase client; RLS applies; there is no service-role client). The order is: unknown tool, sensitivity, modules, permission, write disabled, authority level, input validation (zod), property access, then the query. A refusal is always an explicit `not_permitted` result with a reason (`unknown_tool`, `module_off`, `permission`, `location`, `sensitivity`, `authority`, `write_disabled`, `database_refused`) and a message telling the model not to guess. It is never an empty result.

## Authority levels

| Level | Name      | State in v0                                                                                    |
| ----- | --------- | ---------------------------------------------------------------------------------------------- |
| 1     | Recommend | **Active.** Read-only tools; answers and suggestions only                                        |
| 2     | Prepare   | Present, disabled. Write tools must declare level ≥ 2; `ai_proposals` exists, nothing writes it |
| 3     | Execute   | Present, disabled                                                                               |

`MAX_ACTIVE_AUTHORITY_LEVEL = 1` in `flags.ts`, and `ai_run_begin()` refuses any other level, so turning on Level 2 needs a code change and a migration.

## Gateway, budget and kill switches

- **Routing:** `models.ts` maps task classes (`classify`, `sop_answer`, `copilot`, `briefing`, `analysis`) to tiers. Copilot and briefing use the mid tier.
- **Timeout and retries:** 20 s per attempt, two attempts, backoff for timeouts, rate limits and outages only.
- **Cost cap per run:** 20,000 millipence (20p) estimated. The orchestrator stops calling the model once it is reached.
- **Monthly budget per business:** `ai_settings.monthly_budget_pence` (default £5). `ai_run_begin()` refuses a live run once this month's estimated live spend (Europe/London calendar month) reaches it. The Copilot then answers in practice mode.
- **Rate limit:** 30 runs an hour per person (`ai_run_begin()`).
- **Kill switches:** `AI_CORE_KILL_SWITCH=1` (environment, all businesses) and `ai_settings.core_paused` (one business, `ai_set_core_controls()`, assistant managers only, audited). Either one forces practice mode.
- **Fallback:** any provider error, refusal or unparseable answer falls back to practice mode and reuses tool results already fetched. The answer says it is a practice answer.

## Audit tables (migrations `20261209200000`–`20261209200400`)

- `ai_runs`: one row per Copilot question or briefing. Records who asked, the property, mode, level, provider, model, tokens, estimated cost, number of tool calls, fallback, how many statements the guard removed, and each statement's label and sources. The answer text is never stored.
- `ai_tool_calls`: every tool call, with its outcome, reason, sensitivity, read/write class, input and source references.
- `ai_proposals`: Level 2 proposals (empty in v0).

RLS: people see their own rows; holders of the new **`assistant.audit`** permission (owner and admin templates) see their business's. There are no direct writes (select-only grants; `ai_run_begin`, `ai_run_tool_call` and `ai_run_finish` are the only writers). A closed run and its tool calls are immutable, enforced by triggers; only foreign-key cascades get through. **Retention:** `private.purge_ai_core()` runs daily at 03:47 (pg_cron) and deletes runs older than 90 days, with their tool calls and proposals.

SQL suite: `supabase/tests/ai_core_test.sql` (14 checks).

## Evaluation

`src/core/ai/eval/golden.test.ts` has 26 golden questions with fixtures for an owner, a department manager, a team member and the owner of another business. It checks tool choice, citations, labels and wording, a ≥ 90 % pass rate, that every number traces to tool data, and the briefing. `redteam.test.ts` covers what each persona may use, refusals with no names leaked, invented figures, HR & pay tool names, other businesses and unassigned properties, database refusals, the 8-call limit, registry governance and the allergen intercept. `gateway.test.ts` covers retries, timeouts, the cost cap, routing, flags, the guard and every fallback path. None of these makes a model call.

## Activation (not done; owner decision)

1. Owner approval of the spend under the £100 budget (record in docs/BUDGET.md) and of the provider as a sub-processor: DPA, DPIA update, privacy notice and COMPLIANCE_CHECKLIST entries.
2. Re-check prices and the USD→GBP rate in `models.ts` against the provider's current price list ([S]/[A] tags there).
3. Add `ANTHROPIC_API_KEY` and `AI_CORE_LIVE=1` as server-only environment variables in Vercel (owner action; never committed).
4. Per business: set the assistant to live mode in Settings and choose a monthly budget (`ai_set_core_controls`).
5. Run the evaluation suites against the live adapter in a development project, with the owner's approval of the cost, before any customer uses it.

To switch it off again: unset `AI_CORE_LIVE`, set `AI_CORE_KILL_SWITCH=1`, or pause one business with `core_paused`.
