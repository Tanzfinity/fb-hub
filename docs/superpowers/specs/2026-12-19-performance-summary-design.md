# Performance summary (week, month, year) — design

Status: draft for owner approval, 19/12/2026. Roadmap item: "Weekly owner summary" (idea-10), widened by the owner on 19/12/2026 to "also add a comparison between weeks, months and years".

## Why

Owners and general managers do not open every page during the week. They want one place to see whether the last week (or month, or year) went well and what needs chasing, compared with the period before and the same period last year.

## Goals

- One page with five figures per site and for the whole business: labour %, sickness, waste, complaints, missed checks.
- Choose Week, Month or Year; default to the last complete one; step back to earlier ones.
- For each figure: this period, the period before, the same period last year, and the change.
- An Overview card "Last week" with the same five figures, linking to the page.
- Honest gaps: no takings entered, no stock module, no pay access are said in words, never shown as £0 or 0%.

## Non-goals

- No Monday notification or email yet (needs a scheduled job on live; later, after the owner has seen the page).
- No stored history table; figures are worked out when the page opens.
- No new complaint log (separate roadmap item); complaints are issues logged with the type "Complaint" until then.
- No forecasts, targets or AI commentary.

## Anti-goals

- Never show labour cost or sickness cost to someone without pay access and a two-step sign-in session.
- Never show a site the person cannot access.
- Never make the free live database stall: one database call per period, aggregated in SQL.

## Approaches considered

1. **One SQL function per period, called up to three times (chosen).** `public.performance_summary(org, from, to)` returns one row per site the caller can reach, with every figure aggregated in SQL and the pay-only figures left null unless the caller may see them. Three calls (period, previous, last year; two for Year, where they are the same). Light on the database, one place for the rules, testable in a SQL suite.
2. **Reuse the existing functions from the app.** Labour cost, takings, sickness and waste functions already exist, but waste is weekly only and labour cost is not per site; a year would mean 52 waste calls and many round trips. Rejected: slow and heavy on the free database.
3. **Store a snapshot every Monday.** Gives history and allows the notification, but needs a table and a scheduled job on live. Owner chose "worked out when opened" on 19/12/2026.

## The figures (per site, for a date range in the business's time zone)

| Figure | Source | Who sees it |
| --- | --- | --- |
| Takings (net) | `sales_records` (as `sales_daily`) | `reports.view`, Time & Attendance or Rota module as for Takings |
| Labour cost | costed time entries (as the labour cost report) | `pay.manage` **and** two-step sign-in (`private.hr_can`) |
| Labour % | labour cost ÷ net takings | as labour cost, and only when takings exist |
| Sick days | approved sickness leave days | `reports.view` with Rota/Leave as the leave and sickness report |
| Sickness cost | as `sickness_cost` (SSP + cover) | `pay.manage` and two-step sign-in |
| Waste (£) and top 3 items | `st_movements` kind `waste` × cost at the time | Stock module and `stock.view` |
| Complaints | incidents with type `complaint` | Incidents module and `incidents.view` |
| Checks due / missed | checklist runs due in the range, not completed | Daily Operations module |

Exact permission keys and modules are taken from the existing reports for each figure (builder confirms against `registry.ts` and the existing SQL), so this page never shows more than those reports do.

## Periods

- Week: Monday to Sunday. Month: calendar month. Year: calendar year (1 January to 31 December).
- Default: the last complete period. Arrows step back one period; forward stops at the last complete period. The current, incomplete period can be chosen as "So far" (week, month or year to date) and is compared with the same number of days in the earlier periods.
- Comparisons: previous period and the same period last year (week 51 of 2026 against week 51 of 2025; ISO weeks). For Year the two are the same, so one comparison column.
- Change: shown as a percentage for money and counts, and as percentage points for labour %. "Better" and "worse" colours follow the figure (lower is better for all five), with text, not colour alone.

## Page

- Reports → "Performance summary" (`/reports/summary?period=week|month|year&start=YYYY-MM-DD`), also linked from the Overview card.
- Top: period tabs (Week, Month, Year) and the period name with back/forward arrows.
- Business total row first, then one block per site. Each block: the five figures as rows, columns This period / Previous / Last year / Change. Phone: each figure as a small card with the three values stacked.
- Each figure links to its page (Takings, Labour cost report, Sickness cost, Waste, Issues, Checklists report) for the same dates.
- Notes in place of missing figures: "No takings entered", "Sign in with two-step sign-in to see labour cost", "Stock is not switched on", and so on.
- Footer: "Figures from your records in Taventra Hub. Labour cost uses pay rates; takings are what was entered or imported."

## Overview card

"Last week" on the manager Overview (and an optional dashboard widget): the five business-wide figures with the change against the week before, and "See the summary". Hidden for people without `reports.view`.

## Security

- `performance_summary` is `security definer`, `set search_path = ''`, checks membership, the Reporting module and `reports.view`, limits rows to sites the caller can access, and fills each figure only when the caller's modules and permissions allow it (pay figures via `private.hr_can`, which needs two-step sign-in).
- Granted to `authenticated` only. No new tables.
- SQL suite: cross-tenant isolation, anon refused, team member refused, site-limited manager sees only their site, pay figures null at aal1 and filled at aal2 with `pay.manage`, module off hides its figure, ranges and time zone edges.

## Left to the builder

- Exact SQL for each figure, reusing the logic of the existing functions where possible.
- Measuring a full-year call on the live database (target under 1 second) before asking to apply.
- Message wording within the en-GB file and the design system components already used by reports.
