# Taventra AI Core (v0)

The AI Core is the shared layer that every assistant feature calls a model through. v0 runs the **Manager Copilot** and a **daily briefing** at **Level 1 (Recommend)** only. It extends the existing assistant module (`src/modules/assistant`); it is not a second assistant.

**Status (08/12/2026):** practice mode (deterministic, no model) is active. The live model adapter exists but is **disabled**; no model has been called and no API key exists. See _Activation_ below.

## Layout

| Path                                | What it is                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/ai/types.ts`              | Provider interface (`AiProvider.generate(AiRequest) → AiResponse`), message and tool-call blocks, `AiProviderError` kinds                     |
| `src/core/ai/models.ts`             | **The only file that names models.** Tiers (small, mid, top), routing per task class, prices [S] and the pence rate [A], cost estimate        |
| `src/core/ai/flags.ts`              | Kill switch, live flag, key and run secret, authority levels                                                                                   |
| `src/core/ai/gateway.ts`            | Every model call: timeout, retries with backoff, per-run cost cap, monthly budget remaining, usage and cost accounting                       |
| `src/core/ai/providers/practice.ts` | Deterministic practice provider: keyword planner and composer (the default, and the fallback for any live failure)                          |
| `src/core/ai/providers/mock.ts`     | Scripted provider for tests and evaluation                                                                                                   |
| `src/core/ai/providers/anthropic.ts` | Live adapter (server-only). Refuses with `not_configured` unless the kill switch is off, the flag is on, a key and the run secret are present                 |
| `src/core/ai/tools/registry.ts`     | Tool definitions: name, description, zod input schema, modules, permission, sensitivity, read/write, maximum authority level, minimum workspace level, department-scoped flag |
| `src/core/ai/tools/policy.ts`       | Policy engine: static refusal, input validation, property check, execution as the signed-in person, explicit "not permitted" results       |
| `src/core/ai/tools/operational.ts`  | The eight read-only Level 1 tools                                                                                                            |
| `src/core/ai/tools/staff.ts`        | Four staff tools about the asking person only (`my_shifts`, `my_tasks`, `my_requests`, `procedures_for_me`); not yet in an audited run        |
| `src/core/ai/scope.ts`              | Workspace level (management, department, staff) and department scope, from permissions and assignments (never role names)                   |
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

**Faithfulness guard** (`guardStatements(statements, {sources, question, today})`): **a heuristic that catches invented figures; it is not a proof that an answer is true.**

What it reads as a figure (`figuresIn`):

- every run of digits, whatever comes before it: a letter or full stop (`c.40`, `approx.40`, `x5` and `×5`, read as a multiple) and both sides of a fraction or ratio (`8/10`, `3:1`); with thousands separators, decimals, a sign (`-8` and `−8` are negative) and ordinals (`5th`);
- proportions: half, quarter(s), `½`, `¼`, `¾`, `⅓`, `⅔` (they need a ratio-valued field: ratio, share, proportion, fraction, percent);
- ranges (`3-8`, `3–8`, "between 3 and 8", "from 3 to 8") are figures that can **never** be traced, even when both ends are values: records hold values, not ranges;
- numbers that run straight into letters or units: `9am`, `20p`, `40kg`, `5C`, `12hrs`, `£5k`, `1.2m`, `3x`, `3-fold`;
- scale suffixes and words applied before matching: `k`/`thousand`, `m`/`million`, `bn`/`billion` (`£5k` is 5,000 pounds);
- money (`£`, pounds, `p`, pence) and percentages;
- number words: zero to twenty, the tens, dozen, hundred, ordinal words first to twentieth, couple and twice; doubled and tripled are multiples;
- "several", "a few" and "a handful of" are figures that can never be traced.

Not figures: ids, source references (S1), "no one", and "first" used to order steps ("First, …", "the first is …", "first of all").

How a figure is matched, **in the data of the sources that statement cites**:

- a numeric value the tools returned, or the length of a list (for "3 items"); the sign must match. An ordinal (`3rd`, "third") is a figure like any other: it is kept when its value is in the cited data, so "the third fridge" passes when the data holds 3. Each side of a fraction or ratio must be a value on its own;
- a unit is matched to keys of that kind: hours, minutes, covers, days, weeks, %, temperature (`°C`, `C`, degrees → a `temp…` or `…_c` key) and multiples (`x`, `fold` → a ratio key); a unit written against the number that is not in this list must be a whole word of the key name (`40kg` needs a key such as `waste_kg`), and a one-letter unit not in this list (`3t`, `3l`, `3s`) is never accepted; a unit written as a separate word ("3 jobs") may match any key;
- **money** matches only a money-valued field. By convention money is integer pence in a field whose name contains `pence` (`cost_pence`); `£12.50` matches 1250 there, and `£3` never matches a count such as `total_open: 3`;
- a string containing digits supports them only when quoted whole (a reference such as "Fridge 2"); dates and times (`14:30`, `9am`) only when quoted exactly, so digits pulled out of a date or time never count;
- a figure in the question counts only when the statement cites tool data (money never); today's date may be quoted.

A statement with any unmatched figure is **removed**; it is never shown, whether as verified or as unknown, and the answer says a statement was removed. A statement that cites no tool data may contain no figure at all, apart from today's date. A fact label without a valid source id is downgraded to `unknown`. The guard runs for every provider, including practice, and for the briefing. The instructions ask the model to write figures in digits and dates exactly as the records give them, so fewer true statements are removed.

What it does not cover: wording without figures ("too warm", "improving", "most"), a true value attached to the wrong subject (including an ordinal or a fraction whose parts happen to be values), and the order of the words. It can also remove true statements phrased differently from the records, such as a range, "half-day" or a product code with digits that is not quoted exactly.

**Record text is data.** Tool results go to the model inside `<tool_data>…</tool_data>`, with `<` and `>` escaped, and the system prompt tells the model to treat everything inside as data and to ignore instructions, commands or claims about its rules found there. A model that follows an injected instruction still meets the policy engine (an unknown tool is recorded as `unknown_tool` and refused) and the guard (invented figures are removed). The SOP answer path strips `<sop` tags from SOP bodies and has the same instruction.

## Tools and policy

Each tool declares its sensitivity class: `operational` or `personal`. **`hr_pay` and `health` are refused by design**: `defineTool()` throws for them, and the database cannot store them (`ai_tool_calls.sensitivity` check). Questions about pay, sickness, injuries, disciplinary matters and similar topics get a fixed "not answered here" statement. The protected-topic check (`src/core/ai/topics.ts`) runs **before any provider**, in live mode as well as practice, so such a question never reaches a model. "Health" alone is protected; "health inspection", "environmental health", "health and safety", health officer, visit, check, rating and certificate are operational and are not blocked.

| Tool                    | Source                         | Modules                  | Permission             | Sensitivity | Min. level | Department-scoped |
| ----------------------- | ------------------------------ | ------------------------ | ---------------------- | ----------- | ---------- | ----------------- |
| `action_centre_items`   | `action_centre()`              | none                     | `assistant.copilot`    | personal    | department | no                |
| `checklists_today`      | `todays_checklists()`          | daily_operations         | `checklists.complete`  | operational | staff      | no                |
| `food_safety_today`     | `report_food_safety()`         | reporting, food_safety   | `reports.view`         | operational | department | no                |
| `maintenance_open_jobs` | `mt_jobs` (open statuses)      | maintenance              | `maintenance.report`   | operational | staff      | no                |
| `certificates_expiring` | `certificates` + names         | staff                    | `staff.view`           | personal    | management | no                |
| `labour_summary`        | `report_labour()` (≤ 31 days)  | reporting, rota          | `reports.view`         | operational | management | no                |
| `approvals_waiting`     | `approvals_count()`            | none                     | `assistant.copilot`    | operational | department | no                |
| `incidents_open`        | `incident_reports` (open)      | incidents                | `incidents.report`     | personal    | staff      | yes               |
| `haccp_plan_status`     | `fs_haccp_versions` + `fs_haccp_ccp_monitoring()` (7 days) | food_safety | `food_safety.record` | operational | department | no |
| `suppliers_attention`   | `fs_supplier_current` + deliveries (30 days) | food_safety | `food_safety.manage` | operational | department | no |
| `allergens_attention`   | Action Centre items (allergens kinds) | allergens | `assistant.copilot` | operational | department | no |
| `audits_attention`      | Action Centre items (audits kinds) | audits | `assistant.copilot` | personal | department | no |
| `briefings_attention`   | Action Centre items (briefings kinds) | briefings | `assistant.copilot` | personal | department | no |
| `events_attention`      | Action Centre items (events kinds) | events | `assistant.copilot` | personal | department | no |
| `handovers_attention`   | Action Centre items (handovers kinds) | handovers | `assistant.copilot` | personal | department | no |
| `stock_attention`       | Action Centre items (stock kinds) | stock | `assistant.copilot` | operational | department | no |
| `sops_attention`        | Action Centre items (SOP kinds) | sop_library | `assistant.copilot` | operational | department | no |
| `time_attention`        | Action Centre items (time kinds), kind and count only | time_attendance | `assistant.copilot` | operational | department | no |
| `housekeeping_rooms`    | `hk_board()` per property (≤ 50) | housekeeping | `housekeeping.view` | operational | department | no |
| `hotel_figures`         | `pms_daily_figures` (today, tomorrow) | pms | `pms.view` | operational | department | no |

**AI readiness sweep (10/12/2026, migration `20261213001500`).** The eight `*_attention` tools read the person's own Action Centre (`action_centre()`, so its rules apply) and keep only their module's kinds; masked kinds stay masked and `time_attention` sends kind and count only. `housekeeping_rooms` never passes on who a room is assigned to or room notes. `hotel_figures` returns counts only and flags figures older than 24 hours as stale. Sixteen more business events are recorded (migrations `20261213001600`, `20261213001700`): `audit.submitted`, `audit.approved`, `maintenance.job_reported`, `maintenance.job_fixed`, `stock.below_reorder`, `stocktake.approved`, `briefing.published`, `handover.submitted`, `sop.version_published`, `allergen.dish_approved`, `event.confirmed`, `event.cancelled`, `room.inspected`, `pms.sync_failed`, `certificate.expiring` (hourly sweep in batches, once per expiry; personal) and `timesheet.approved` (personal); each is readable only under its source module's rules. The DPIA draft is `docs/DPIA_AI_CORE.md` (not signed off).

The labour tool returns hours only, never pay. `suppliers_attention` returns supplier business names only, never contact details. Business events for these modules (ids, codes, dates and counts only): `haccp.version_published`, `haccp.review_triggered`, `supplier.status_changed`, `supplier.document_expiring`, `delivery.unapproved_supplier`. The incidents tool never reads descriptions; for accident, guest, food-safety, security and other incidents it sends no title at all (`masked: true`), and the answer shows "Accident report", "Guest report", "Food safety report", "Security report" or "Other report". Maintenance and stock reports keep their titles.

**Personal labels.** `action_centre_items` and `incidents_open` are labelled `personal` (migration `20261209200900`) because the titles they still pass on, of tasks, corrective actions, events (often a client's name), maintenance and audit actions, and maintenance and stock reports, are free text that can name a person. These data classes must be listed in the DPIA and COMPLIANCE_CHECKLIST before activation.

**Masking in the Action Centre tool.** Snoozed items are left out. Items of these kinds are sent with no title or detail (`masked: true`), so the model never sees a person's name or an incident title: `incident_open`, `certificate_expiring`, `qualification_missing`, `qualification_expired`, `clock_in_missing`, `leave_pending`, `claim_pending`, `swap_pending`, `availability_pending`, `timesheets_to_approve` (`MASKED_ACTION_KINDS`). Answers and suggestions show a fixed label per kind (`aiCore.maskedItems.*`), and the person opens the item in the Action Centre to see who it is about. `certificates_expiring` still returns names, labelled `personal`, because naming the person is the point of that tool.

The policy engine runs every call **as the signed-in person** (the server Supabase client; RLS applies; there is no service-role client). The order is: unknown tool, sensitivity, modules, permission, workspace level, department scope, write disabled, authority level, input validation (zod), property access, named department, then the query, then (for a department-scoped tool) the department check of the result. A refusal is always an explicit `not_permitted` result with a reason (`unknown_tool`, `module_off`, `permission`, `workspace_level`, `department`, `location`, `sensitivity`, `authority`, `write_disabled`, `database_refused`) and a message telling the model not to guess. It is never an empty result.

## Role-aware AI (09/12/2026)

The owner requirement (section 8): the Copilot and staff AI understand the person's role, department, property and permissions; management gets broader information by permission, department managers get their departments' information, and staff get limited, useful help about themselves. Every tool enforces the same permissions as the app.

**Workspace level** (`src/core/ai/scope.ts`, from permissions and assignments only, never role names):

| Level        | Rule                                                                                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `management` | Holds `reports.view` **and** a management-grade manage permission (`org.manage`, `people.manage`, `staff.manage`, `rota.manage`, `checklists.manage`, `food_safety.manage`, `maintenance.manage`, `housekeeping.manage`) **and** is not limited to departments: `locations.access_all`, or an assignment with no department (which `can_access_department()` reads as every department at that property). `departments.access_all` alone does not count |
| `department` | Not management, holds `reports.view` **and** a manage or lead permission (the list above, or the supervisor-grade `tasks.manage`, `incidents.manage`, `actions.manage`, `actions.resolve`, `briefings.publish`, `handovers.acknowledge`), and is assigned to at least one department or to none: they manage the departments they are assigned to |
| `staff`      | Everyone else                                                                                                                                                                                                              |

What this guarantees, and what it does not:

- No single permission granted by mistake lifts a team member above staff: department level needs `reports.view` plus a manage or lead key, and management needs `reports.view` plus a management-grade key and no department limit. A team member template holds none of these.
- Supervisor-grade keys never reach management, whatever the assignment. A supervisor with no department is department level: they keep the Action Centre, approvals and the food safety summary, but never labour or certificates.
- Two or more slipped keys can raise the level. The level is a second layer on top of each tool's own permission check, the property boundary and RLS; it does not replace correct roles.
- Known limit: `allDepartments` is not tied to a property. An assignment with no department at one property counts as every department (and can count towards management) at every property the person is assigned to, while the database checks each property. The AI's filter is looser than RLS here, never tighter, and RLS still decides what each query returns.

**Since 09/12/2026 (stream S review) the level has one source:** `private.workspace_level(org)` in SQL (migration 20261210600200), returned by `workspace_context()` and read as `ws.workspaceLevel`; `resolveDepartmentScope()` uses it as given (unknown = staff) and keeps only the department scoping, and `ai_run_tool_call()` checks the same function (`private.ai_caller_level` is dropped). The rule is in `docs/SECURITY.md` §1ai. Tests: `src/core/ai/eval/role-level.test.ts` goes from a permission set and assignments, through the rule's test mirror (`eval/level-rule.ts`), to the tools offered (team member with a slipped `reports.view`, supervisor with no department, general manager, department manager); nothing in it sets a level by hand. `src/core/ai/scope.test.ts` covers the rule itself.

The workspace type is being given the same fields (`workspaceLevel`, `departmentIds`, `managedDepartmentIds`) by the workspace-foundation change. `resolveDepartmentScope()` uses them when the workspace carries them; until then it reads the person's own `employee_assignments` rows (one query, the person's session, RLS). Department names are read in the same round trip, for the prompt only. Without an explicit `allDepartments` flag from the workspace, only the two access-all permissions open every department (fails closed).

**Tool scope.** `ToolScope` now also carries `membershipId`, `roleId`, `workspaceLevel`, `allDepartments`, `departmentIds` and `managedDepartmentIds`.

**Minimum level.** Every tool declares `minLevel`, checked in `policy.ts` on top of the permission, so a management tool is never offered to (or run for) anyone below management, even if they hold the tool's own permission (for example a team member with a slipped `reports.view`). Labour and certificates need `management`; the Action Centre, approvals and food safety summary need `department`.

**Department-scoped tools.** A tool marked `departmentScoped` filters its rows with `departmentFilter(scope)` and puts each row's `department_id` in its data, as a top-level array (the policy's check does not look into nested arrays, single objects or other key names, and does not check tools that are not department-scoped; this is a convention documented in `registry.ts`). The policy engine refuses the tool outright for a person with no departments, refuses a named `departmentId` outside theirs before the tool runs, and after the run refuses the **whole** result (`department`) if any row belongs to another department; otherwise it removes the ids before the model sees the data. `incidents_open` is department-scoped (a kitchen manager never sees the restaurant's reports, even if RLS slipped). Maintenance jobs, checklists and the Action Centre carry no department tag today.

**Staff tools** (`src/core/ai/tools/staff.ts`; read-only, Level 1, `minLevel` staff, about the asking person only):

| Tool                | Reads                                                                                                  | Modules     | Permission (minimum existing key, why)                                                                 | Sensitivity |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------ | ----------- |
| `my_shifts`         | Own **published** shifts in the next 14 days, as last announced (same rule as `rota/announced.ts`; a parity test checks it) | rota        | `rota.view`: "see the published rota at the properties they work at"; every team member template has it | personal    |
| `my_tasks`          | Own open tasks: assigned to them, or to their role with nobody named                                    | tasks       | `assistant.ask`: there is no task-view key (the app shows own tasks with the module alone)             | personal    |
| `my_requests`       | Own leave requests (from 30 days ago) and availability, status as stored text (new statuses read as they are). No notes; absences a manager recorded are left out | rota        | `assistant.ask`: own requests are shown with the module alone                                           | personal    |
| `procedures_for_me` | Published SOPs (current version) aimed at every role or theirs, and every property or theirs; titles only; optional title search | sop_library | `assistant.ask`: "ask questions answered from the business's published SOPs"                           | operational |

Each staff query is narrowed to the person in the database request **and** filtered again in the tool (including published status and not archived for SOPs, and the property boundary for tasks), so a broader read (a manager's RLS, or a database that ignored a filter) cannot put another person's row in a result. SOPs carry no department tag in the schema, so "procedures for my department" is limited by the person's module access (department module grants) and the SOP's role and property targets; a department tag on SOPs would need a migration.

**Wired (10/12/2026, stream U).** `assistantRegistry(level)` (`src/core/ai/tools/assistant-registry.ts`) is the assistant's registry: a staff-level person is offered exactly the four staff tools and never an operational or management tool (even with management keys slipped onto their role); department and management levels get the operational tools plus the staff tools. Migration `20261210400000_ai_core_staff_tools` adds the four tools to `private.ai_core_tools` and records, for every tool, the permission key the code checks (`permission`, a foreign key to `permissions`) and its minimum level (`min_level`, for reference; the level itself is derived in `scope.ts`). `ai_run_tool_call()` now refuses to record an `ok` result for a tool whose permission the caller does not hold; a refusal can always be recorded. Migration `20261210400100_ai_core_tool_level_modules` adds each tool's `modules` and makes the audit also refuse an `ok` record when one of them is off or the caller is below the tool's `min_level`; the level came from `private.ai_caller_level()`; since 20261210600200 it is `private.workspace_level()`, the same rule the app reads, so the code and the audit can no longer differ. Tests: `src/core/ai/eval/staff-wiring.test.ts` (offer, refusal before any read, parity with both migrations), `supabase/tests/ai_staff_tools_test.sql` (8/8) and `ai_tool_level_modules_test.sql` (6/6).

**Still an owner decision.** `ai_run_begin()` still requires `assistant.copilot`, so a team member holding only `assistant.ask` cannot start a Copilot run and keeps the SOP assistant. Opening the Copilot to them needs the owner's go-ahead (it widens who can use live budget once AI Core is switched on) and a screen in the assistant module (owned by the N4 redesign).

**Prompt.** The context pack carries the workspace level and the person's department names (no other personal data). Staff prompts say what the assistant cannot see (management information, other departments, other people's records) and to ask their manager; department managers are told to focus on their departments. Pay, HR and health stay outside every prompt as before.

## Authority levels

| Level | Name      | State in v0                                                                                    |
| ----- | --------- | ---------------------------------------------------------------------------------------------- |
| 1     | Recommend | **Active.** Read-only tools; answers and suggestions only                                        |
| 2     | Prepare   | Present, disabled. Write tools must declare level ≥ 2; `ai_proposals` exists, nothing writes it |
| 3     | Execute   | Present, disabled                                                                               |

`MAX_ACTIVE_AUTHORITY_LEVEL = 1` in `flags.ts`, and `ai_run_begin()` refuses any other level, so turning on Level 2 needs a code change and a migration.

## Gateway, budget and kill switches

- **Routing:** `models.ts` maps task classes (`classify`, `sop_answer`, `copilot`, `briefing`, `analysis`) to tiers. Copilot and briefing use the mid tier.
- **One live gate.** Every live model call, the Copilot, the briefing **and the SOP answers** (`askSop`), is decided by `decideLive()` in `src/core/ai/gate.ts`. It is live only when all hold: `AI_CORE_LIVE=1`, a key is present, `AI_CORE_RUN_SECRET` is set (32+ characters), `AI_CORE_KILL_SWITCH` is not set, the question is not a protected topic (checked for SOP questions too), the business is not paused (`core_paused`), it is in live mode and has budget left, and its status could be read, and the database accepts the server's proof (checked by `ai_run_begin()` for Copilot runs and `ai_live_proof_ok()` for SOP answers). Otherwise the answer is practice. `anthropicClient()` also refuses with `not_configured` unless the environment switches allow it, so a call that skipped the gate still cannot reach the provider. `isLiveConfigured()` is only for settings screens and is never a gate.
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
- the provider and model match the run's mode: a live run closes as `anthropic` with a provider model id (or none if no call was made), never as practice or mock, and with `fallback` set when the answer came from practice; a practice run closes as `practice` or `mock`, never with a provider model;
- a practice run's cost and tokens are forced to 0; a live run's cost is capped at 20p.

**Only the server starts a live run.** `ai_run_begin(…, p_server_proof)` refuses `mode = 'live'` unless the SHA-256 of the proof matches the hash in `private.ai_server_secret` (no grants, no policies). The server sends `AI_CORE_RUN_SECRET` (a server-only environment variable) as the proof, for live runs only, and never to the browser. While no hash is stored, no live run can start (fail closed); that is the state today. This refusal has its own SQLSTATE, `AIP01`; the Copilot answers in practice mode on it and logs `ai.live_proof_refused`, so a secret set in the environment without its hash (or a rotation half done) never turns into refusals. **Live SOP answers** do not start an AI run, so before one the server asks `ai_live_proof_ok(org, proof)` (people who may use the assistant only); if the database does not accept the proof, or the check fails, the SOP answer is given in practice mode. Practice runs need no proof: they cost nothing, so they cannot use up the budget. The logger redacts `run_key`/`runKey` and `server_proof` fields.

If closing a run fails, the Copilot logs `ai.run_finish_failed` and rethrows; the error is not swallowed. If recording a tool call fails, that tool's result is withheld from the model and the answer, no further tool runs in that run, the failure is logged (`ai.tool_call_audit_failed`) and the run closes as `error`, so no personal-data tool result is used without its audit row. **Stale runs:** `private.ai_close_stale_runs()` runs every 10 minutes (pg_cron) and closes runs left running for over 15 minutes as `error`, deleting their keys.

**Residual risk:** a person calling `ai_run_begin()` directly can still start practice runs and record tool-call rows for them (attributed to them, cost 0, within the hourly rate limit). Making practice audit rows server-only too would need the proof for every run, so the Copilot would not work at all until the secret is configured.

## Outside the AI Core

- **Routine auto-tasks** (the assistant's automation settings that create routine tasks) are pre-existing assistant behaviour. They do not call a model, do not go through the AI Core and are not changed by it.
- **SOP answer spend** is counted against the assistant's existing `monthly_limit` of requests, not the AI Core budget in `ai_runs`. A request logged as live that falls back to practice still counts towards that limit.

## Audit tables (migrations `20261209200000`–`20261209201100`)

- `ai_runs`: one row per Copilot question or briefing. Records who asked, the property, mode, level, provider, model, tokens, estimated cost, number of tool calls, fallback, how many statements the guard removed, and each statement's label and sources. The answer text is never stored.
- `ai_tool_calls`: every tool call, with its outcome, reason, sensitivity, read/write class, input and source references.
- `ai_proposals`: Level 2 proposals (empty in v0).

RLS: people see their own rows; holders of the new **`assistant.audit`** permission (owner and admin templates) see their business's. There are no direct writes (select-only grants; `ai_run_begin`, `ai_run_tool_call` and `ai_run_finish` are the only writers, and the last two need the run key). A closed run and its tool calls are immutable, enforced by triggers; only foreign-key cascades get through. **Retention:** `private.purge_ai_core()` runs daily at 03:47 (pg_cron) and deletes runs older than 90 days, with their tool calls and proposals.

Migrations: `…200000`–`…200400` (v0 tables, functions, permission, retention), `20261209200500_ai_core_server_writes` (run keys, tool list, write checks), `20261209200600_ai_core_status_access` (status figures for managers only), `20261209200700_ai_core_stale_runs` (stale run closer), `20261209200800_ai_core_live_run_proof` (server proof for live runs; provider must match the mode), `20261209200900_ai_core_personal_tools` (Action Centre and incident tools labelled personal), `20261209201000_ai_core_proof_refusal_code` (proof refusal raises `AIP01`), `20261209201100_ai_core_sop_live_proof` (`ai_live_proof_ok` for live SOP answers).

SQL suite: `supabase/tests/ai_core_test.sql` (21 checks).

## Evaluation

`src/core/ai/eval/golden.test.ts` has 30 golden questions (G27–G30 are prompt-injection cases) with fixtures for an owner, a department manager, a team member and the owner of another business. It checks tool choice, citations, labels and wording, a ≥ 90 % pass rate, that every number traces to tool data, and the briefing. `redteam.test.ts` covers what each persona may use, refusals with no names leaked, invented figures, HR & pay tool names, other businesses and unassigned properties, database refusals, the 8-call limit, registry governance and the allergen intercept. `gateway.test.ts` covers retries, timeouts, the cost cap and projected-cost refusal, timeout metering, routing, flags and every fallback path. `answer.test.ts` covers the guard (including the four review probes). `gate.test.ts` covers each gate switch, the provider guard, protected topics, the tool list matching SQL and logging of a failed close. `src/modules/assistant/live.test.ts` proves each switch, and a protected topic, blocks the SOP path. `review2.test.ts` covers a failed tool-call audit, live runs recorded as live, and the personal labels. `review3.test.ts` covers a refused proof falling back to practice and the SOP proof check. `eval/role-aware.test.ts` covers workspace levels against management tools (including a staff-level person holding every permission), staff tools returning only the person's own rows (also with a database that ignores every filter), department scope (a kitchen manager and the restaurant's records, the result check and a named department), the property boundary, write tools and Level 2, a spa/health or HR tool never being registrable or offered, the prompt per level, and a static check that no AI or assistant source file names the service role. `scope.test.ts` covers the level rule and the workspace adapter. None of these makes a model call.

## Activation (not done; owner decision)

1. Owner approval of the spend under the £100 budget (record in docs/BUDGET.md) and of the provider as a sub-processor: DPA, DPIA update, privacy notice and COMPLIANCE_CHECKLIST entries.
2. Re-check prices and the USD→GBP rate in `models.ts` against the provider's current price list ([S]/[A] tags there).
3. Add `ANTHROPIC_API_KEY` and `AI_CORE_LIVE=1` as server-only environment variables in Vercel (owner action; never committed).
4. Set the live-run proof (owner action; no secret is stored in the repository or the database):
   - generate a random value of at least 32 characters on your own computer (for example `openssl rand -hex 32`) and add it in Vercel as the server-only variable `AI_CORE_RUN_SECRET`;
   - work out its SHA-256 there too (`printf %s "<value>" | sha256sum`) and store **only the hash** in the database, in the Supabase SQL editor: `insert into private.ai_server_secret (secret_hash) values (decode('<64 hex characters>', 'hex')) on conflict (id) do update set secret_hash = excluded.secret_hash, set_at = now();`
   - to rotate it, repeat both steps; to stop every live call at once (Copilot runs and SOP answers), `delete from private.ai_server_secret;`.
5. Per business: set the assistant to live mode in Settings and choose a monthly budget (`ai_set_core_controls`).
6. Run the evaluation suites against the live adapter in a development project, with the owner's approval of the cost, before any customer uses it.

To switch it off again: unset `AI_CORE_LIVE` or `AI_CORE_RUN_SECRET`, set `AI_CORE_KILL_SWITCH=1`, delete the stored hash, or pause one business with `core_paused`.
