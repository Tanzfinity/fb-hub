# The finance dashboard each manager needs

Date: 27/12/2026. **Status:** research finished; the design below waits for the owner's approval. Nothing is built.

## In short

- One set of figures, with a different first screen for each kind of manager: general manager, operations manager, owner or area manager, department head, finance team.
- Every first screen answers three questions in this order: **How are we doing? What needs me? What can I still change?**
- Our live Overview shows correct figures but can miss the biggest problem and gives no answer during the month. That should be fixed first.
- The approved Part 2 plan had four mistakes in the cash flow and purchase sums. They are corrected in the plan.

## How far to trust this

Four separate pieces of research. **Many sites refused to open from here**, including nearly all product, review and professional-body sites. So:

| Mark | Meaning |
|---|---|
| **[read]** | We opened the page: mostly GOV.UK, W3C, Xero, Sage and Mews |
| **[summary]** | Only a search result was seen. Good for ideas, not proof |
| **[ours]** | Our own judgement |

No other product's screen was seen. Nothing here may be used in marketing as a fact about a competitor. The design should be tried with real managers.

## What other products do

- Hotel booking systems mostly stop at revenue; Mews says GOP and EBITDA need accounting data [summary, [Mews](https://www.mews.com/en/solutions/cfos-finance-teams)].
- Restaurant products open on yesterday and the week so far, with sales beside wages [summary]. Hotels use the month so far [summary].
- Useful habits: a morning page with three things that need attention ([Access](https://www.theaccessgroup.com/en-gb/epos/sectors/hospitality/)); "Pending close" or "N/A" instead of a wrong zero ([Restaurant365](https://docs.restaurant365.com/docs/profitability-score-details)) [summary].
- One product led with a single profit score and replaced that home page within a year, reason unknown [summary]. We will not lead with a score [ours].
- CAPEX and cash flow were not found on the first screen of any mainstream hospitality product, only in specialist tools [summary].
- Users complain about rigid reports, hard set-up, old data and weak comparison between sites [summary].

## What each manager needs

Duties come from job adverts and trade articles [summary]. How often, and the action, are [ours].

| Who | The question | First figures | Looks at it | Can do |
|---|---|---|---|---|
| **General manager** | Will this month land? | Expected EBITDA against budget, sales, wages, food and drink margin | Daily, weekly | Change a rota, ask a department, ask for a purchase |
| **Operations manager** | What can I still change this week? | Yesterday, next 7 days, rota cost against expected sales, waste, rooms out of use | Several times a day | Move or shorten shifts, fix a room, approve timesheets |
| **Area manager** | Which property first? | Properties by pounds below budget, and what is missing | Weekly | Visit, coach, compare |
| **Owner** | Are we making enough, and is there cash? | EBITDA of the business, cash you can spend, big purchases | Weekly, monthly | Approve, delay, change a budget |
| **Department head** | Is my department on plan? | Own sales, hours, stock, budget left | Daily | Change shifts, orders, portions |
| **Finance team** | What is missing or due? | Missing figures, late bills, tax dates, months to close | Daily | Add, remind, match, close |

A site manager can control hours, waste and use of energy, but not rent, rates or insurance. So the owner's page shows **profit the manager controls** beside **EBITDA** [ours; one pub company pays manager bonuses on controllable profit, [summary](https://stonegate-people.zendesk.com/hc/en-gb/articles/19767328620189)]. There is no standard UK meaning, so each business sees and can choose its own formula.

## What is wrong with our live Overview

Checked on pictures of the example business.

1. **"Needs you" can miss the biggest problem.** November lists wages £661 over at one property. It does not list shared costs £8,189 over, or EBITDA £4,862 below budget.
2. **The current month has no verdict.** Sales so far stand beside the budget of the whole month.
3. **The EBITDA card hides bad news.** It says "9.3% of sales", not "£4,862 below budget".
4. **On a phone the warnings come last,** after two tables.
5. **No trend.** A manager can't tell one bad month from six.
6. Pennies on every card, two ways of writing a difference, an empty "last year" column, and a list that repeats the menu.

## The rules for the new screens

1. One sentence with the answer, then four figures.
2. Every figure has a comparison and a difference in pounds, always written the same way: "£3,200 below".
3. Part of a month is compared with the same part of the budget.
4. **Expected EBITDA** = what is in so far + the budget for the days left. The page says so. A better forecast comes in Part 5.
5. "Needs you" tests profit and every group of costs, largest first, each with what can be done. At most five. A business sets what is too small to show.
6. Facts, never invented causes. "More hours £5,260, higher pay £2,050" is a sum. Only a person writes "because".
7. Actual, expected and budget look different without needing colour. Every chart has the figures as a table.
8. A missing figure is named and never shown as £0. The page says up to which day sales are in.
9. Whole pounds on overviews, pennies on records.
10. Three steps from a figure to the shift, bill or invoice behind it.
11. On a phone: answer, four figures, "Needs you", then the rest.
12. No national averages as targets. We found no UK figure with a visible sample that fits small hotels, pubs or restaurants.

**Pay stays private.** The split between hours and pay rate, and a department's wages, follow the existing rules: only for people who may see pay, and never for fewer than 5 people. Cash stays closed to everybody without access to the whole business and to pay.

**Who sees which screen.** The first screen follows what a person is allowed to see and do, never the name of their role. A business can choose the first screen for each role, and a person can switch between the screens they may open. Totals are the same on all of them.

**When something is not connected** (no rota, bookings, stock or HR), its card says what is missing. The rest works.

## Drawings

In `docs/superpowers/plans/2026-12-27-finance-dashboards-drawings/`, with example figures that add up: general manager, operations manager, owner, finance team, cash flow. The general manager's page is also drawn for a phone. An area manager gets the owner's page for their own properties, without cash. A department head gets the general manager's page for one department.

The menu goes from ten entries to seven: Overview, Profit and loss, Budgets, Cash and bills, CAPEX, Key figures, Set-up. Monthly sales and Accounts move into Set-up and stay linked where a figure is missing. No page is lost.

## Corrections to the cash flow and purchase plan

| Mistake in the plan | Why it matters | Now |
|---|---|---|
| A bill paid after the balance was typed left the forecast, but its money was still in the balance | Cash looked too good | Later payments still count until a new balance is typed |
| Wages, rent and VAT vanished once their day passed | Same | Each new balance asks "Has this left the bank?" |
| An overspent purchase could not show early; the example contradicted the rule | Late warning | A person can type what is still to be ordered |
| Recent sales carried Christmas into January | Too hopeful | Last year's same weeks, adjusted to this year; otherwise a clear warning |
| VAT was always put before the due date | A Direct Debit is taken 3 working days **after** it [read, [GOV.UK](https://www.gov.uk/pay-vat/direct-debit)] | Each business says how it pays |
| "Free to use £62,500" ignored bills to come | Could lead to overspending | "You can spend" = lowest week, less guests' money, less the business's minimum |

Also added: always warn below £0 or the overdraft limit; tips owed to staff, due by the end of the next month [read, [GOV.UK](https://www.gov.uk/government/publications/distributing-tips-fairly-statutory-code-of-practice/code-of-practice-on-fair-and-transparent-distribution-of-tips-html-version)]; quarterly payroll tax; a saved weekly copy to show how close the forecast was; four "what if" questions; known and estimated amounts shown apart; five set-up questions first; and, when approving a purchase, budget, promised, this request, other requests and what is left.

## Not known yet

- Whether real managers understand these screens. Ask three to five: "What is the biggest problem? What will you do? How much can you spend?"
- How other products look today, the reviews of UK products, and UK job descriptions in full: sites were blocked.
- Business rates outside England.
