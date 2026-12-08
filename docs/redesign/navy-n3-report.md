# Navy redesign: Stage N3 report (Overview)

**Date:** 08/12/2026
**Branch:** `claude/mint-redesign`, commits `70d212a` to `c139701` (base `3486142`, after N2.5)
**Status:** waiting for owner approval. N4 has not started.

Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md` (the binding "Owner scope for N3" block under Task N3.2). Boards: `docs/design/reference/`. Previous stage: `docs/redesign/navy-n2-report.md`.

## 1. What changed

N3 redesigns the Overview (`/app/[orgSlug]`) to the approved master reference. A fresh agent built each task, and a separate reviewer checked it. N2.5 (your refinements after N2) was finished first; see §6.

| Task | Commits | What it did | Review |
|---|---|---|---|
| N3.1 Greeting, landscape, phone hero, Manager Assistant card | `70d212a`, `0697594` | Desktop greeting band over our own abstract landscape (sky, hills, lake; no stock image) in the board's light and dark colours. Phone: a navy hero continuing the N2 header with the date, "Operations Dashboard" and the Rooms, F&B, People and Safety tiles. Manager Assistant card with the Practice mode label, a summary from real counts and "Open Briefing". | Fix round: the phone tiles first showed figures (my instruction was wrong); now they follow your scope. Approved. |
| N3.2 Cards from real data and the grid | `6ae4c01`, `c139701` | Operational Health card ("Not calculated yet"), the Arrivals, Departures, Covers and On Shift row, Key Priorities, Today's Plan, Operational Health by Area ("Not calculated yet") and Covers Forecast, laid out at every width. Existing cards that are not on the board stay below, restyled. | Approved; one fix round (see below). Re-review approved. |

**What the reviews caught and fixed:**
- "Set up" for the hotel figures was offered when the PMS module is off. That page would have returned "not found". It now shows only when the module is on and you have PMS settings rights.
- On the Covers Forecast, a day with no forecast looked like 0 and the total quietly added up only the known days. A missing day now shows a dash and reads "No forecast"; the total says, for example, "(5 of 7 days forecast)".
- The Action Centre link now stays when the Action Centre can't be loaded.
- The Assistant card no longer offers a briefing to someone who can't open Briefings.
- Phone order now follows the board: hero, Health, Key Priorities, Assistant card.
- Loading placeholders match the real header heights, so the page doesn't jump.

**Not touched:**
- SQL, migrations or RLS
- Server actions, APIs, permissions or module checks
- Routes
- Data, including the demo data and test accounts
- Vercel and Supabase settings
- Other modules, including `/today` (deferred to N4, as you decided)

One existing read changed: the query for today's events also fetches each event's name and start time, for Today's Plan. It is still the same single request on the same table, under the same access rules.

## 2. Where each figure comes from

Every figure is real or says honestly that it is missing. None of the board's sample numbers (92%, 12, 9, 138, 8/10) is used.

| Board element | Data | Shown to |
|---|---|---|
| Operational Health ring | Nothing. Empty ring, "Not calculated yet", no %, pill, trend or link. No calculation is written. | Everyone on the Overview |
| Arrivals, Departures | Today's PMS figures. Otherwise "Not connected" (with "Set up" only when the PMS module is on and you have `pms.manage`) or "Unavailable" if the read fails | Everyone; link only with PMS access |
| Covers (forecast) | Today's forecast covers from the rota forecast, or "No data" | Everyone; figure only with rota on and `rota.manage` |
| On Shift | On now / rostered today | Everyone; figure only with rota access |
| Key Priorities | The first three open Action Centre items, each linking to its item, with the count line linking to the Action Centre | Everyone on the Overview |
| Today's Plan | Today's checks with a due time, events with covers, shift starts. "View calendar" goes to the calendar card | When any of those is visible to you |
| Health by Area | Four rows with empty tracks and "Not calculated yet". A row shows only for an area you can already see | When at least one row is visible |
| Covers Forecast | Forecast covers per day, today and the next six days, with a total | Rota on and `rota.manage` |
| Manager Assistant card | Practice mode; summary from real counts; "Open Briefing" (or the Assistant when you can't open Briefings) | When the Assistant is in your menu |

## 3. Test results

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` (Vitest) | Pass: 144 files, 1,244 tests (N2: 1,139) |
| `gates.test.ts` (who sees which card) | Unchanged and passing |
| `rm -rf .next && pnpm build` on `c139701` | Pass, 82/82 pages |
| Leak check on every commit | 0 |
| Sample-data render (agents), 1440, 1280, 1024, 768, 430, 390, 360 × light and dark | No sideways scroll; no axe violations in the new markup; new tap targets 44 px or more. Two layout bugs found and fixed this way (scene not stretching at 768/1024; Assistant card cramped at 768). |
| Live render, demo account, 1440 × 1000 and 390 × 900, light and dark | Captured before the database slowdown (§5). Layout matches the boards; see §4. |
| Live database re-check, 21:38 UTC 08/12/2026 (demo user, one call each) | `approvals_count` 99 ms, `action_centre` 437 ms (19.5 s and 21.2 s at 19:32), so the slowdown in §5 has cleared |
| Live sweep on `b6ad4e2`, demo account, 1440, 1280, 1024, 768, 430, 390, 360 × light and dark | Overview loads (200); **no sideways scroll and 0 axe violations in all 14 views**. Screenshots in the session scratchpad (`n3live/`) |
| Tap targets under 44 px at 430, 390 and 360 (both themes) | **Open finding.** Two icon-only links at 36 px, and six text links in card footers at about 20 px tall: "Open handovers", "Open allergens", "2 open issues", "No open issues", "Show more (2)", "Open the rota". They pass WCAG 2.5.8 (24 px or spaced) only where spacing allows, and miss the project's 44 px phone rule. Fix proposed for approval, not done |
| Every link on the Overview (21) | All 200; slowest 10.4 s (first load of a page after the server start) |
| N2.5 wide pages at 1920 | `/rota` main 1658 px, `/rota/planning` capped at 1280 px, `/allergens/chart` 1658 px; no sideways scroll |
| Phone bar at 360 | Five tabs: Overview, Briefing, Tasks, Approvals (11), More. The current page is marked (Briefing on `/briefings`; More on `/rota`, which sits under More) |
| e2e `dashboard`, `phase3` | **Not run.** Both specs write data (they create a workspace, invitations, a checklist, tasks and an SOP) and neither honours `E2E_READ_ONLY`, so running them would write to the live database. Needs a development database or a read-only variant |

## 4. Comparison with the approved boards

Board-size captures (desktop 1440 × 1000, phone 390 × 900) were placed beside the reference boards.

| Element | Board | Now |
|---|---|---|
| Greeting over the landscape, "Here's your operational overview for today." | yes | Match (time-of-day greeting) |
| Manager Assistant card under the greeting, "Open Briefing" | yes | Match, plus the Practice mode label and an "Ask Manager Assistant" button beside "Open Briefing" |
| Health card + Arrivals, Departures, Covers, On Shift in one row | yes | Match. Health shows "Not calculated yet" |
| Key Priorities beside Today's Plan | yes | Match. In the live capture Key Priorities showed its honest "couldn't be loaded" message because the database was timing out |
| Health by Area beside Covers Forecast | yes | Match, with empty tracks and a daily forecast |
| Phone hero: "Operations Dashboard", Rooms / F&B / People / Safety tiles | yes | Match |
| Phone order: Health, Key Priorities, Assistant card | yes | Match |

**Deviations, and why:**

| Item | Board | Now | Why |
|---|---|---|---|
| Operational Health | 92%, On track, +4% | "Not calculated yet" | Your instruction: no calculation until you approve its rules |
| Covers Forecast | hourly bars, 12:00–21:00 | daily bars for today and the next six days | The forecast is stored per day; the loaded window is seven days from today |
| Today's Plan | includes a team briefing | no briefings; checks only when they have a due time | The Overview loads no briefings; adding them needs a new query |
| Property line | "Hotel & Brasserie" | property name only | Your decision: no database change |
| Phone microphone | shown | not built | Voice is N4 (option B) |
| Phone date | beside the property | own line under the property strip | The property strip is part of the N2 shell on every page |
| Phone greeting | not shown | small line under the title | Kept from the current Overview |
| Phone Health card | overlaps the hero | sits below it | Would need a taller hero; small follow-up if you want it |
| Phone extras | – | the four figures and Today's Plan follow the Assistant card | Not on the phone board; kept so nothing is lost on phones |
| Dashboard settings button | – | kept (people with `org.manage`) | Existing feature |
| Turquoise "Needs you now" card | – | removed; its count is the Key Priorities line, the full list stays below as "Open items" | Your layout puts the Health card in its place |
| "N late" and occupancy pills on the old tiles | – | removed | Not on the board |
| Assistant card in dark | navy-teal gradient | N2.0 dark assistant surface | Keeps the Assistant style consistent across the app |
| Very wide screens | – | the landscape ends at the 1280 px column | The Overview keeps the normal column (not a data-dense page) |
| KPI icons | bare icon | icon in a tinted circle (StatTile) | Shared N1 component |

## 5. Live database incident (08/12/2026)

From about 11:00 UTC the live Supabase project slowed, and from about 15:00 even trivial queries took 10 seconds or more. Sign-in timed out and at times the database refused new connections.

- The project is on the Free plan (Nano compute: shared CPU, up to 0.5 GB memory). Supabase's docs say these instances "can burst above baseline for short periods of time. Once burst capacity is exhausted, performance returns to baseline." [S: supabase.com/docs/guides/platform/compute-and-disk]
- Statement timeouts rose from 0–3 an hour overnight to 56–118 an hour between 11:00 and 15:00, the hours of my heavy browser testing (138 pages at several widths). [V: Postgres logs]
- After 15:00, with little traffic, scheduled jobs took 12–45 s instead of about 1.6 s. That points to throttling, not to one bad query. [V: Postgres logs] That the disk or CPU burst allowance ran out is my inference; the "Disk IO % consumed" chart in the dashboard would confirm it. [A]
- No loop calls `workspace_context`. In the last 24 hours it was called 1,721 times against 1,250 for the Approvals badge, about one each per page. The 73,772 figure is a running total since 03/12/2026 04:24. [V: API logs, `pg_stat_statements`]
- The costliest functions since 03/12 are `approvals_count` (every page, average 698 ms), `action_centre` (about 2.7 s), `todays_checklists`, `dashboard_checks_week` and the report functions (about 1–1.6 s). These averages include today's throttled hours. [V]

What was agreed: wait for the allowance to recover (free); keep live checks small from now on; measure the slow functions read-only and bring any index or function change to you as a migration for approval; leave the Pro decision until then.

## 6. N2.5 (your refinements after N2)

- **Phone bar:** managers keep Briefing; frontline staff get Rota as the fourth tab when it is in their menu; never more than five tabs; Me stays in the account menu.
- **Briefing:** the tab opens Briefings, and the label always matches the page.
- **Wide screens:** rota board, range view, timesheets, allergen chart and report pages use the full width; forms such as rota planning and week plan keep the normal column (a review fix).
- **Not done, as decided:** no Me in the sidebar; no property type.
- Tests across the six permission setups pass. The live check of the wide pages and the phone tabs is part of the pending sweep in §3.

## 7. For you to decide

1. **Title capitals.** The board uses "Key Priorities", "Today's Plan", "Covers Forecast"; the design rules say sentence case ("Key priorities"). Currently the board's style. Changing is text only.
2. **"Not connected" for people without access.** Someone without PMS or rota access sees "Not connected" or "No data" even when figures exist. This follows your wording; different text such as "Not available to you" is possible.
3. **Removed pills.** The "N late" (On Shift) and urgent pills are no longer on the Overview. They could return inside the new tiles.
4. **Phone Health card overlapping the hero,** as on the board: a small follow-up.
5. **Assistant label.** The card always says "Practice mode". That is right while the Assistant stays in Practice, but would be wrong if live mode were ever switched on.

**Known minor items, deferred:** a few code comments and one e2e step name still say "Needs you now"; some now-unused helpers can be removed; the help-guide screenshots still show the old Overview and need a live run to regenerate.
