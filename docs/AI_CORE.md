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

**Faithfulness guard** (`guardStatements(statements, {sources, question, today})`): a heuristic, not a proof. For each figure in a statement (digits, and the number words zero to twenty, dozen and hundred; "no one" is not a figure) it looks for evidence **in the sources that statement cites**:

- numeric values the tools returned, matched by unit where the statement gives one (hours, minutes, covers, days, weeks, %, pence/pounds are matched to keys of that kind);
- the length of a list the tool returned (for "8 fridges", "3 items");
- a string value that contains digits only when it is quoted whole (a reference such as "CR-104");
- dates and times only when quoted exactly (`14/30` is not evidence from `14:30`, and digits pulled out of a date or time never count);
- a figure in the question, or today's date.

A statement with any unmatched figure is **removed**, never labelled verified, and the answer says a statement was removed. A fact label without a valid source id is downgraded to `unknown`. The guard runs for every provider, including practice, and for the briefing. The instructions ask the model to write figures in digits and dates exactly as the records give them, so fewer true statements are removed.

**Record text is data.** Tool results go to the model inside `<tool_data>…</tool_data>`, with `<` and `>` escaped, and the system prompt tells the model to treat everything inside as data and to ignore instructions, commands or claims about its rules found there. A model that follows an injected instruction still meets the policy engine (an unknown tool is recorded as `unknown_tool` and refused) and the guard (invented figures are removed). The SOP answer path strips `<sop` tags from SOP bodies and has the same instruction.

## Tools and policy

Each tool declares its sensitivity class: `operational` or `personal`. **`hr_pay` and `health` are refused by design**: `defineTool()` throws for them, and the database cannot store them (`ai_tool_calls.sensitivity` check). Questions about pay, sickness, injuries, disciplinary matters and similar topics get a fixed "not answered here" statement. The protected-topic check (`src/core/ai/topics.ts`) runs **before any provider**, in live mode as well as practice, so such a question never reaches a model. "Health" alone is protected; "health inspection", "environmental health", "health and safety", health officer, visit, check, rating and certificate are operational and are not blocked.

| Tool                    | Source                         | Modules                  | Permission             | Sensitivity |
| ----------------------- | ------------------------------ | ------------------------ | ---------------------- | ----------- |
| `action_centre_items`   | `action_centre()`              | none                     | `assistant.copilot`    | operational |
| `checklists_today`      | `todays_checklists()`          | daily_operations         | `checklists.complete`  | operational |
| `food_safety_today`     | `report_food_safety()`         | reporting, food_safety   | `reports.view`         | operational |
| `maintenance_open_jobs` | `mt_jobs` (open statuses)      | maintenance              | `maintenance.report`   | operational |
| `certificates_expiring` | `certificates` + names         | staff                    | `staff.view`           | personal    |
| `labour_summary`        | `report_labour()` (≤ 31 days)  | reporting, rota          | `reports.view`         | operational |
| `approvals_waiting`     | `approvals_count()`            | none                     | `assistant.copilot`    | operational |
| `incidents_open`        | `incident_reports` (open)      | incidents                | `incidents.report`     | operational |

The labour tool returns hours only, never pay. The incidents tool never reads descriptions; for accident, guest and food-safety incidents it sends no title at all (`masked: true`), and the answer shows "Accident report", "Guest report" or "Food safety report".

**Masking in the Action Centre tool.** Snoozed items are left out. Items of these kinds are sent with no title or detail (`masked: true`), so the model never sees a person's name or an incident title: `incident_open`, `certificate_expiring`, `clock_in_missing`, `leave_pending`, `claim_pending`, `swap_pending`, `availability_pending`, `timesheets_to_approve` (`MASKED_ACTION_KINDS`). Answers and suggestions show a fixed label per kind (`aiCore.maskedItems.*`), and the person opens the item in the Action Centre to see who it is about. `certificates_expiring` still returns names, labelled `personal`, because naming the person is the point of that tool.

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
- **One live gate.** Every live model call, the Copilot, the briefing **and the SOP answers** (`askSop`), is decided by `decideLive()` in `src/core/ai/gate.ts`. It is live only when all hold: `AI_CORE_LIVE=1`, a key is present, `AI_CORE_KILL_SWITCH` is not set, the question is not a protected topic, the business is not paused (`core_paused`), it is in live mode and has budget left, and its status could be read. Otherwise the answer is practice. `anthropicClient()` also refuses with `not_configured` unless the environment switches allow it, so a call that skipped the gate still cannot reach the provider. `isLiveConfigured()` is only for settings screens and is never a gate.
- **Timeout and retries:** 20 s per attempt, two attempts, backoff for timeouts, rate limits and outages only. A timed-out attempt is metered: it counts as a call and adds its projected cost, because the provider may have charged for it.
- **Cost cap per run:** 20,000 millipence (20p) estimated. Before each call the gateway projects its cost (input characters ÷ 3 as tokens, plus the maximum output) and refuses the call if spend so far plus the projection would pass the lower of the cap and the month's remaining budget. No retry is made if it would pass. `ai_run_finish()` also caps the recorded cost at 20p.
- **Monthly budget per business:** `ai_settings.monthly_budget_pence` (default £5). `ai_run_begin()` refuses a live run once this month's estimated live spend (Europe/London calendar month) reaches it. The Copilot then answers in practice mode.
- **Rate limit:** 30 runs an hour per person (`ai_run_begin()`).
- **Kill switches:** `AI_CORE_KILL_SWITCH=1` (environment, all businesses) and `ai_settings.core_paused` (one business, `ai_set_core_controls()`, assistant managers only, audited). Either one forces practice mode.
- **Fallback:** any provider error, refusal or unparseable answer falls back to practice mode and reuses tool results already fetched. The answer says it is a practice answer.
- **Status figures:** `ai_core_status()` needs `assistant.ask`, `assistant.copilot` or `assistant.manage`. Everyone gets paused, live mode and whether budget is left; only `assistant.manage` holders get the monthly budget and the amount used.
- **Request log:** the assistant's request log records the mode actually used, the model, input and output tokens, and the real outcome (answered, declined, error). Usage is logged as `usage.input` and `usage.output`, because the logger redacts any field whose name contains "token".

## Server-only writes

`ai_run_begin()` returns the run id and a **run key** (64 hex characters). Only its SHA-256 hash is stored (`private.ai_run_keys`); the server keeps the key in memory for the run and never sends it to the browser. `ai_run_tool_call()` and `ai_run_finish()` refuse without the right key, so another person, or the same person from a browser that never saw the key, cannot write to a run or close it. The database also checks:

- the tool name is registered (`private.ai_core_tools`, which a Vitest test keeps equal to the code registry); sensitivity and read/write class come from that list, not from the caller; an unknown name is stored only as a `not_permitted` call to `unknown_tool`;
- the sequence number is exactly the previous one plus one, at most 8;
- the provider is `practice`, `mock` or `anthropic`; a practice run cannot claim `anthropic`; the model name must look like a provider model or a mock name;
- a practice run's cost and tokens are forced to 0; a live run's cost is capped at 20p.

If closing a run fails, the Copilot logs `ai.run_finish_failed` and rethrows; the error is not swallowed. **Stale runs:** `private.ai_close_stale_runs()` runs every 10 minutes (pg_cron) and closes runs left running for over 15 minutes as `error`, deleting their keys.

**Residual risk:** a person who calls `ai_run_begin()` directly gets a key for their own run, so they can record a live run of their own with up to 20p of claimed cost. This is bounded by the 30 runs an hour limit and only affects their own business's budget. Closing it fully needs a signing secret held by the server only (owner configuration).

## Outside the AI Core

- **Routine auto-tasks** (the assistant's automation settings that create routine tasks) are pre-existing assistant behaviour. They do not call a model, do not go through the AI Core and are not changed by it.
- **SOP answer spend** is counted against the assistant's existing `monthly_limit` of requests, not the AI Core budget in `ai_runs`. A request logged as live that falls back to practice still counts towards that limit.

## Audit tables (migrations `20261209200000`–`20261209200700`)

- `ai_runs`: one row per Copilot question or briefing. Records who asked, the property, mode, level, provider, model, tokens, estimated cost, number of tool calls, fallback, how many statements the guard removed, and each statement's label and sources. The answer text is never stored.
- `ai_tool_calls`: every tool call, with its outcome, reason, sensitivity, read/write class, input and source references.
- `ai_proposals`: Level 2 proposals (empty in v0).

RLS: people see their own rows; holders of the new **`assistant.audit`** permission (owner and admin templates) see their business's. There are no direct writes (select-only grants; `ai_run_begin`, `ai_run_tool_call` and `ai_run_finish` are the only writers, and the last two need the run key). A closed run and its tool calls are immutable, enforced by triggers; only foreign-key cascades get through. **Retention:** `private.purge_ai_core()` runs daily at 03:47 (pg_cron) and deletes runs older than 90 days, with their tool calls and proposals.

Migrations: `…200000`–`…200400` (v0 tables, functions, permission, retention), `20261209200500_ai_core_server_writes` (run keys, tool list, write checks), `20261209200600_ai_core_status_access` (status figures for managers only), `20261209200700_ai_core_stale_runs` (stale run closer).

SQL suite: `supabase/tests/ai_core_test.sql` (18 checks).

## Evaluation

`src/core/ai/eval/golden.test.ts` has 30 golden questions (G27–G30 are prompt-injection cases) with fixtures for an owner, a department manager, a team member and the owner of another business. It checks tool choice, citations, labels and wording, a ≥ 90 % pass rate, that every number traces to tool data, and the briefing. `redteam.test.ts` covers what each persona may use, refusals with no names leaked, invented figures, HR & pay tool names, other businesses and unassigned properties, database refusals, the 8-call limit, registry governance and the allergen intercept. `gateway.test.ts` covers retries, timeouts, the cost cap and projected-cost refusal, timeout metering, routing, flags and every fallback path. `answer.test.ts` covers the guard (including the four review probes). `gate.test.ts` covers each gate switch, the provider guard, protected topics, the tool list matching SQL and logging of a failed close. `src/modules/assistant/live.test.ts` proves each switch blocks the SOP path. None of these makes a model call.

## Activation (not done; owner decision)

1. Owner approval of the spend under the £100 budget (record in docs/BUDGET.md) and of the provider as a sub-processor: DPA, DPIA update, privacy notice and COMPLIANCE_CHECKLIST entries.
2. Re-check prices and the USD→GBP rate in `models.ts` against the provider's current price list ([S]/[A] tags there).
3. Add `ANTHROPIC_API_KEY` and `AI_CORE_LIVE=1` as server-only environment variables in Vercel (owner action; never committed).
4. Per business: set the assistant to live mode in Settings and choose a monthly budget (`ai_set_core_controls`).
5. Run the evaluation suites against the live adapter in a development project, with the owner's approval of the cost, before any customer uses it.

To switch it off again: unset `AI_CORE_LIVE`, set `AI_CORE_KILL_SWITCH=1`, or pause one business with `core_paused`.
