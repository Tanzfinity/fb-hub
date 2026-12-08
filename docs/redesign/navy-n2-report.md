# Navy redesign: Stage N2 report (navigation and app shell)

**Date:** 08/12/2026
**Branch:** `claude/mint-redesign`, commits `01eeb01` to `9a62e6e` (base `b18bf01`)
**Status:** waiting for owner approval. N3 has not started.

Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`. Spec: `docs/superpowers/specs/2026-12-08-navy-redesign-design.md`. Previous stage: `docs/redesign/navy-n1-report.md`.

## 1. What changed

N2 replaces the app's navigation and frame. Page contents and the Overview layout are not changed; the Overview belongs to N3.

A fresh agent built each task. A separate reviewer checked it, and then a whole-stage review was done.

| Task | Commits | What it did | Review |
|---|---|---|---|
| N2.0 Manager Assistant button | `01eeb01` | The main action stays turquoise with navy text. The Assistant button is soft mint with a turquoise icon, navy text and a small "AI" label in light mode. In dark mode it is a navy surface with a subtle turquoise border and a turquoise icon. | Approved |
| N2.1 Menu groups | `ee23508` | The menu is now data, in the approved order. **Overview**. **Groups:** Briefing, Operations, People, F&B, Rooms, Safety & Compliance. **Single pages:** Tasks, Approvals, Reports. **Footer:** Properties & departments, Settings & permissions, Help. Empty groups are hidden, and a group with one page shows as a direct link. Tested across the six permission/module setups. | Approved |
| N2.2 Sidebar, icon rail, top bar | `92c3166`, `da811df` | See "The layout at each width" below. | Fix round: Approvals sat below the fold at 1440×900. Fixed with a compact footer and scroll cues. |
| N2.3 Phone header and bottom bar | `bdc12ca`, `731b033` | Navy phone header with logo, search, notifications and the account menu (Me is in that menu). Five-tab bottom bar: Overview, Briefing, Tasks, Approvals, More. | Fix round: the account menu could sit behind the bar on short phones. Fixed: the menu now always ends above the bar. |
| N2.4 More, Search, Notifications, Me | `033867d` | More lists every page under its group heading, with a "Find a page" filter. Search, Notifications and Me were restyled to the list style. | Approved |
| Stage review fixes | `a6b91a3`, `9a62e6e` | See "What the stage review fixed" below. | Approved on re-review |
| Docs | `d5ac5e2` | CLAUDE.md: the safe e2e command (your approval, see §5). | – |

**The layout at each width (N2.2):**
- **1280 px and wider:** a 262 px navy sidebar with "Taventra Hub" branding. Groups expand and collapse. The active item is turquoise with navy text. The menu scrolls on its own, while Properties, Settings, Help and your name and role stay pinned at the bottom.
- **768–1279 px:** a 72 px icon rail. Each group opens as a fly-out.
- **All widths from 768 px:** an 80 px top bar with the date, a search button, notifications and the account menu.

**What the stage review fixed:**
- **Help guides and UAT scripts** now use the new menu names.
- **Phone-only offsets** now end at 768 px: the rota save bar, the rota grid height and the toasts. Before this fix they sat under the top bar on tablets.
- **Header height:** a single `--app-header-h` value (64 px on phones, 80 px from 768 px). The checklist and audit progress bars now stick just below the header instead of 16 px underneath it.
- **Search:** the jump box and the More filter now find the same pages.
- **Docs:** the old "App layout (Stage 2)" section of DESIGN_SYSTEM.md is marked as superseded.

**Size:** 68 files, +3,447 / −1,277 lines.

**Not touched:**
- SQL, migrations or RLS
- Server actions or APIs
- Permissions or module checks
- Routes
- Data, including the demo data and test accounts
- Integrations and Vercel/Supabase settings
- The Overview layout
- The public website

The menu only shows pages the existing permission and module checks already allow. It adds no new access rules.

## 2. Comparison with the approved boards

Side-by-side images were captured at the board sizes (desktop 1440 × 1000, phone 390 × 900) in light and dark:
- the full Overview board next to the build;
- a close-up of the sidebar;
- a close-up of the phone header and bottom bar.

| Element | Board | Now |
|---|---|---|
| Sidebar colour, width, turquoise active pill with navy text | navy, ~262 px | Match |
| Branding | "Taventra" wordmark | "Taventra Hub" with the existing logo mark (logo kept, your decision) |
| Menu order | Overview, Briefing, Operations, People, F&B, Rooms, Safety & Compliance, Tasks, Approvals, Reports, Settings | Same order. Rooms shows as **Maintenance**, a direct link, because that group has one page (requirement 3). Briefing is a group (Today, Briefings, Manager Assistant) where the board shows a single link. |
| Approvals count | red pill | Match |
| Settings and profile at the bottom | Settings in the list, person card at the foot | Properties & departments, Settings & permissions and Help sit in a pinned footer above the person block, so they are always reachable (requirement 4) |
| Phone header | navy, logo, bell, profile | Match, plus a search button. The property picker sits on a navy strip below the header. |
| Phone bottom bar | Overview, Briefing, Approvals, Tasks, More | Overview, Briefing, Tasks, Approvals, More (spec §4 order). The selected tab is turquoise. |
| Property line "Hotel & Brasserie", date in the phone header, "Operations Dashboard" title, quick tiles, health ring, KPI row | board | **Not yet: N3** (Overview layout) |

## 3. Test results

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` (Vitest) | Pass: 136 files, 1,139 tests (N1: 1,045) |
| Navigation tests across the six setups: (a) owner with everything on, (b) frontline staff with a few modules, (c) events on without events permission, (d) Time & attendance without rota, (e) one module only, (f) core only | 64/64 pass. See the list below this table. |
| `rm -rf .next && pnpm build` on the final commit | Pass |
| Vercel Preview builds (branch only, not production) | READY for all 10 commits from `b18bf01` to `9a62e6e`. Target is Preview; nothing was promoted. |
| **138 routes**, demo account, live database read-only, 440 views (1440 and 390 light, plus dark for representative routes) | Same HTTP status as N1 on all 138 routes. The same 7 admin, suspended and clock-code pages return 404 for a non-admin, as before. |
| Page structure compared with N1 | Every page has one more navigation landmark (the new menu). Other differences: the time-of-day greeting; the new "Find a page" box on More; Approvals shows one fewer waiting item (live demo data). |
| Five widths (1280, 1024, 768, 430, 360) × light and dark, 16 pages, final build | 160 views, 0 problems. See the list below this table. |
| Sideways scroll (1440/390 capture) | Same as N0/N1: only the three known pages (clock-in +34 px, rota planning +114 px, settings/locations +115 px). No new page scrolls. |
| axe (WCAG 2.2 AA) | 0 new violations. The two known pre-existing ones remain: the rota print view in dark, and the public landing page. |
| Header heights | 64 px from 360 to 767 px; 80 px from 768 to 1440 px |
| Sticky progress bar (checklist run) at 360, 390, 768, 1024, 1280 | Sits exactly under the header at every width (64/64, 80/80) |
| Audit run progress bar | Not measured in the browser. The demo's only audit in progress was started by another person, so the demo account sees the read-only view. Starting a new audit would change demo data. It uses the same `sticky top-(--app-header-h)` class as the checklist bar. |
| Rota grid at 768/1024/1280 | No sideways scroll; the grid height fits under the header |
| Jump box vs More filter | Same pages at 1280 and 1024: "rooms" → Maintenance; "maintenance" → Maintenance; "safety" → Food safety, Audits |
| e2e (read-only, demo account) | See the list below this table. |

What the navigation tests check in each of the six setups:
- every page reachable before N2 is still in the menu;
- exactly one item is lit for each page, including sub-pages;
- empty groups are hidden;
- a group with one page is shown as a direct link;
- the More page and the phone tabs list the right pages.

What the five-width sweep checked on each view:
- there is no sideways scroll;
- axe finds 0 violations;
- exactly one navigation is shown (sidebar from 1280, rail from 768 to 1279, bottom bar below 768), and the phone header appears only below 768;
- every page returns 200.

e2e results (read-only, demo account):
- `design-reference` and `shared-pieces` on the N2.3 build: 17 passed, 1 skipped. These include the account-menu checks at 360×640 and 375×667.
- The new More tests: 2/2.
- A final run on the last commit is described in the cover note.

**Pages the menu leaves out but the app links to:** /me, /notifications, /search and /more are reached from the header and the bar. This is unchanged from before N2.

## 4. Deviations from the boards and the spec, and why

| Item | Board | Now | Why |
|---|---|---|---|
| Rooms | group | Maintenance, a direct link | Requirement 3: a group with one page becomes a direct link |
| Briefing | link | group (Today, Briefings, Manager Assistant) | Spec §4 menu. On phones, the Briefing tab opens the first page you can see (Today for managers). |
| Bottom bar order | Approvals before Tasks | Tasks before Approvals | Spec §4 sets this order; only the board image differs. Swapping them is a one-line change. |
| Tasks tab | – | Shows "Action Centre" when the Tasks module is off | So the tab never leads to a page you cannot open |
| Label "Rota & leave" | – | "Rota" | Matches the boards. Leave is still on the Rota page. |
| Property type ("Hotel & Brasserie") | shown | not shown | The app does not store a property type. Adding one needs a data change, which N2 does not allow. |
| Phone header | bell, profile | search, bell, account menu (with Me) | Search was in the old header and must stay reachable |

## 5. Remaining issues and owner decisions

**For you to decide:**
1. **Frontline staff need two taps to reach Rota or Me.** On phones, Rota is under More and Me is in the account menu. Should one of them get a tab, for example in place of Briefing for frontline staff?
2. **The manager Briefing tab lands on Today.** It could open Briefings instead.
3. **The main column is capped at 1280 px from 768 px wide.** On very wide screens (over ~1540 px) the rota has empty space either side. The rota could be allowed to go full width.
4. **There is no Me link in the desktop menu.** It is in the account menu, as before N2. It could be added to the sidebar footer.
5. **Property type** ("Hotel & Brasserie" on the board) would need a new field. That is a schema change, so it needs your approval.

**Incident (already reported to you).** While testing N2, I ran the e2e suite with a command that ran all 63 specs against the demo account instead of the two I meant.
- Read-only mode skipped the 23 tests that write data.
- Four specs failed at their first step, before writing anything.
- A database check afterwards found no new businesses and nothing written.
- With your approval, CLAUDE.md now documents the safe command (`d5ac5e2`).

**Known minor items, deferred (none affect access or data):**
- The rail tooltip may be announced twice by some screen readers.
- Focus can land under the sticky header or bar when tabbing on long pages. Fixing it needs `scroll-padding` (WCAG 2.4.11). This was already the case before N2 and is now easier to fix.
- The account menu on very short landscape phones (under ~360 px tall) keeps at least 120 px of height.
- Small code tidy-ups:
  - an unused help message;
  - repeated list-row and title classes;
  - unused `--frame` tokens;
  - old labels in one test file's fixtures.
- Help on the More page now opens in a new tab, like Help in the sidebar.

**For N3:** the Overview layout. That means the greeting picture, the property line, the quick tiles, Operational Health ("Not calculated yet"), the KPI row, priorities, the plan and the covers chart.

**Known from N0, unchanged:**
- sideways scroll on three rota and settings pages at 390 px;
- the rota print view in dark;
- the e2e specs that need a test business or platform-admin rights on the test database (not granted, as you instructed).

## 6. Existing functionality

- All 138 routes return the same status as before, with the same headings (apart from the time-of-day greeting).
- Permissions and module access are unchanged. The menu is built from the same `has_permission` and module checks, and the six-setup tests prove every previously reachable page is still in the menu.
- No server code, SQL, data or settings changed. No platform-admin rights were granted and no test account was changed.
- The approvals count, notifications count, search, account menu, sign-out, property picker and demo banner all work as before. They have only moved and been restyled.
