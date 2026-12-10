# Data protection impact assessment: AI Core (Manager Copilot and briefing)

**Status: Draft, not signed off.** Written 10/12/2026 as part of the AI readiness sweep
(docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md §5.3). The AI Core is not live: no
provider key, no stored server hash, `AI_CORE_LIVE` unset. This draft must be reviewed and signed
off by the owner (as controller's processor, with each customer business as controller) before the
activation steps in docs/AI_CORE.md are taken. It feeds COMPLIANCE_CHECKLIST 14.6.

Evidence tags: **[V]** verified in this repository (code, migrations, tests); **[S]** from a
published source; **[A]** an assumption or an open decision.

## 1. What the processing is

When a manager asks the Copilot a question ("What needs attention in stock today?"), or a daily
briefing is prepared, the server:

1. checks the question is not a protected topic (pay, sickness, injuries, disciplinary matters and
   similar) and refuses it before any model sees it [V] (`src/core/ai/topics.ts`);
2. lets the model choose from read-only tools the person is allowed to use, and runs each tool **as
   the signed-in person**, so the database's row-level security decides what comes back [V]
   (`src/core/ai/tools/policy.ts`, `ai_core_test.sql`, `ai_readiness_test.sql` T1–T3);
3. sends the question and the tool results to the model provider, and shows the answer with each
   statement labelled and cited; figures that do not match tool data are removed [V]
   (docs/AI_CORE.md, "Answers");
4. records the run (who asked, tools called, cost, labels) but **not the answer text** [V]
   (`ai_runs`, `ai_tool_calls`).

Business events (§4) are recorded in the database for later use by the AI Core and automations.
Nothing reads them yet; they do not go to a model today [V].

## 2. Purposes and lawful basis

| Purpose | Lawful basis (UK GDPR Art. 6) | Notes |
| --- | --- | --- |
| Help managers see and act on what needs attention in their operation | Legitimate interests (running the business safely and efficiently) [A] | Each customer business is the controller; Taventra is its processor [A]. A legitimate interests assessment is needed per the ICO's guidance [S: ICO, "Legitimate interests"]. |
| Keep an audit trail of AI use (who asked, what was read, cost) | Legitimate interests; accountability [A] | Answer text is not kept [V]. |
| Record business events for later automations | Legitimate interests [A] | Payloads hold ids, codes, dates, counts and flags only [V]. |

Special category data (health) and HR & pay data are **not processed** by the AI Core: refused in
code (`defineTool()` throws for `hr_pay` and `health`) and in the database
(`ai_tool_calls.sensitivity` check) [V].

A DPIA is expected for this processing because it uses a new technology (a large language model)
on employees' data [S: ICO, "When do we need to do a DPIA?"; UK GDPR Art. 35].

## 3. Data classes per tool

All tools are read-only, Level 1 (recommend), and run with the asking person's permissions, modules
and property access [V]. "Personal" means the tool can pass free text that may name a person.

| Tool | Data sent to the model | Sensitivity | Masked or withheld |
| --- | --- | --- | --- |
| `action_centre_items` | Kind, severity, title and detail of open Action Centre items, due time | personal | Titles of people and incident items withheld (`MASKED_ACTION_KINDS`) [V] |
| `allergens_attention` | Dishes waiting for review/approval, approved changes unread (dish names) | operational | Never approves or certifies a dish [V] |
| `audits_attention` | Audits due or awaiting approval, overdue audit actions (titles) | personal | Audit action titles are free text [A: may name a person] |
| `briefings_attention` | Briefings this person has not read (titles) | personal | Briefing titles are free text |
| `events_attention` | Final numbers due, sheets not issued, event tasks (event titles, often a client's name) | personal | Client names possible [A] |
| `handovers_attention` | Handovers awaiting acknowledgement | personal | Handover notes are not sent, only the item [V] |
| `stock_attention` | Items at or below reorder level, stocktakes open or awaiting approval | operational | — |
| `sops_attention` | SOPs awaiting review or acknowledgement (SOP titles) | operational | — |
| `time_attention` | Missed clock-ins, timesheets to approve: **kind and count only** | operational | Fully masked: no names, title or detail [V] (`attention-tools.test.ts`) |
| `housekeeping_rooms` | Room counts by cleanliness, occupied, out of order; priority room numbers | operational | Never who a room is assigned to, nor room notes [V] |
| `hotel_figures` | Arrivals, departures, in-house rooms and guests, occupancy (counts) | operational | No guest data exists in these figures [V] (`pms_daily_figures`) |
| `checklists_today`, `food_safety_today`, `maintenance_open_jobs`, `labour_summary` (hours only, never pay), `approvals_waiting`, `haccp_plan_status`, `suppliers_attention` (business names only) | See docs/AI_CORE.md | operational | — |
| `incidents_open` | Open incidents | personal | Accident, guest, food safety, security and other incident titles withheld; descriptions never read [V] |
| `certificates_expiring` | Holder's name, certificate name, expiry date | personal | Management level only [V] |
| Staff tools (`my_shifts`, `my_tasks`, `my_requests`, `procedures_for_me`) | The asking person's own records only | personal | Only the person's own rows [V] (`role-aware.test.ts`) |

**Refused categories.** HR & pay (pay rates, contracts, bank details, NI numbers), health and
sickness, disciplinary matters, and managers' internal notes on requests never reach a tool or a
model [V] (`topics.ts`, `ai_core_test.sql`, COMPLIANCE_CHECKLIST 16.2).

## 4. Business events (recorded, not sent to a model)

Every event payload holds ids, codes, dates, counts and flags only; the SQL suite checks the exact
payload keys of each new kind [V] (`ai_readiness_test.sql` E1–E23).

| Event kind | Payload | Sensitivity | Who can read it |
| --- | --- | --- | --- |
| `audit.submitted`, `audit.approved` | run, template, passed, score, critical failed | operational | Audits; audits.manage or .conduct; property |
| `maintenance.job_reported`, `maintenance.job_fixed` | job, kind, priority, asset; days open | operational | Maintenance; maintenance.report or .manage; property |
| `stock.below_reorder`, `stocktake.approved` | item, on hand, reorder level; counts | operational | Stock; stock.count or .manage; property |
| `briefing.published` | briefing, needs acknowledgement, date | operational | Briefings; property; department |
| `handover.submitted` | handover | operational | Handovers; handovers.write or .acknowledge; property; department |
| `sop.version_published` | document, version, needs acknowledgement | operational | SOP library |
| `allergen.dish_approved` | recipe, version, allergen count | operational | Allergens; allergens.manage, .approve or .assign |
| `event.confirmed`, `event.cancelled` | event, start, guests, space | operational | Events; events.view; property |
| `room.inspected` | room, passed | operational | Housekeeping; housekeeping.view; property; department |
| `pms.sync_failed` | connection | operational | PMS; pms.view or .manage; property |
| `certificate.expiring` | certificate, expiry date; subject = holder | **personal** | Staff; staff.view (not the holder by this route) |
| `timesheet.approved` | entry, auto-approved; subject = the person | **personal** | Time & attendance; time.manage; property |
| Earlier kinds (checklists, temperatures, incidents, tasks, shifts, leave, HACCP, suppliers, deliveries) | see docs/DATABASE_SCHEMA.md | as recorded | as recorded |

Personal and restricted events about a person are deleted when their membership is purged [V]
(migration `20261209100250`). **No retention period is set for business events yet** [A]
(COMPLIANCE_CHECKLIST 14.2).

## 5. The provider

- **Not chosen or approved.** The only live adapter in code is for Anthropic
  (`src/core/ai/providers/anthropic.ts`) [V]; the owner has not approved any provider as a
  sub-processor [A].
- To confirm at activation [A]: where requests are processed and stored, how long the provider keeps
  inputs and outputs, whether they are used for training, the data processing agreement and
  international transfer mechanism (UK IDTA or addendum), and sub-processors. Record the answers here
  with [S] tags from the provider's own terms.
- Spend: per-run cap 20p and monthly budget per business (default £5) [V]; any spend needs the
  owner's approval under the £100 budget (docs/BUDGET.md) [A].

## 6. Retention

| Record | Retention | Evidence |
| --- | --- | --- |
| `ai_runs`, `ai_tool_calls`, proposals | 90 days, purged daily at 03:47 | [V] `private.purge_ai_core()` |
| Answer text | Not stored | [V] docs/AI_CORE.md |
| Business events | Not decided | [A] COMPLIANCE_CHECKLIST 14.2 |
| Provider-side copies | Unknown until a provider is chosen | [A] |

## 7. Risks and actions

| Risk | Likelihood / impact | Measures in place | Action before activation |
| --- | --- | --- | --- |
| A tool shows a person something they could not see in the app | Low / high | Tools run as the person under RLS; module, permission, level and property checks in code and in `ai_run_tool_call()` [V] | None beyond tests staying green |
| Free text in titles names a person (customer or staff) and reaches the provider | Medium / medium | Personal labels; masking of people, incident and time items [V] | Owner accepts the residual risk or extends masking; mention in privacy notice |
| Health, pay or disciplinary data reaches the model | Low / high | Protected-topic check before any provider; `hr_pay` and `health` tools impossible [V] | None |
| The model invents figures or advice | Medium / medium | Figures traced to tool data or removed; labels; Level 1 only (no writes) [V] | Staff guidance: answers are advice, not instructions |
| Allergen or food safety answer relied on as a guarantee | Low / high | Never certifies a dish; allergen intercept [V] | Keep wording under review |
| Provider retains or trains on data | Unknown | Not live [V] | Choose provider; confirm terms (§5) |
| Business events kept forever | Medium / low | Payloads minimal; erasure on purge [V] | Decide retention (14.2) |
| A staff-level person uses management tools | Low / medium | Level rule in code and SQL (`workspace_level`) [V] | None |

## 8. Sign-off

| Role | Name | Decision | Date |
| --- | --- | --- | --- |
| Owner | — | Not signed off | — |

Next review: before activation, and whenever a tool or event kind is added.
