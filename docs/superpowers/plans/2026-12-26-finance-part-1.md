# Finance Part 1 Implementation Plan: profit and loss, and next year's budget

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business can switch on Finance, answer a short set-up, and see a true monthly profit and loss from sales to net profit, then make and approve next year's budget.

**Architecture:** Every finance table lives in schema `private` and is reached only through `public.fin_*` definer functions that check module, permission, two-step sign-in and property. SQL works out each month as rows (property, month, area, line, amount, status) and applies the pay-privacy rule; stored rows are refreshed when stale. TypeScript turns rows into the statement, margins and key figures with pure, tested functions.

**Tech stack:** Postgres 17, Next.js 16 App Router, TypeScript strict, Zod, next-intl, Vitest, the existing `SpreadsheetReader` used by staff import.

**Spec:** `docs/superpowers/specs/2026-12-26-finance-commercial-design.md` and `docs/FINANCE_BUILD_REPORT.md` (approved by the owner 26/12/2026). Where they differ the build report wins. Research: `docs/research/2026-12-26-hospitality-full-financial-system.md`.

## Global constraints

- Taventra is used by many businesses: accounts software, financial year, trading day, sales owners and CAPEX limit are each business's own settings, never constants.
- Wages for a group of fewer than 5 paid people are hidden from anyone who cannot see pay (`pay.manage` + `aal2`). 5 is the floor. Managing Finance is enough to raise it; bringing it back down, never below 5, needs pay access.
- Finance works without Rota, Stock, Events, Spa, Maintenance or HR & Pay. A missing part returns status `not_connected`; a missing cost `missing`. Never £0 for either.
- Practice data (`mock_%` providers) never enters Finance.
- Money is whole pence without VAT. Round half away from zero once per stored row, never on running totals.
- Gross profit, GOP, EBITDA and net profit each show amount **and** margin. With no sales a margin is `null` ("n/a"), never 0%. EBITDA keeps its name and is after rent, labelled so.
- One source per line, property and month. Estimates and accounts figures are never added together.
- Nobody approves their own budget; where they are the only person who can, the record says so.
- All `fin_*` calls need `finance.*` + `aal2`. No amounts in the audit log, notifications or the Manager Assistant.
- British English, `next-intl`, DD/MM/YYYY, existing Sunrise components and tokens. WCAG 2.2 AA; 360 px and desktop, light and dark.
- Nothing goes live: no push, no live database change, no Vercel or Supabase setting.
- Never claim USALI compliance, legal compliance or tax advice.

## Review focus

- A person limited to property A calls any `fin_*` function for property B or for the whole business → refused (Task 2, 4, 9).
- Hidden wages worked out by subtraction: department profit, property total less visible departments, whole business less visible properties → also hidden (Task 5).
- The same wedding on the till and invoiced, the same delivery booked and billed → counted once (Task 4).
- A month edited after it was locked: figures stay as locked and the month says "changed since locking" (Task 6).
- A £12,000 insurance bill covering a year split over 12 months whose parts do not divide evenly → parts add back exactly (Task 3).

## Stages

| Stage | Tasks | Shown to the owner |
|---|---|---|
| 1A Figures | 1–6 | No screens; test results |
| 1B Screens | 7–8 | Set-up, costs, profit and loss, pictures |
| 1C Import | 9 | Spreadsheet from any accounting package |
| 1D Budget | 10–11 | Next year's budget |
| 1E Finish | 12 | Overview, key figures, help, full checks |

Migrations: `20270110100010_fin_module.sql`, `…020_fin_setup.sql`, `…030_fin_costs.sql`, `…040_fin_month.sql`, `…050_fin_wages.sql`, `…060_fin_periods.sql`, `…070_fin_import.sql`, `…080_fin_report_export.sql`, `…090_fin_budgets.sql`. One SQL suite per migration.

---

### Task 1: Module and permissions

**Files:** create migration `…010`, `supabase/tests/fin_module_test.sql`; modify `src/core/modules.ts`, `src/core/permissions.ts`, messages `permissionGroups` and module names, `src/core/permissions` tests if keyed.

**Produces:** module `finance` (category `operations`, `depends_on '{}'`, `department_scoped false`, status `available`); permissions `finance.view`, `finance.bills`, `finance.budget`, `finance.approve_budget`, `finance.manage`; `private.fin_can(org uuid, perm text) returns boolean`; `private.fin_locations(org uuid) returns setof uuid` (from `private.rls_whole_property_locations()`); `private.fin_whole_business(org uuid) returns boolean`.

Defaults: owner and admin all five; general_manager `view`, `bills`, `budget`. No other template.

- [ ] Write the suite: M1 the grant and switch are both needed; M2 aal1 refused, aal2 allowed; M3 template defaults exactly as above; M4 a department-only manager given `finance.view` gets no property from `fin_locations`; M5 another business gets nothing; M6 anon cannot run any `fin_%` function.
- [ ] Run it: fails on missing module. Implement. Run suite, `catalogue_test`, `table_grants_test`, `module_plans_test`: pass. Commit.

### Task 2: Set-up, companies, cost lines and who owns each figure

**Files:** migration `…020`, `supabase/tests/fin_setup_test.sql`.

**Tables (private):**
- `fin_lines(key pk, section, sort, by_area boolean, needed boolean)`, seeded:
  - `sales`: `sales_rooms`, `sales_food_drink`, `sales_events`, `sales_spa`, `sales_other`
  - `stock`: `stock_food`, `stock_drink`, `stock_other`
  - `wages`: `wages`, `employer_costs`, `agency`
  - `direct`: `laundry`, `guest_supplies`, `commissions`, `card_fees`, `music_entertainment`, `other_direct`
  - `shared`: `admin`, `it`, `marketing`, `repairs`, `energy`, `cleaning`, `professional_fees`, `training`, `other_shared`
  - `property`: `rent`, `business_rates`, `insurance`, `management_fees`
  - `below`: `depreciation`, `amortisation`, `interest_paid`, `interest_received`, `tax`
  - `needed` is true for `wages`, `energy`, `rent`, `business_rates`, `insurance`; a business can say "we do not have this" per property.
- Areas (check constraint): `rooms`, `food_drink`, `events`, `spa`, `other`, `shared`.
- `fin_settings(organisation_id pk, accounts_in, data_in default 'typed', year_start_month default 1, day_ends_at time default '05:00', capex_min_pence null, min_pay_group default 5 check (>= 5), pension_bp default 300, set_up_at, updated_by, updated_at)`. `accounts_in in ('xero','quickbooks','sage','sage_50','other','accountant','spreadsheet','none')`; `data_in in ('typed','spreadsheet')`; connecting arrives in Part 6.
- `fin_companies(id, organisation_id, name, year_start_month null, archived_at)`; `fin_location_companies(location_id pk, organisation_id, company_id)`. Set-up creates one company named after the business.
- `fin_department_areas(department_id pk, organisation_id, area)`; default from `departments.kind`: foh, bar, kitchen → food_drink; housekeeping, reception → rooms; events → events; the `spa_settings.department_id` department → spa; the rest → shared.
- `fin_sources(organisation_id, location_id, figure, owner, provider null, primary key (location_id, figure))`; `figure in ('sales_rooms','sales_food_drink','sales_events','sales_spa','sales_other','stock','repairs','wages')`; `owner in ('takings','events','spa','stock','maintenance','clock','bills','none')`. Defaults: events and spa sales → their module if on, else takings; other sales → takings; stock → stock if on, else bills; repairs → maintenance if on, else bills; wages → clock if HR & Pay and Time are on, else bills.
- `fin_not_used(organisation_id, location_id, line)`.

**Functions (public):** `fin_setup(p_org) returns jsonb` (settings, companies, sources with resolved defaults, department areas, lines); `fin_save_settings(p_org, p jsonb)`; `fin_save_company(p_org, p_id, p_name, p_year_start_month)`; `fin_set_location_company(...)`; `fin_set_source(p_org, p_location, p_figure, p_owner, p_provider)`; `fin_set_department_area(...)`; `fin_set_not_used(p_org, p_location, p_line, p_not_used boolean)`. Writes need `finance.manage`; settings and companies also need whole business; a source needs its property. Changes are audited by field name.

- [ ] Suite: S1 defaults for a business with every module, and for one with Finance only; S2 `min_pay_group` 4 refused, 8 accepted; S3 property-limited manager cannot change business settings or property B; S4 unknown line, figure, owner refused; S5 cross-business ids refused; S6 the audit row holds field names only.
- [ ] Fail, implement, pass, commit.

### Task 3: Bills and regular monthly costs

**Files:** migration `…030`, `supabase/tests/fin_costs_test.sql`.

**Tables (private):**
- `fin_bills(id, organisation_id, location_id null = whole business, company_id, supplier_id null, supplier_name, reference null, bill_date, due_date null, from_month, to_month, line, area, net_pence, vat_pence, is_credit, is_capital, one_off, one_off_reason, note, created_by, created_at, voided_at, voided_by, void_reason)`; unique open bill on (organisation, lower supplier name, lower reference).
- `fin_regular_costs(id, organisation_id, location_id null, company_id, name, line, area, net_pence, from_month, to_month null, created_by, ended_by)`; a changed amount ends the row and starts a new one.

**Functions:** `fin_save_bill(p_org, p jsonb) returns uuid`; `fin_void_bill(p_org, p_id, p_reason)`; `fin_bills(p_org, p_location, p_from, p_to)`; `fin_save_regular_cost`, `fin_end_regular_cost`, `fin_regular_costs`; `private.fin_spread(p_pence bigint, p_from date, p_to date) returns table (month date, pence bigint)`. Writes need `finance.bills`; whole-business costs need whole business; reading needs `finance.view`.

Rules: a bill on a line whose figure is owned elsewhere is refused with "Stock purchases for {property} come from Stock. Change this in Finance settings to use bills instead."; below-EBITDA lines need whole business; `tax` never has a property; spread is at most 36 months; a capital bill stays out of profit; nothing posts into a locked month.

- [ ] Suite: C1 `fin_spread(1000000, 01/01/2026, 01/12/2026)` gives 12 parts that sum to 1000000 and differ by at most 1; C2 duplicate reference refused, allowed after void; C3 owned-elsewhere refusal; C4 credit reduces the line; C5 capital bill absent from profit; C6 property and business isolation; C7 `finance.view` alone cannot write; C8 void keeps the row and reason; C9 amounts absent from the audit log.
- [ ] Fail, implement, pass, commit.

### Task 4: The month from Taventra's own records

**Files:** migration `…040`, `supabase/tests/fin_month_test.sql`.

**Table:** `private.fin_month_rows(organisation_id, location_id null = whole business, month, area, line, amount_pence null, people int null, status, source, worked_out_at)`; status `ok`, `missing`, `not_connected`, `choose_source`, `estimate`.

**Functions:** `private.fin_work_out_month(p_org, p_location, p_month)`; `public.fin_refresh(p_org, p_location, p_from, p_to)` (at most 13 months, skips months worked out in the last 15 minutes unless `p_force`, advisory lock per property); `public.fin_missing_days(p_org, p_location, p_month) returns table(day date)`; `public.fin_set_closed_day(p_org, p_location, p_day, p_reason)` with table `fin_closed_days`.

Sales: from `sales_records` for the owned streams; hourly rows belong to the London day of `starts_at − day_ends_at`; typed ignored where a system sent figures; two real providers for one stream without a chosen provider → `choose_source`. Events: completed events, London day of `starts_at`, net of deposit + interim + final − credit invoices (`content->'vat'->>'net_pence'`, else total); a completed event without an invoice → `missing`. Spa: `spa_appointments.status = 'completed'`, `price × 10000 ÷ (10000 + vat_rate_bp)`; a completed line without a price → `missing`.
Stock: `st_movements` deliveries × `unit_cost_pence`, food → `stock_food`, alcohol and soft_drinks → `stock_drink`, packaging and other → `stock_other`, cleaning → shared `cleaning`; status `estimate` ("purchases, no month-end count"). Waste is returned as a memo row `memo_waste`, never added.
Repairs: `mt_job_costs` where `note_id is null` and the job is `fixed`, by `fixed_at`.
Bills and regular costs through `fin_spread`.
Needed lines with no row and not marked "not used" → `missing`.

- [ ] Suite with a hand-worked month: F1 each source to the penny; F2 final event invoice of £2,000 after a £500 deposit counts £2,500 less VAT once; F3 a wedding on both till and invoice counts by owner; F4 spa no-show and future booking excluded; F5 repair stored twice counts once; F6 practice provider excluded; F7 two providers → `choose_source`; F8 01:30 bar sale on 1 February belongs to January; F9 rent missing → `missing`, marked not used → absent; F10 no Rota, Stock, Events: `not_connected`, no £0; F11 missing days lists the gap and a closed day clears it; F12 isolation; F13 refresh is idempotent.
- [ ] Fail, implement, pass, commit.

### Task 5: Wages, employer costs and pay privacy

**Files:** migration `…050`, `supabase/tests/fin_wages_test.sql`.

**Table:** `private.fin_employer_rates(from_date pk, ni_bp, ni_month_threshold_pence, ni_upper_month_pence, pension_low_month_pence, pension_high_month_pence, status, source_url)`. Seed 2026/27 only after re-reading GOV.UK "Rates and thresholds for employers 2026 to 2027"; later rates only when published. A month without a rate → `employer_costs` `missing`.

**Functions:** `private.fin_wage_people(p_org, p_location, p_month) returns table(membership_id, area, wages_pence, employer_pence)`; extends `fin_work_out_month`; `private.fin_apply_pay_privacy(rows)` used by the reader, so stored rows stay whole.

Rules: hourly people: completed and approved entries × rate on the day; salaried people: yearly ÷ 12, by days in contract for a part month, never their clocked hours; paid leave for hourly people; SSP merged into wages; sickness cover not added. Area = shift's department, else main department, else `shared` with status note `no_department`. Someone at two properties: salary shared by worked time, main property when none. NI per person per month over the threshold; nil below the upper limit for people under 21 and apprentices under 25; pension `pension_bp` on the qualifying band; one person's costs are worked out once and shared across their areas.
**Replaced on 26/12/2026, see "See wage totals" at the end.** Privacy, for a reader without `private.hr_can(org,'pay.manage')`: hide areas with fewer people than `min_pay_group`; while the hidden people together are fewer than the limit and a visible area remains, hide the next smallest; if the property total is itself under the limit, hide its wages total. Apply the same across properties before showing the whole business. Hidden rows return `amount_pence null`, status `hidden`, no people count.

- [ ] Suite: W1 hourly and salaried to the penny; W2 a salaried person who never clocks still costs salary ÷ 12; W3 starter on the 16th of a 30-day month costs half; W4 NI at, under and over the threshold, and under 21; W5 leave and SSP once; W6 groups 12, 6, 3: the 3 is hidden and so is the 6 until 5 are hidden together; W7 property of 4 hides the total; W8 whole business less visible property cannot reveal; W9 a pay manager sees all; W10 another person's rate cannot be read through any `fin_*` function; W11 isolation.
- [ ] Fail, implement, pass, commit.

### Task 6: Reading the profit and loss, and closing a month

**Files:** migration `…060`, `supabase/tests/fin_periods_test.sql`; create `src/modules/finance/statement.ts`, `statement.test.ts`.

**Table:** `private.fin_months(organisation_id, location_id, month, status open|provisional|locked, version, rows jsonb, closed_by, closed_at, reason)`, versions kept.

**Functions:** `public.fin_profit_and_loss(p_org, p_location uuid default null, p_from date, p_to date) returns table(location_id, month, area, line, amount_pence, status, source, month_status, changed_since_lock boolean)` after privacy; `public.fin_set_month_status(p_org, p_location, p_month, p_status, p_reason)`: locking refuses `missing` and `choose_source` rows; reopening needs a reason and `finance.manage`.

**TypeScript:** 
```ts
export type FinRow = { locationId: string | null; month: string; area: Area; line: LineKey; amountPence: number | null; status: RowStatus };
export type Figure = { pence: number | null; marginBp: number | null; state: "ok" | "estimate" | "incomplete" | "hidden" };
export type Statement = { sales: Figure; stockUsed: Figure; grossProfit: Figure; areas: Record<Area, { sales: Figure; stock: Figure; wages: Figure; direct: Figure; profit: Figure }>; shared: Figure; gop: Figure; ebitdaBeforeRent: Figure; ebitda: Figure; adjustedEbitda: Figure; depreciationAmortisation: Figure; interest: Figure; profitBeforeTax: Figure; tax: Figure; netProfit: Figure; ebitdaFromBottom: Figure; agrees: boolean; missing: LineKey[] };
export function buildStatement(rows: FinRow[]): Statement;
export function marginBp(pence: number | null, salesPence: number | null): number | null;
```

- [ ] Vitest first with Example Hotel: sales 2,000,000; stock 222,500; gross profit 1,777,500; department profits 720,000 / 117,500 / 30,000 / 32,500; GOP 520,000; EBITDA before rent 450,000; EBITDA 270,000 (13.5%); profit before tax 140,000; net profit 106,650; from the bottom 270,000. Also: a missing rent makes GOP `ok` and EBITDA `incomplete`; hidden spa wages hide spa profit but not GOP; no sales → margins `null`; a loss shows negative.
- [ ] SQL suite: P1 lock keeps rows when a bill changes and reports `changed_since_lock`; P2 lock refused with `missing`; P3 reopen without reason refused; P4 isolation; P5 a locked month still applies privacy for each reader; P6 a year for one property returns every row.
- [ ] Fail, implement, pass. Run every SQL suite on 17. Commit. **Stage 1A review by a fresh reviewer.**

### Changes after the two reviews of stage 1A (26/12/2026)

Findings and rulings: `2026-12-26-finance-part-1-review.md`. Where this section differs from tasks 2 to 6 above, this section is right. Signatures the screens use:

- `fin_refresh(p_org, p_location, p_month, p_force default false) returns text`: `worked_out`, `recent` or `running`. One month per call; the app loops, and asks again after `running`.
- `fin_profit_and_loss(...)`: also returns `worked_out_at` and `lock_missing_days`. Hidden rows carry the reason in `source` (messages `finance.hidden`); area `all` has one row per property and month. A busy business gives error `55P03`: ask again.
- `fin_set_month_status(p_org, p_location, p_month, p_status, p_reason, p_confirm_missing_days default false)`: with days without takings, the error's detail lists them; call again with `true` after the person confirms.
- `fin_set_source(p_org, p_location, p_figure, p_owner, p_provider, p_from default null)`: from the 1st of a month (any day for a till that replaces a till); null = for all time; a null owner takes back the choices from that day on. New figures `cleaning` and `agency`.
- `fin_set_not_used(p_org, p_location, p_line, p_state)`: `used`, `not_used` or `business_wide`; without a property, for depreciation, amortisation, interest and tax of the business.
- `fin_setup()`: `not_used` of the business, and for each property `not_used`, `business_wide` and `choices` (every choice with its first day).
- `fin_bills()` and `fin_regular_costs()`: no `people` and no `amount_hidden`; wages are left out for readers without pay access. `people` is no longer accepted when saving.
- `buildStatement()`: `stockUsed` is now `purchases`; `FinRow` has `source`; `agrees` is `boolean | null`; `notes` lists what to say beside the figures (messages `finance.notes`). Net profit needs depreciation, interest and tax in every month, so one property alone never has a net profit: tax belongs to the company.

**Replaced on 26/12/2026, see "See wage totals" at the end.** Pay privacy as built first: open months show no pay and no total that holds it. When a month is locked, each sum that can be worked out from what it would show is tested alone and against each sum of each month of that property shown before. A sum, or a difference, is refused when it rests on fewer people than the limit (people under 5% of an equal share do not count), on one person for over 40%, or on few joiners, leavers or movers while the rest changed by less than 15% of their cost. Stricter than the ruling: a difference of any kind that rests on 1 to 4 people is refused, a pay rise included.

### Changes after the third review (26/12/2026)

Where this differs from the section above, this is right. The rule for showing pay (findings N1 and N2) is with the owner and has not changed.

- **Typed sales (N3).** `fin_save_sales(p_org, p_location, p_figure, p_month, p_net_pence)` needs `finance.bills`; null takes the amount away, £0 is an amount. `fin_sales(p_org, p_location, p_from, p_to)` lists them. By month only: days are typed as takings in the Rota module. New owner `typed` in `fin_set_source()`, and the usual one without the Rota module. Chosen, it is the only source; not chosen, it counts alone, and beside takings, events or treatments the row says `choose_source` with the source `typed_and_takings`, `typed_and_events` or `typed_and_spa`. Saving is refused when another source was chosen, or the month is locked.
- **Locking** is refused while any line is `missing`, `not_connected` or `choose_source`. A line marked as not used (sales: the source `none`) is not asked for. A line marked as not used still says `choose_source` when bills and a module both have amounts: there is money in both, so the business chooses a source, which can be `none`.
- **Costs held by the business (N4).** The property has a row with the status `held_by_business`, or its own part with a source that ends in `_partly_held_by_business`. `buildStatement()` returns `heldByBusiness` and the note `before_costs_held_by_business`: show it beside the property's profit. Not when the business's own row is in the same statement and month.
- **Changing a source (N5).** `fin_set_source(..., p_from default null, p_confirm_stops default false)`: when bills, regular costs or typed sales would stop counting, error `22023` with a detail in JSON: `bills`, `regular_costs`, `sales_months` (the newest 100), `more`, `pay_costs`. Nothing is saved until it is called again with `true`. Without pay access, typed wages give `pay_costs` only.
- **Days without takings (N6).** `fin_missing_days()` returns `day` and `sales`, the types missing that day. A type is asked for on a day of the week when it was sold on at least half of those days. That is learnt from the 8 weeks before the month if it was sold in 4 different weeks of them, else from the month itself on the same condition. With less to go by, every day is asked for. Closed days are left out.
- **Smaller (N7).** `lock_missing_days` is null unless the month is locked. A reason needs 2 to 300 letters, and each mistake has its own message. `fin_set_not_used(..., p_from default null)` has a first month, and `fin_setup()` lists every choice in `line_choices`.

### Task 7: Finance menu, set-up and costs screens

**Files:** create `src/modules/finance/{data,schemas,actions}.ts` + tests, `src/modules/finance/components/*`, `src/app/app/[orgSlug]/finance/{layout,page}.tsx`, `finance/setup/page.tsx`, `finance/costs/page.tsx`; modify `nav-model.ts`, `menu-map.ts`, `header-areas.ts`, `src/help/guides.ts`, messages.

**Consumes:** functions from Tasks 2–4. The layout calls the existing two-step gate used by `staff/pay`.

- [x] Tests first for Zod schemas, action permissions, menu visibility (hidden without `finance.view`). Set-up asks the seven questions in `FINANCE_BUILD_REPORT.md` §7 one step at a time with the "starts as" values; works on a phone; can be left and continued. Costs has tabs Bills and Monthly costs.
- [x] Browser: 360 and 1440, light and dark, 0 axe violations, no sideways scroll. Commit.

**As built (26/12/2026):**

- Four pages: `/finance` (set-up progress, what is missing in a month, links; no amounts), `/finance/sales` (monthly sales typed in), `/finance/costs` (Bills and Monthly costs) and `/finance/setup`.
- The set-up has nine steps, not seven (`pay` was added with "See wage totals"): "Costs you use" (used, not used, paid by the whole business, each from a month) was added. `fin_settings.steps_done` records which are answered, so the set-up can be continued on another device.
- "Who can approve bills?" only says who can add bills: Part 1 has no approval of bills.
- **The wage-hiding question** ("How many people must a wage total hold?", `min_pay_group`) is the step `pay`, before "Bills". `finance.manage` raises it; lowering it, never below 5, needs pay access.
- Wages, employer costs and agency lines are not offered or listed on the costs page. Where pay comes from can be chosen, with no amounts.

**Changes after the screen review (26/12/2026, migrations not applied anywhere yet, edited in place):**

- **Up to date (H1).** `private.fin_records_stamp()` sums up the takings, stock, events, treatments and repairs of a month. `fin_refresh()` answers `recent` only while that and Finance itself are unchanged, and for 15 minutes at most. Hours and pay are left out, so they can take the 15 minutes. The start page calls `fin_refresh()` for the month on show (each property in turn for a manager of some), asks again up to three times while it is `running`, and shows when the figures were worked out. Nothing is called complete when that failed. **Task 8 must do the same before it reads `fin_profit_and_loss()`.**
- **Complete (M3, L10).** Below EBITDA, `NEVER_ASSUMED` in `statement.ts` is what must be answered; the start page and the statement share it. `fin_missing_days()` is shown for each property. Until Task 8 has closed days, a closed day is entered as £0 takings. `fin_setup()` returns `closed_locations` with their `last_month`.
- **One amount a month (H2).** `fin_regular_costs.replaced_by` names the row that carries on. A row that has one cannot be changed. A change that starts before its row takes those months from the earlier rows too.
- **Nothing newer is overwritten (M7).** `fin_bills()` returns `seen`; `fin_save_bill()` needs it to change a bill. `fin_save_sales(..., p_was_pence)` is the amount the person had in front of them.
- **Dated choices (M6).** `fin_set_source()` lists choices with a later start as `later` in the error's detail, and `fin_set_not_used(..., p_confirm_later)` does too.
- **One limit (M5).** `private.fin_months_ahead()` is 36; `fin_setup().months_ahead` gives it to the forms and the page.
- **Sources (M4).** A month with no stock at all has the source `stock_not_entered` when Stock counts it.
- `pay_costs` is true only for somebody who cannot see the wages in question (L12).

**After the retest (26/12/2026):**

- `unansweredLines()` in `statement.ts` decides what is unanswered below EBITDA: the whole business answers for everything, a property only for itself. `buildStatement(rows, inUse)` takes the properties in use for each month. **Task 8 must pass them (`locationsIn()`) for a statement of the whole business**: a property where nothing is used has no rows.
- `fin_end_regular_cost()` refuses a row that was changed. `private.fin_check_closed()` refuses bills, monthly costs and typed sales after the month a property closed.
- The sales form (`sales-boxes.ts`) moves the box and the compared amount together when the page is brought up to date. A refused save is returned, not thrown, so the page is brought up to date.
- `newestOf()` in `regular-costs.ts` follows a changed cost to the amount that counts now.

**Moved to Task 8:** confirming days without takings, closing and reopening a month, typing wages, and any wage or profit figure. **Later:** screens for more than one company and for which part of the business a department belongs to.

### Task 8: Profit and loss screen

**Files:** `finance/profit-and-loss/page.tsx`, components, tests.

- [x] Follow the approved picture 2: amount and margin side by side; month and year to date; last year; property and department; every state in words ("Missing: rent", "Hidden to protect one person's pay", "Not connected"); "How this is worked out" on each profit figure; close and reopen a month. CSV, Excel and PDF through the report registry with a new `finance` group and `log_export` kind.
- [x] Tests first, then browser checks as Task 7. Commit.
- [ ] **Stage 1B review; send pictures to the owner.**

**As built (26/12/2026):**

- `profit-loss.ts` (pure) turns the rows into sections, rows and cells; `pl-words.ts` has their words; `profit-loss-load.ts` is the only way to the figures, for the page, the hub and the downloads. `profit-loss-file.ts` makes the report from the same view.
- `loadRows()` calls `fin_refresh()` for each month in turn, then reads up to 12 months at once. The year before is loaded after the current period and streams in.
- One property ends at EBITDA. Tax, net profit and accounts that aren't matched are for the whole business.
- Without pay access all pay is one row, "Wages and employer costs"; an agency's own bill keeps its row.
- Closing, reopening and closed days are in the box "Close the month" (`close-month.tsx`), only in the month view of the whole statement.
- The page has its own download route, because the hub's period starts when the business joined Taventra Hub and it doesn't offer closed properties. The hub's report (group `finance`, key `profit-and-loss`) uses whole months, at most 12, and shows no problem count.
- `log_export()` is patched in `20270110100080`, as the live migrations do. Suite: `fin_export_test.sql` 7/7.

### Task 9: Spreadsheet from any accounting package

**Files:** migration `…070`, `supabase/tests/fin_import_test.sql`, `src/modules/finance/import/{parse,match}.ts` + tests, `finance/import/page.tsx`.

**Tables:** `fin_imports`, `fin_import_rows(account_code, account_name, month, amount_pence)`, `fin_account_map(account_key, line null, area null, sign)`.
**Rules:** accept a table of accounts by month or a single month; unmatched accounts always stay visible as "Not matched" and count in the total; the same file twice changes nothing; a new file for a month replaces the earlier one and keeps it on record; the reader shows estimate or accounts, never a sum; rows are text only (no formulas run) and capped at 5,000.

- [x] Tests first: totals agree to the file; not matched visible; repeat upload idempotent; negative and bracketed numbers; isolation. Commit.

**As built (26/12/2026):**

- `import/parse.ts` reads the table, `match.ts` suggests lines, `preview.ts` holds what the page and the server both work out, `actions.ts` checks and saves. The file is sent twice and read again when saving; `fin_import(..., p_check)` gives the `seen` that a save needs.
- **A month is replaced whole.** With accounts in, that place has no takings, bills, hours or typed sales in the month. There is no mix of sources by line. Accounts of the whole business are read alone. **Task 8 needs no change for this**: `fin_profit_and_loss()` does it. It must show the new section `unmatched` and the hidden reasons `accounts_pay` and `accounts_not_matched`.
- `left_out` is a match for what is not part of the profit: bank, VAT, money owed, and company tax in the accounts of one property.
- Matches are kept for each place and hold for every open month. A locked month keeps its figures.
- **Strict on pay while N1 and N2 are with the owner:** the whole import needs pay access, also for a file without wages; pay from accounts and unmatched accounts are hidden from the others in locked months too.
- Whether amounts are costs or income is chosen by which reading agrees with the file's own profit; without one, by the account names. `assumed` marks an account whose side is not known.
- One-off costs from bills are not used for adjusted EBITDA in a month from accounts.
- **After the review:** `import/period.ts` reads what headings and titles say about time, but words can't prove a month: `importAccounts()` refuses every upload without the tick `onlyMonth`. `periodVerdict()` refuses on structure only; every other sign of a longer period (`signs`, in the words of the file, and `addedUp`) is shown above the tick and decides nothing. `import/verdicts.test.ts` holds every wording seen so far. `questions` are rows that may be totals, and `answered()` applies what the person said. `src/lib/spreadsheet-amounts.ts` finds the separator and the decimals of a text file, for amounts only: the staff and rota imports read as before.
- In an .xlsx, hidden rows and columns are read (the sheet's own totals count them), a merged cell counts once, and a hidden first sheet is passed over.
- A cost of the whole business beside the same line in a property's accounts is `choose_source` (`business_and_accounts`). The way out is "Paid by both" or "Paid by the whole business" in the set-up of the property, or leaving the account out.

### Task 10: Budgets in the database

**Files:** migration `…090` (080 was taken by the report downloads), `supabase/tests/fin_budgets_test.sql`, `src/modules/finance/budget.ts` + tests.

**Tables:** `fin_budgets(id, organisation_id, location_id, year_start, name, version, status draft|sent|approved|replaced, based_on, author, approved_by, approved_at, approved_alone, reason)`; `fin_budget_lines(budget_id, month, area, line, amount_pence)`; `fin_budget_drivers(budget_id, month, driver, value)`; `fin_budget_parts(budget_id, department_id, assigned_to, ready_at)`; `fin_budget_capital(budget_id, name, month, amount_pence)`.
**Drivers:** rooms available, share sold, room rate; covers, spend per head; events, value per event; treatments, value per treatment; pay rise % with start month; stock % of sales; price rise % with start month.
**TypeScript:** `salesFromDrivers(d: Drivers): number`; `applyRise(monthly: number[], bp: number, fromMonth: number): number[]`.
**Rules:** start from this year (actuals), another budget, a file or zero; several drafts; only one approved per property and year; approved is read-only; a change makes a new version with a reason; the author cannot approve unless nobody else holds `finance.approve_budget` with that property, and then `approved_alone` is true; a department manager with `finance.budget` sees and edits only their part's lines and never wages totals hidden from them; purchases stay outside EBITDA.

- [x] Tests first for every rule, plus isolation. Commit.

**As built (26/12/2026):**

- A share of sales is kept on the line (`share_bp`), not as a driver, so any stock, department or shared cost can have one. There are two price rises: energy, and every other cost of stock, departments and shared costs. Rent, rates and insurance have none.
- `rooms_available` is for one night; the nights of the month are counted, so a leap year is right.
- A month that nobody filled in is empty, says so, and stops the budget from being sent. A line that isn't in the budget has no cost there.
- Starting from the records: a month that hasn't ended yet comes from the year before that. The budget of the whole business can also add up the approved budgets of every property.
- One department fills in each part of the business (`fin_budget_parts` has the part as its key). Shared costs aren't given to a department.
- "Author" is whoever made or sent the budget. An approver who changed it, or can't see its wages, confirms that, and the record says so (`approved_changed`, `approved_unseen`).
- Wages in a budget: see SECURITY.md §1av.

### Task 11: Budget screens

**Files:** `finance/budgets/page.tsx`, `finance/budgets/[id]/page.tsx`, components, tests.

- [x] Follow picture 6: twelve months, drivers, department parts, compare drafts, send, approve. Budget and difference columns appear in the profit and loss. Offer (never force) the approved wage budget to Rota. Browser checks. Commit.
- [ ] **Review; pictures to the owner.**

**As built (26/12/2026):**

- The table is in £ thousands from £1,000,000 of sales a year, else in whole pounds. The lines, the phone layout and the files have every penny. A line opens on the same page to change its twelve months.
- The year before is called "so far", without a change column, until that year is over.
- The profit and loss shows the budget only when an approved budget covers every month on the page. The whole business is compared only with a budget of the whole business. The difference is the amount less the budget.
- A budget can be downloaded (Excel, CSV, PDF), changed and uploaded into a draft. Everything in the file is saved or nothing is, and the lines that changed are named. Hidden wages stay as they are.
- The offer to the Rota has whole weeks from the next Monday, and only the wages line. It needs pay access. Weeks that already have a budget keep it, unless the person ticks to replace them.
- People with only `finance.budget` or `finance.approve_budget` see Budgets and no other Finance page.
- **After the two reviews (26/12/2026).** Wages of a budget show only with pay access (see "See wage totals"). A move carries the revision of the page. Everybody who made the figures is carried into copies. A budget added up from the properties keeps what they budgeted as it is and asks for the business's own part on a line of its own (part `business`, read as shared). Lines that the properties took out are not asked for again. A rise is taken into the amounts only when it started before the new year; otherwise it stays a rise with its month, so no chain of copies loses it. A part's difference says "Can't be compared" when a cost sits in another part in the budget than in the records. The statement on the page and in files is built from one list of rows (`shownSections()`), so a budgeted line without any actuals is always there.
- For each place and month one approved budget counts, the one approved last (`private.fin_budget_of()`); two can only cover the same month when the first month of the year changed. The profit and loss and the offer to the Rota follow it, and the budget's page lists its months.
- A copy for another year has the rises that have started by each of its months in the amounts, rounded once, and no rises of its own. For a later year that is every month, unless its year overlaps the old one before the rise. A copy for the same year is unchanged. The page says which rises, which months came from an earlier year, and that company tax was not copied to a property (`fin_budgets.notes`).
- In the profit and loss, a row counts against the budget as the profit counts it: nothing entered, or a cost that the business holds, is nothing spent; a missing amount leaves the row and the totals not known. Each difference says better or worse than budget, in a column of its own in files.

### Task 12: Overview, key figures and finish

- [x] Overview (picture 1) and key figures (picture 7) from existing rows; each figure has its formula and is left out with a reason when records are missing. No bank balance until Part 5.
- [x] A complete example business as a local seed whose month matches a hand-worked sheet to the penny and agrees from both directions.
- [x] Help guide, CHANGELOG, DATABASE_SCHEMA migration log ("not live yet"), ARCHITECTURE decision, SECURITY, COMPLIANCE_CHECKLIST (financial records, retention, DPIA note on wages), CLAUDE.md suite list, ROADMAP.
- [ ] (all but the whole-branch review done 26/12/2026) All SQL suites on 17 and 16, `format:check`, `lint`, `typecheck`, `test`, `build`; speed of a year for five properties measured locally; fresh whole-branch review; fix findings.
- [ ] Present to the owner. Ask before any live migration and before publishing.

**As built (26/12/2026):**

- One migration, `20270110100100`, only counts rooms, covers and hours. Everything else comes from the rows of the profit and loss.
- Figures for each room, cover or hour, and the break-even, wait until the month is over. The overview shows an open month without calling it better or worse.
- "Wages over budget" is for an amount over the budget that also takes at least one percentage point more of the sales; a higher share because sales fell says "Wages share up". "Coming up" has bills by due date; Finance doesn't know yet which are paid.
- After the review of the sums: a budgeted cost that nobody entered is never £0 and stops every comparison with it in (`fin_unentered()`), "Nothing was spent" makes a true zero (`fin_set_nothing_spent()`), months that are not over are not judged, and a closed month keeps its counts. `fin_set_not_used()` could not say it: it holds for every later month, needs `finance.manage` and is not there for the business itself.
- All sales and operating profit for each room (TRevPAR, GOPPAR) take all sales and profit of what is on show, as in picture 7, also of a property without rooms, which is then named beside the figure.
- A business's budget that was added up from its properties has no rooms or covers of its own, so those say "Not set" there.
- "What if", the calculators and choosing figures are left for later parts.
- **Speed**, on this machine with PostgreSQL 17, five properties, 45,980 shifts, 3,590 takings and 2,200 bills in a year: working out all twelve months from nothing 8.0 s (about 0.7 s a month, each month its own call), again with nothing changed 0.13 s, reading the year's profit and loss 0.02 s, the counts of a month 0.19 s, the budget of a year 0.04 s. Pages: overview 0.3 to 0.5 s, key figures 0.3 to 0.4 s, the month 0.2 to 0.4 s, the year 2.1 s at first and then 0.6 s. The live database is slower; not measured there.

### "See wage totals" (owner, 26/12/2026; this copy only, not live yet)

The owner first chose totals straight away instead of only in closed months, with a warning, and a permission that only an owner can give. Five security reviews then each found another way to change one thing, refresh and subtract. A total that is worked out live can't be made safe from that, so readers without pay access now read a stored release of a closed month. **Owner approved 26/12/2026**, replacing "totals straight away", with these rules: a month shows once only, and if it is reopened its wages and EBITDA stay hidden from these readers, with a warning before; the wages of a budget are always hidden from them, except amounts they typed; all figures are taken at one moment.

- **Who gives it:** `finance.wage_totals`, Owner role only. The existing guard (`private.holds_all_role_permissions()`) lets anybody who holds a permission pass it on, so it can't express "only an owner" by itself. `private.has_full_owner_access()` asks the same guard about the Owner role: you hold everything it holds. `private.guard_wage_totals()` asks it on `role_permissions`, `memberships` and `invitations`, where every way in ends. An invited person can take up what an owner gave them.
- **The release** (`private.fin_releases`) is written once, by `private.fin_release()`, in the transaction that closes the month, when the person closing it has pay access. If somebody else closed it, a person with pay access gives it out later (`fin_release_wages()`, if hours and pay are still what the month was closed with). Each property is closed by itself, and so is the business itself.
- **What is in it:** one amount for each part of the business with at least `min_pay_group` people, and one for the hidden parts together, which needs as many people too. If that isn't so, the smallest part that could be shown is hidden with them, and if there is none the total is hidden and the profit with it. Only people whose pay is in that amount and nowhere else in the business count. A hidden cell is stored without its amount.
- **Nothing the reader does changes it.** Without a release the page says why (`not_released`), the same for every place, whether it has pay or not. Reopening a month that was given out, and closing it again, need pay access.
- **Once for each place and month.** Reopening it hides its wages, and every total with them in, from these readers for good (`reopened`). The page says so before. Comparing releases was given up: four of one month gave one person's exact change.
- **Two places of one month:** somebody can be moved from one to the other between their releases. So the later one shows nothing (`pay_changed`) unless the clocked wages of the places given out before are still what they were closed with. That compares sums; no person is kept. Agency staff are never counted beside employees, because the agency's bill tells what they cost.
- **Typed wages** (screen: Bills and monthly costs, for somebody who can see pay) ask "How many people is this for?" (`people`). The largest number of one entry that counts that month has to reach the limit; empty is hidden (`people_not_typed`). Known people no longer open them (second review).
- **Accounts** do not say who their wages are for, so the upload asks (`fin_imports.people`): one total for the property, when that number reaches the limit. Known people no longer open them (third review). The business's own pay, from accounts or typed, and the wages of its properties are never both given out for a month: whichever was released first counts (`property_pay_recorded`, `business_pay_shown`).
- **Budgets** never show wages to these readers, except the amounts that they typed themselves in a draft. One that started from the records, or from a budget that did, never sends wages to the Rota (`from_records`).
- **No profit without its wages:** the hidden rows come from the place and the month, one for each part of the business, so no part can show a profit that leaves wages out.
- **Told before:** closing or giving out stops when all wages or their total would stay hidden for good, until the person confirms exactly that.
- **Only agency staff:** a month closes with the agency's cost when everybody assigned to the property is agency staff, or when somebody who can see pay says that nothing was spent on wages. With one other person without hours or pay it stays open and says why, because a salary that was never entered looks the same.
- **Removed after the fifth review:** `fin_months.pay`, `fin_releases.pieces`, `fin_pay_copy()`, `fin_few()`, `fin_told()`, `fin_budgets.wage_months` and `wages_why`, `fin_budget_wages()`.
- **Removed with the live hiding:** `fin_hide_pay()`, `fin_pay_people()`, both `pay_people` columns, `fin_pay_months` and `fin_keep_department_area()` with its three triggers.
- **Removed before:** `fin_lock_people`, `pay_shown`, `fin_part_bits()`, `fin_unsafe_sums()`, `fin_decide_pay()`: the comparison of locked months, and with it the rules for joiners, movers and one person over 40% of a group.
- **Known cost:** with accounts of the whole business, these readers see either the wages of the properties or those of the business in a month, never both.
- **Task 8 (the screen)** reads the reasons from `finance.hidden`.
