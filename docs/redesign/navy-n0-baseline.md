# Navy redesign: Stage N0 baseline (08/12/2026)

The "before" record for the navy redesign (plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`, design: `docs/superpowers/specs/2026-12-08-navy-redesign-design.md`). Nothing in the product was changed: this stage adds only a document and three scripts under `scripts/visual/`. It replaces the mint-era baseline of 07/12 (`stage-0-baseline.md`) as the comparison set for the navy stages.

## 1. Checkpoint

| Item | Value |
|---|---|
| Branch | `claude/mint-redesign` |
| Starting commit | `6101156` (the four approved navy boards and the owner's logo concept saved as references) |
| Rollback tag | `pre-navy-redesign` at `a2f92f4` (navy design, plan and health-score proposal) exists locally. The remote refuses tag pushes (same limit as the mint tag), so the commits on GitHub are the rollback point. |
| Reference boards | `docs/design/reference/{desktop-light,desktop-dark,phone-light,phone-dark}.png`, with `README.md` and the source boards in `boards/`. Not modified in this stage. |
| Build under test | `rm -rf .next && pnpm build` on `6101156` (48 s, 0 warnings), then `pnpm start` on port 3000. The build reads the normal local environment (the live London database). |

## 2. Method

- **Account.** The Oakmere demo owner, signed in once; the password is read at run time from a file named in `DEMO_PW_FILE` and is never printed or stored in the repository.
- **One page at a time.** Each route is loaded once, then the same page is switched to dark and resized to 390 px in place (no reloads), with a 3 s pause between routes. The live database is small and four parallel tabs overloaded it on 07/12.
- **Read-only.** Navigation only. No form was submitted and no button that writes was pressed.
- **Per route.** HTTP status, final URL, page title (h1), sideways scroll at 1440 and 390 px, axe-core 4.10.3 (WCAG 2.0/2.1/2.2 A and AA tags), console errors, a count of tables, forms, fields, buttons and charts inside `main`, load time, and full-page PNG screenshots at deviceScaleFactor 1.
- **Views.** All 138 routes in light at 1440 and 390 px. 82 representative routes (every layout family in every stage, plus the shell pages) also in dark at both widths. Total 440 screenshots.
- **Where the files are.** Outside the repository, in the session scratchpad: `/tmp/claude-0/-home-user-fb-hub/78ae80e8-e209-59a5-a479-302816054071/scratchpad/visual/n0/` (images named `<id>-<width>-<theme>.png`, and `check.json`), contact sheets `.../scratchpad/n0/contact-desktop.jpg` and `contact-phone.jpg` (light, one thumbnail per route in the table order of the capture), the routes list `.../scratchpad/n0/routes.json`, and the measured styles `.../scratchpad/n0/look.json`. The ids in the route table below are the table numbers; the image ids are those of `routes.json`.
- **Scripts (committed).** `scripts/visual/capture.mjs` (the capture), `scripts/visual/side-by-side.mjs <reference> <actual> <out>` (reference and capture next to each other with labels; tried once on `desktop-light.png` against the Overview capture and the result checked by eye), `scripts/visual/look-probe.mjs` (the computed-style measurements in section 5).

## 3. Route inventory

138 `page.tsx` files under `src/app`. Checked against the plan's inventory table: every route appears there exactly once, with a stage, and the plan lists nothing that does not exist. **No difference.**

| Stage | Routes |
|---|---|
| N2 Shell | 4 |
| N3 Overview | 2 |
| N4 Briefing and Assistant | 10 |
| N5 Tasks, approvals, actions, issues | 7 |
| N6 Safety and daily operations | 29 |
| N7a People and time | 21 |
| N7b Rooms, stock, events | 27 |
| N8 Reports and settings | 11 |
| N8 Standalone (sign-in, account, admin, kiosk, onboarding, `/app`) | 19 |
| Out of scope (public site, kept navy) | 8 |
| **Total** | **138** |

Layout families (plan): O Overview, L list, D detail, F form or editor, B board or grid, P print or poster, S settings, A standalone, X public site.

## 4. Findings in the application as it is now

None of these is caused by the redesign. They are recorded so they are not blamed on it later. 121 of 138 routes had no finding at all.

| Finding | Where | Handling |
|---|---|---|
| Sideways scroll at 390 px | `/rota/clocking` (+34 px), `/rota/planning` (+114 px, light and dark), `/settings/locations` (+115 px) | Fix in their stages (N7a, N8): the plan requires no sideways scroll at 360 to 430 px. Same three pages as on 07/12. |
| axe colour contrast, dark mode only | `/rota/print` (97 elements at 1440, 1 at 390). Clean in light. | The print page is meant to stay light in both themes (family P). Check in N7a. |
| axe colour contrast | `/` (public landing): 3 elements in light, 2 in dark at 1440 | Public site is out of scope. Same page as on 07/12 (it was measured mid-fade then; the landing e2e measures after the reveal and passes). |
| "Page not found" by design | `/admin`, `/admin/access`, `/admin/businesses`, `/admin/businesses/[id]`, `/admin/plans` (the demo account is not a platform admin); `/clock/[code]` and `/suspended/[slug]` (no valid sample code or suspended business). HTTP 404 and one console error each (the browser logs the 404). | Expected. Before and after images of the admin pages need a platform-admin account (owner). |
| "Page not found" with HTTP 200 | `/rota/clocking/poster` (the demo location does not use QR clocking) | Expected. A poster needs a location with clocking switched on. |
| Redirects by design | `/sops/[docId]/edit` to the SOP (published version), `/account/terms` to the workspace (terms already accepted), `/verify` to `/account/security`, `/app` to the workspace | Expected. |
| No other axe violations, console errors or navigation failures | The 7 routes with console errors are the 7 not-found pages above | – |

Load times, one page at a time: median 2.1 s, 90 % under 3.3 s. Slowest: `/rota/me` 23 s, `/account/terms` 15 s (it redirects to the Overview), Overview 13 s (cold first loads; the database is small, see the 07/12 report, section 5).

## 5. Current look (measured with computed styles on the Overview and Settings, 1440 and 390 px)

All values are read from the running app (`scripts/visual/look-probe.mjs`, raw output `look.json`), not guessed. Where a value is a design token, the token is named.

| Part | Now |
|---|---|
| **Font** | Plus Jakarta Sans for everything (body, headings, buttons, fields); fallback `ui-sans-serif, system-ui`. Body 16 px. Page title (h1) 30 px weight 600 on desktop, 26 px on phones. Card titles 14 px weight 800. Hero figure 52 px (40 px on phones) weight 600. Table headings 12 px weight 700. Buttons 13 px weight 700. Fields 15 px on desktop (13 px measured on the phone Overview search field; the 16 px phone-input rule is a navy-stage requirement). |
| **Page ground** | A mint gradient, `--ground`: `linear-gradient(135deg, #c9f3e7 0%, #e4f8ef 45%, #f5f8dc 100%)` over `#eef6f3` in light; `linear-gradient(135deg, #071a17 0%, #0b201c 45%, #191f10 100%)` over `#081214` in dark. Text `#15212f` (light), `#e7f1ef` (dark). |
| **Floating panel (desktop)** | The app sits in a rounded panel centred on the ground: 1320 px wide, radius 32 px, background `#f6faf8` (light) or `#0d1a18` (dark), large soft shadow (`0 30px 80px` at 12 % green-tinted in light, 50 % black in dark). Only from the lg breakpoint; on phones the panel is gone and the page fills the screen. |
| **Top bar and pill tabs** | There is no sidebar. A 80 px header (64 px on phones) holds the logo mark (32 px), the section tabs and the search, alerts and account buttons. The tabs are pills (fully rounded, 40 px high, 14 px): idle weight 500 in the text colour; current tab weight 700 on turquoise `#2fd9bd` with dark teal text (`#05302a` light, `#04231e` dark). Tabs with children open a floating menu: white, radius 24 px, 240 px wide, soft shadow. On phones the header is white (light) or `#15262b` (dark), and a bottom bar carries the main five sections. |
| **Turquoise hero cards** | One hero card per page (`bg-hero`, token `--hero` `#2fd9bd`, text `#05302a`/`#04231e`), radius 22 px, with a notch and a round arrow button at the top right; same turquoise in light and dark. The Overview "Needs you now" card is this card. Turquoise is also the current tab, the accent banner and the "Ask Manager Assistant" button. |
| **Cards** | White (`#ffffff`) in light, `#15262b` in dark; radius 24 px on desktop (`--radius-lg`), 20 px on phones; soft two-layer shadow in light (`0 1px 2px` + `0 10px 30px`, green-tinted at 4 % and 6 %), dark shadow `0 12px 30px -14px` at 70 % in dark. Other radii: fields 12 px (`--radius-sm`), lists, tables and alerts 16 px (`--radius-md`), dialogs 20 px, buttons and chips fully round (pills, `--radius-button` 999 px). |
| **Buttons** | Pills; primary is navy-ink `#15212f` with white text in light, `#e7f1ef` with `#081214` text in dark; 36 px high on desktop, 44 px on phones. |
| **Tables** | Heading row on `#f3f8f6` (light) or `#1b2e33` (dark), radius 16 px at the row ends, muted heading text `#5a6778` / `#a9babc`. |
| **Brand colours in tokens** | `--primary` `#0a7266` (teal), `--accent` and `--hero` `#2fd9bd`. No navy anywhere in the signed-in app today. |

The measurements describe the signed-in application. The public site, which stays navy, was not measured.

Note on the probe: the hero selector picked up the first element with the hero background in `main`. On the Overview that is the "Ask Manager Assistant" pill (40 px high), so the 22 px radius of the hero card itself is taken from `src/components/ui/hero-card.tsx` and not from a computed style. The colour, text colour and figure sizes above agree with the measured values.

## 6. Side-by-side check of the tool

`scripts/visual/side-by-side.mjs` was run on `docs/design/reference/desktop-light.png` and the Overview 1440 light capture, and the result was checked by eye. The current Overview and the approved board differ in every way the plan lists (navy sidebar and icon rail instead of the top pills, greeting card with illustration, health ring, four tiles, different cards), which is what the later stages change.

## 7. Route table

Columns: stage that redesigns the route; layout family; screenshots taken ("4 views" = light and dark at 1440 and 390 px; otherwise light at both widths); page title at 1440 px light; structure counted inside `main` at 1440 px (tables, forms, fields, buttons, charts); time to load; findings. Routes with a `[...]` segment use a sample record from the Oakmere demo; `/kiosk`, `/invite` and `/clock` use sample tokens that do not exist, so their pages show the empty or not-found state.

| # | Route | Stage | Family | Screenshots | Page title (h1) | Structure (1440 light) | Load | Result |
|---|---|---|---|---|---|---|---|---|
| 001 | `[orgSlug]/me` | N2 | D | 4 views | Alex Taylor | 0 tbl, 2 form, 3 fld, 5 btn, 0 chart | 2 s | OK |
| 002 | `[orgSlug]/more` | N2 | L | 4 views | More | 0 tbl, 1 form, 0 fld, 4 btn, 0 chart | 2 s | OK |
| 003 | `[orgSlug]/notifications` | N2 | L | 4 views | Notifications | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 004 | `[orgSlug]/search` | N2 | L | 4 views | Search | 0 tbl, 1 form, 1 fld, 0 btn, 0 chart | 2 s | OK |
| 005 | `[orgSlug]/` | N3 | O | 4 views | Good morning, Alex. | 4 tbl, 0 form, 2 fld, 39 btn, 4 chart | 13 s | OK |
| 006 | `[orgSlug]/today` | N3 | O | 4 views | Today at Oakmere Brasserie | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 3 s | OK |
| 007 | `[orgSlug]/assistant` | N4 | D | 4 views | Ask about SOPs | 0 tbl, 1 form, 2 fld, 4 btn, 0 chart | 2 s | OK |
| 008 | `[orgSlug]/assistant/copilot` | N4 | D | 4 views | Manager Copilot | 0 tbl, 1 form, 2 fld, 5 btn, 0 chart | 2 s | OK |
| 009 | `[orgSlug]/assistant/log` | N4 | L | light, desktop + phone | Assistant log | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 010 | `[orgSlug]/assistant/settings` | N4 | S | 4 views | Assistant settings | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 2 s | OK |
| 011 | `[orgSlug]/briefings` | N4 | L | 4 views | Daily briefings | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 012 | `[orgSlug]/briefings/[briefingId]` | N4 | D | 4 views | Today: wedding show-round and 140 covers tonight | 0 tbl, 2 form, 4 fld, 2 btn, 0 chart | 2 s | OK |
| 013 | `[orgSlug]/briefings/new` | N4 | F | light, desktop + phone | Publish a briefing | 0 tbl, 1 form, 7 fld, 1 btn, 0 chart | 2 s | OK |
| 014 | `[orgSlug]/handovers` | N4 | L | 4 views | Shift handovers | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 015 | `[orgSlug]/handovers/[handoverId]` | N4 | D | 4 views | Night | 0 tbl, 7 form, 17 fld, 7 btn, 0 chart | 2 s | OK |
| 016 | `[orgSlug]/handovers/new` | N4 | F | 4 views | Write handover | 0 tbl, 1 form, 10 fld, 11 btn, 0 chart | 2 s | OK |
| 017 | `[orgSlug]/actions` | N5 | L | 4 views | Action Centre | 0 tbl, 3 form, 10 fld, 3 btn, 0 chart | 5 s | OK |
| 018 | `[orgSlug]/approvals` | N5 | L | 4 views | Approvals | 0 tbl, 14 form, 37 fld, 20 btn, 0 chart | 4 s | OK |
| 019 | `[orgSlug]/issues` | N5 | L | 4 views | Issues and incidents | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 020 | `[orgSlug]/issues/[issueId]` | N5 | D | 4 views | Guest found a small piece of plastic in a salad | 0 tbl, 1 form, 6 fld, 1 btn, 0 chart | 2 s | OK |
| 021 | `[orgSlug]/issues/new` | N5 | F | 4 views | Report an issue | 0 tbl, 1 form, 18 fld, 1 btn, 0 chart | 2 s | OK |
| 022 | `[orgSlug]/tasks` | N5 | L | 4 views | Tasks | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 2 s | OK |
| 023 | `[orgSlug]/tasks/[taskId]` | N5 | D | 4 views | Fix the leaking tap in room 214 | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 2 s | OK |
| 024 | `[orgSlug]/allergens` | N6 | L | 4 views | Allergens | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 3 s | OK |
| 025 | `[orgSlug]/allergens/chart` | N6 | P | 4 views | Allergen chart | 1 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 026 | `[orgSlug]/allergens/dishes` | N6 | L | light, desktop + phone | Dishes | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 2 s | OK |
| 027 | `[orgSlug]/allergens/dishes/[recipeId]` | N6 | D | 4 views | Apple and almond crumble | 1 tbl, 10 form, 44 fld, 10 btn, 0 chart | 3 s | OK |
| 028 | `[orgSlug]/allergens/ingredients` | N6 | L | light, desktop + phone | Ingredients | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 2 s | OK |
| 029 | `[orgSlug]/allergens/ingredients/[ingredientId]` | N6 | D | light, desktop + phone | Beef sirloin | 0 tbl, 3 form, 96 fld, 3 btn, 0 chart | 2 s | OK |
| 030 | `[orgSlug]/allergens/suppliers` | N6 | L | light, desktop + phone | Suppliers | 0 tbl, 5 form, 12 fld, 5 btn, 0 chart | 2 s | OK |
| 031 | `[orgSlug]/audits` | N6 | L | 4 views | Audits | 0 tbl, 3 form, 12 fld, 3 btn, 0 chart | 3 s | OK |
| 032 | `[orgSlug]/audits/actions` | N6 | L | light, desktop + phone | Audit actions | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 033 | `[orgSlug]/audits/actions/[actionId]` | N6 | D | light, desktop + phone | The age-check policy (for example Challenge 25) is on display and refusals are r | 0 tbl, 3 form, 14 fld, 3 btn, 0 chart | 3 s | OK |
| 034 | `[orgSlug]/audits/runs/[runId]` | N6 | F | 4 views | Front-of-house walk-round | 0 tbl, 1 form, 2 fld, 1 btn, 0 chart | 2 s | OK |
| 035 | `[orgSlug]/audits/templates` | N6 | L | light, desktop + phone | Audit templates | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 036 | `[orgSlug]/audits/templates/[templateId]` | N6 | F | 4 views | Bar and cellar check | 0 tbl, 2 form, 63 fld, 30 btn, 0 chart | 2 s | OK |
| 037 | `[orgSlug]/audits/templates/new` | N6 | F | 4 views | New template | 0 tbl, 1 form, 12 fld, 5 btn, 0 chart | 2 s | OK |
| 038 | `[orgSlug]/checklists` | N6 | L | 4 views | Today's checklists | 0 tbl, 1 form, 3 fld, 1 btn, 0 chart | 2 s | OK |
| 039 | `[orgSlug]/checklists/history` | N6 | L | light, desktop + phone | History | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 040 | `[orgSlug]/checklists/runs/[runId]` | N6 | F | 4 views | Kitchen opening checks | 0 tbl, 4 form, 10 fld, 7 btn, 0 chart | 2 s | OK |
| 041 | `[orgSlug]/checklists/templates` | N6 | L | light, desktop + phone | Checklist templates | 0 tbl, 8 form, 16 fld, 8 btn, 0 chart | 2 s | OK |
| 042 | `[orgSlug]/checklists/templates/[templateId]` | N6 | F | 4 views | Bar closing checks | 0 tbl, 1 form, 28 fld, 18 btn, 0 chart | 2 s | OK |
| 043 | `[orgSlug]/checklists/templates/new` | N6 | F | 4 views | New checklist | 0 tbl, 1 form, 16 fld, 9 btn, 0 chart | 2 s | OK |
| 044 | `[orgSlug]/food-safety` | N6 | O | 4 views | Temperatures | 1 tbl, 4 form, 4 fld, 4 btn, 0 chart | 2 s | OK |
| 045 | `[orgSlug]/food-safety/cleaning` | N6 | L | 4 views | Cleaning | 0 tbl, 12 form, 27 fld, 12 btn, 0 chart | 2 s | OK |
| 046 | `[orgSlug]/food-safety/deliveries` | N6 | L | light, desktop + phone | Deliveries | 0 tbl, 1 form, 18 fld, 1 btn, 0 chart | 2 s | OK |
| 047 | `[orgSlug]/food-safety/equipment` | N6 | L | light, desktop + phone | Equipment | 0 tbl, 9 form, 38 fld, 9 btn, 0 chart | 2 s | OK |
| 048 | `[orgSlug]/food-safety/records` | N6 | L | 4 views | Records for an inspection | 3 tbl, 2 form, 4 fld, 3 btn, 0 chart | 2 s | OK |
| 049 | `[orgSlug]/sops` | N6 | L | 4 views | Procedures | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 050 | `[orgSlug]/sops/[docId]` | N6 | D | 4 views | Accepting deliveries | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 2 s | OK |
| 051 | `[orgSlug]/sops/[docId]/edit` | N6 | F | light, desktop + phone | Accepting deliveries | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 3 s | redirects to `/app/oakmere-demo/sops/…` |
| 052 | `[orgSlug]/sops/new` | N6 | F | 4 views | New procedure | 0 tbl, 1 form, 19 fld, 1 btn, 0 chart | 2 s | OK |
| 053 | `[orgSlug]/clock` | N7a | D | 4 views | Clock in & out | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 054 | `[orgSlug]/rota` | N7a | B | 4 views | Rota | 1 tbl, 4 form, 29 fld, 234 btn, 0 chart | 7 s | OK |
| 055 | `[orgSlug]/rota/clocking` | N7a | L | light, desktop + phone | Clocking set-up | 0 tbl, 1 form, 9 fld, 2 btn, 0 chart | 2 s | sideways scroll 390-light +34px |
| 056 | `[orgSlug]/rota/clocking/poster` | N7a | P | 4 views | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | shows "Page not found" (by design) |
| 057 | `[orgSlug]/rota/history` | N7a | L | light, desktop + phone | Rota history | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 7 s | OK |
| 058 | `[orgSlug]/rota/leave` | N7a | L | 4 views | Leave and absence | 0 tbl, 45 form, 216 fld, 45 btn, 0 chart | 3 s | OK |
| 059 | `[orgSlug]/rota/me` | N7a | L | 4 views | My shifts | 0 tbl, 3 form, 16 fld, 3 btn, 0 chart | 23 s | OK |
| 060 | `[orgSlug]/rota/people` | N7a | L | light, desktop + phone | Working Time settings | 0 tbl, 39 form, 246 fld, 39 btn, 0 chart | 9 s | OK |
| 061 | `[orgSlug]/rota/planning` | N7a | B | 4 views | Staffing levels and settings | 0 tbl, 82 form, 421 fld, 82 btn, 0 chart | 6 s | sideways scroll 390-light +114px, 390-dark +114px |
| 062 | `[orgSlug]/rota/print` | N7a | P | 4 views | Print the rota | 1 tbl, 1 form, 9 fld, 2 btn, 0 chart | 3 s | axe color-contrast (1440-dark, 390-dark) |
| 063 | `[orgSlug]/rota/range` | N7a | B | 4 views | Two weeks: 07/12/2026 – 20/12/2026 | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 064 | `[orgSlug]/rota/shifts/[shiftId]` | N7a | D | light, desktop + phone | Edit shift | 0 tbl, 2 form, 16 fld, 2 btn, 0 chart | 2 s | OK |
| 065 | `[orgSlug]/rota/timesheets` | N7a | L | 4 views | Timesheets | 0 tbl, 11 form, 34 fld, 11 btn, 0 chart | 2 s | OK |
| 066 | `[orgSlug]/rota/week-plan` | N7a | B | light, desktop + phone | Week plan | 1 tbl, 2 form, 31 fld, 2 btn, 0 chart | 2 s | OK |
| 067 | `[orgSlug]/staff` | N7a | L | 4 views | Team | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 068 | `[orgSlug]/staff/[membershipId]` | N7a | D | 4 views | Alice Collins | 0 tbl, 17 form, 71 fld, 17 btn, 0 chart | 3 s | OK |
| 069 | `[orgSlug]/staff/hr-log` | N7a | L | light, desktop + phone | HR access log | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 070 | `[orgSlug]/staff/onboarding` | N7a | L | light, desktop + phone | Onboarding steps | 0 tbl, 8 form, 15 fld, 8 btn, 0 chart | 2 s | OK |
| 071 | `[orgSlug]/staff/pay` | N7a | L | 4 views | Pay & payroll | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 072 | `[orgSlug]/staff/reports` | N7a | L | light, desktop + phone | Workforce reports | 2 tbl, 1 form, 2 fld, 1 btn, 0 chart | 4 s | OK |
| 073 | `[orgSlug]/staff/skills` | N7a | B | 4 views | Skills matrix | 1 tbl, 1 form, 2 fld, 1 btn, 0 chart | 2 s | OK |
| 074 | `[orgSlug]/events` | N7b | B | 4 views | Events | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 075 | `[orgSlug]/events/[eventId]` | N7b | D | light, desktop + phone | Patel family celebration | 0 tbl, 9 form, 47 fld, 9 btn, 0 chart | 2 s | OK |
| 076 | `[orgSlug]/events/[eventId]/edit` | N7b | F | 4 views | Edit booking | 0 tbl, 1 form, 27 fld, 1 btn, 0 chart | 2 s | OK |
| 077 | `[orgSlug]/events/[eventId]/sheet` | N7b | P | 4 views | Function sheet | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 078 | `[orgSlug]/events/[eventId]/sheet/edit` | N7b | F | light, desktop + phone | Edit function sheet | 0 tbl, 2 form, 83 fld, 24 btn, 0 chart | 2 s | OK |
| 079 | `[orgSlug]/events/new` | N7b | F | light, desktop + phone | New booking | 0 tbl, 1 form, 28 fld, 1 btn, 0 chart | 2 s | OK |
| 080 | `[orgSlug]/events/rooms` | N7b | L | 4 views | Rooms | 0 tbl, 3 form, 15 fld, 3 btn, 0 chart | 2 s | OK |
| 081 | `[orgSlug]/events/settings` | N7b | S | 4 views | Event settings | 0 tbl, 23 form, 65 fld, 23 btn, 0 chart | 2 s | OK |
| 082 | `[orgSlug]/events/settings/templates/[templateId]` | N7b | F | light, desktop + phone | Edit template | 0 tbl, 1 form, 34 fld, 14 btn, 0 chart | 2 s | OK |
| 083 | `[orgSlug]/events/tasks` | N7b | L | light, desktop + phone | My event tasks | 0 tbl, 1 form, 3 fld, 1 btn, 0 chart | 2 s | OK |
| 084 | `[orgSlug]/maintenance` | N7b | L | 4 views | Maintenance | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 085 | `[orgSlug]/maintenance/[jobId]` | N7b | D | 4 views | Ice machine leaking onto the floor | 0 tbl, 3 form, 14 fld, 3 btn, 0 chart | 2 s | OK |
| 086 | `[orgSlug]/maintenance/equipment` | N7b | L | 4 views | Equipment | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 087 | `[orgSlug]/maintenance/equipment/[assetId]` | N7b | D | light, desktop + phone | Bain-marie | 0 tbl, 2 form, 20 fld, 2 btn, 0 chart | 2 s | OK |
| 088 | `[orgSlug]/maintenance/equipment/new` | N7b | F | light, desktop + phone | Add equipment | 0 tbl, 1 form, 16 fld, 1 btn, 0 chart | 2 s | OK |
| 089 | `[orgSlug]/maintenance/new` | N7b | F | 4 views | Report a fault | 0 tbl, 1 form, 16 fld, 1 btn, 0 chart | 2 s | OK |
| 090 | `[orgSlug]/stock` | N7b | L | 4 views | Stock | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 091 | `[orgSlug]/stock/deliveries` | N7b | L | light, desktop + phone | Deliveries | 0 tbl, 1 form, 5 fld, 2 btn, 0 chart | 3 s | OK |
| 092 | `[orgSlug]/stock/items/[itemId]` | N7b | D | light, desktop + phone | Brioche buns | 0 tbl, 3 form, 21 fld, 3 btn, 0 chart | 2 s | OK |
| 093 | `[orgSlug]/stock/items/new` | N7b | F | 4 views | New item | 0 tbl, 1 form, 12 fld, 1 btn, 0 chart | 2 s | OK |
| 094 | `[orgSlug]/stock/order` | N7b | F | 4 views | Order list | 2 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 095 | `[orgSlug]/stock/stocktakes` | N7b | L | light, desktop + phone | Stocktakes | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 2 s | OK |
| 096 | `[orgSlug]/stock/stocktakes/[stocktakeId]` | N7b | F | 4 views | Stocktake: Alcohol | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 097 | `[orgSlug]/stock/suppliers` | N7b | L | 4 views | Suppliers | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 098 | `[orgSlug]/stock/suppliers/[supplierId]` | N7b | D | light, desktop + phone | CleanLine Supplies | 0 tbl, 2 form, 12 fld, 2 btn, 0 chart | 2 s | OK |
| 099 | `[orgSlug]/stock/suppliers/new` | N7b | F | light, desktop + phone | New supplier | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 2 s | OK |
| 100 | `[orgSlug]/stock/waste` | N7b | F | light, desktop + phone | Waste | 0 tbl, 1 form, 6 fld, 1 btn, 0 chart | 2 s | OK |
| 101 | `[orgSlug]/reports` | N8 | L | 4 views | Reports | 5 tbl, 1 form, 3 fld, 1 btn, 0 chart | 8 s | OK |
| 102 | `[orgSlug]/settings` | N8 | S | 4 views | Settings | 0 tbl, 3 form, 22 fld, 3 btn, 0 chart | 2 s | OK |
| 103 | `[orgSlug]/settings/integrations` | N8 | S | 4 views | Settings | 0 tbl, 4 form, 12 fld, 8 btn, 0 chart | 2 s | OK |
| 104 | `[orgSlug]/settings/locations` | N8 | S | light, desktop + phone | Settings | 0 tbl, 25 form, 83 fld, 17 btn, 0 chart | 2 s | sideways scroll 390-light +115px |
| 105 | `[orgSlug]/settings/modules` | N8 | S | light, desktop + phone | Settings | 0 tbl, 19 form, 57 fld, 19 btn, 0 chart | 2 s | OK |
| 106 | `[orgSlug]/settings/modules/departments` | N8 | S | 4 views | Settings | 0 tbl, 8 form, 130 fld, 8 btn, 0 chart | 2 s | OK |
| 107 | `[orgSlug]/settings/people` | N8 | S | 4 views | Settings | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 2 s | OK |
| 108 | `[orgSlug]/settings/people/[membershipId]` | N8 | S | light, desktop + phone | Settings | 0 tbl, 5 form, 19 fld, 5 btn, 0 chart | 2 s | OK |
| 109 | `[orgSlug]/settings/people/deleted` | N8 | S | light, desktop + phone | Settings | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 110 | `[orgSlug]/settings/roles` | N8 | S | light, desktop + phone | Settings | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 2 s | OK |
| 111 | `[orgSlug]/settings/roles/[roleId]` | N8 | S | 4 views | Settings | 0 tbl, 1 form, 57 fld, 0 btn, 0 chart | 2 s | OK |
| 112 | `/account/security` | N8 (standalone) | A | 4 views | Two-step sign-in | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 113 | `/account/terms` | N8 (standalone) | A | light, desktop + phone | Good morning, Alex. | 3 tbl, 0 form, 0 fld, 32 btn, 5 chart | 15 s | redirects to `/app/oakmere-demo` |
| 114 | `/admin` | N8 (standalone) | A | 4 views | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 115 | `/admin/access` | N8 (standalone) | A | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 116 | `/admin/businesses` | N8 (standalone) | A | 4 views | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 117 | `/admin/businesses/[id]` | N8 (standalone) | A | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 118 | `/admin/plans` | N8 (standalone) | A | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 119 | `/app` | N8 (standalone) | A | light, desktop + phone | Good morning, Alex. | 4 tbl, 0 form, 2 fld, 39 btn, 4 chart | 4 s | redirects to `/app/oakmere-demo` |
| 120 | `/clock/baseline-sample-code` | N8 (standalone) | A | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | HTTP 404; 1 console error(s) |
| 121 | `/forgot-password` | N8 (standalone) | A | 4 views |  | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 1 s | OK |
| 122 | `/invite/baseline-sample-token` | N8 (standalone) | A | light, desktop + phone |  | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 123 | `/kiosk/baseline-sample-token` | N8 (standalone) | A | 4 views |  | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 124 | `/onboarding` | N8 (standalone) | A | 4 views |  | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 125 | `/request-access` | N8 (standalone) | A | light, desktop + phone |  | 0 tbl, 1 form, 13 fld, 1 btn, 0 chart | 2 s | OK |
| 126 | `/reset-password` | N8 (standalone) | A | light, desktop + phone |  | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 1 s | OK |
| 127 | `/sign-in` | N8 (standalone) | A | 4 views |  | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 1 s | OK |
| 128 | `/sign-up` | N8 (standalone) | A | 4 views |  | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 1 s | OK |
| 129 | `/suspended/oakmere-demo` | N8 (standalone) | A | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | HTTP 404; 1 console error(s) |
| 130 | `/verify` | N8 (standalone) | A | light, desktop + phone | Two-step sign-in | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | redirects to `/account/security` |
| 131 | `/` | Out of scope | X | 4 views | Run every shift to your standard. | 0 tbl, 0 form, 0 fld, 5 btn, 0 chart | 1 s | axe color-contrast (1440-dark, 1440-light) |
| 132 | `/demo` | Out of scope | X | light, desktop + phone |  | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 1 s | OK |
| 133 | `/help` | Out of scope | X | light, desktop + phone | How can we help? | 0 tbl, 0 form, 1 fld, 0 btn, 0 chart | 1 s | OK |
| 134 | `/help/[slug]` | Out of scope | X | 4 views | Find your way around | 0 tbl, 0 form, 0 fld, 0 btn, 3 chart | 1 s | OK |
| 135 | `/integrations` | Out of scope | X | light, desktop + phone | Integrations | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 136 | `/integrations/[key]` | Out of scope | X | light, desktop + phone | Guestline RezLynx | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 137 | `/legal` | Out of scope | X | light, desktop + phone | Legal information | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 138 | `/legal/[slug]` | Out of scope | X | 4 views | Company information | 2 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |

## 8. Test baseline

Run on 08/12/2026 on branch `claude/mint-redesign` at commit `e6bf9bc`, before any navy change. The application code is the same as at `1d87856`; only documents, the changelog and the visual capture scripts (`scripts/visual/`) changed between `1d87856` and `e6bf9bc`; no file under `src/`, `supabase/` or `e2e/` did. No application, test, database or configuration file was changed to produce these results.

### 8.1 Automated checks

| Check                                      | Result                                           | Time |
| ------------------------------------------ | ------------------------------------------------ | ---- |
| `pnpm format:check`                        | Pass                                             | 11 s |
| `pnpm lint`                                | Pass, no warnings                                | 30 s |
| `pnpm typecheck`                           | Pass                                             | 4 s  |
| `pnpm test` (Vitest)                       | Pass: 129 files, 983 tests                       | 11 s |
| `rm -rf .next && pnpm build` (normal)      | Pass                                             | 50 s |
| Build for the test database (public env)   | Pass                                             | 48 s |

### 8.2 End-to-end specs (Playwright, desktop project, 28 spec files, one test each)

The 15 specs marked "run" were run on 08/12/2026 against the test database only (Supabase project "F&B Hub app", Ireland), in batches of at most 4, with the test organisations cleared before each batch. The 13 marked "passed earlier" passed on 08/12/2026 on the same application code and were not re-run.

| Spec                    | Result | Pass/fail | Date run   |
| ----------------------- | ------ | --------- | ---------- |
| access                  | Pass   | 1/0       | 08/12/2026 (earlier run) |
| landing                 | Pass   | 1/0       | 08/12/2026 (earlier run) |
| dashboard               | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase2                  | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase3                  | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase4                  | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase5a-allergens       | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase5b-food-safety     | Pass   | 1/0       | 08/12/2026 (earlier run) |
| phase5c-food-safety     | Pass   | 1/0       | 08/12/2026 (earlier run) |
| platform-admin          | Pass   | 1/0       | 08/12/2026 (earlier run) |
| events-sheets           | Pass   | 1/0       | 08/12/2026 (earlier run) |
| module-plans            | Pass   | 1/0       | 08/12/2026 (earlier run) |
| shared-pieces           | Pass   | 1/0       | 08/12/2026 (earlier run) |
| rota-quick              | Fail   | 0/1       | 08/12/2026 |
| rota-timesheets         | Fail   | 0/1       | 08/12/2026 |
| stage-c                 | Pass   | 1/0       | 08/12/2026 |
| stage-d                 | Pass   | 1/0       | 08/12/2026 |
| stage-e                 | Pass   | 1/0       | 08/12/2026 |
| stage-h-planning        | Pass   | 1/0       | 08/12/2026 |
| stage-h-views           | Fail   | 0/1       | 08/12/2026 |
| stage-h                 | Fail   | 0/1       | 08/12/2026 |
| stage-h2                | Pass   | 1/0       | 08/12/2026 |
| stage-h3                | Pass   | 1/0       | 08/12/2026 |
| stage-h3c               | Pass   | 1/0       | 08/12/2026 |
| stage-h4                | Pass   | 1/0       | 08/12/2026 |
| stage-i                 | Fail   | 0/1       | 08/12/2026 |
| phase6a-action-centre   | Fail   | 0/1       | 08/12/2026 |
| pms                     | Fail   | 0/1       | 08/12/2026 |

Total: 21 pass, 7 fail.

### 8.3 Failures

Nothing was fixed. Causes are classed (a) spec out of date, (b) real application bug, (c) test data or environment, (d) timing. "Proven" means the error output, the page snapshot and the code agree; "probable" means they point one way but the failure could not be reproduced in a browser.

| Spec | Test | Error | Cause | Class |
| ---- | ---- | ----- | ----- | ----- |
| stage-h-views | print the Bar rota for the week | `getByLabel("Page")` matched 5 elements (strict mode violation) at `e2e/stage-h-views.spec.ts:192` | Playwright matches labels by substring. The jump box added on 06/12/2026 (commit `b50f696`, label "Jump to a **page** or search", present twice) now matches "Page" as well as the print form's "Page" select. Proven. | (a) |
| pms | Settings, Integrations: switch on practice figures and sync | `getByLabel("Rooms to sell", { exact: true })` not found, test timeout at `e2e/pms.spec.ts:59` | The field's label reads "Rooms to sell (optional)" (`Field` with `optionalLabel`), so an exact match never succeeds. The page snapshot shows `spinbutton "Rooms to sell(optional)"`. Proven. | (a) |
| phase6a-action-centre | owner takes, snoozes, brings back and hands back the item | After "I'll deal with it", `/actions?owner=me` shows "The Action Centre couldn't be loaded just now" and the item is not found (`e2e/phase6a-action-centre.spec.ts:101`) | `action_centre` returned Postgres error 57014 (statement timeout); the one server that served every batch (`server-b1.log`) logged `action_centre failed 57014` 5 times and `approvals_count failed 57014` once during these runs. The restored test database is slower than the live one. The code already shows the "could not load" message rather than an empty list by design. Proven for the mechanism; the slowness itself is the test database. Worth remembering for the live database: the same function timed out there on 07/12/2026 (see the comment in `src/components/action-centre/action-list.tsx`). | (c) |
| rota-quick | a normal drag moves the shift; Discard puts it back | After the mouse drag, the shift is still on Monday and no draft change exists (`e2e/rota-quick.spec.ts:153`) | The drag starts (the "Move shift" ghost is shown) but the drop registers no change. The drop target is found with `document.elementFromPoint()` at the pointer (`src/modules/rota/components/rota-board.tsx`, `cellAt`); if the point is not over a `[data-cell]` the drop is ignored. The spec aims at the foot of the cell (`b.y + b.height - 6`) using the cell's box without scrolling it into view. Stage 3 added a hero card above the board (commit `0782dbb`, 07/12/2026), which moves the rows down the page. Probable, not reproduced. | (a), probable |
| rota-timesheets | owner adds last week's shift for Sam and moves it by touch | After the press-and-hold touch drag, the shift is not on Wednesday (`e2e/rota-timesheets.spec.ts:151`) | Same drop path as above (touch end over the target cell's centre). Probable, not reproduced. | (a), probable |
| stage-h | owner drafts next week, sees a Working Time warning and publishes | `Add shift` button still `disabled`, `aria-busy="true"` after 10 s (`e2e/stage-h.spec.ts:62`, reached from line 139, the second shift) | The spec first waits for the text "Shift added as a draft." using `.last()`, which is already on screen from the first shift, so it moves on at once and then waits only 10 s for the second server action to finish. On the slow test database the action took longer. Probable, not reproduced. | (d), probable |
| stage-i | the next sign-in asks for a code | `waitForURL: Test ended` at `e2e/stage-i.spec.ts:304` (240 s test timeout); the page showed "That code did not work" for the code the spec generated | The spec's own authenticator code was refused at the second sign-in. The earlier enrolment step with the same secret worked. Most likely a clock or window-edge timing issue between the sandbox and Supabase. Not reproduced (see 8.4). | (d), probable |

### 8.4 Re-runs and what was not run

- A re-run of rota-quick, rota-timesheets, stage-h and phase6a-action-centre was attempted once. It could not give an answer: stage-i failed before its last step ("remove the authenticator app"), which left a verified two-step factor on the shared test owner account, so every later sign-in stopped at "Enter your code" and each spec timed out at the first form. Those four re-run results are not evidence either way and are not counted above.
- Removing that factor needs a delete on `auth.mfa_factors`, which is outside the deletes this task allows, so it was not done. **Left behind:** a verified TOTP (authenticator app) factor on the test account `e2e-owner@fbhub.test`, in the test project `rsunrzmqwyklcxfbjdlz`. **Before any further e2e run it must be removed** (owner decision).
- Not re-run, because the owner-account lock made it impossible: stage-h, stage-i, pms and phase6a-action-centre for the timing check, and a browser reproduction of the two rota drag failures.
- Because the batch script's `pkill -f "next start"` does not match the running `next-server` process, one server started in the first batch kept serving every later batch (same build, same test database). It was stopped by hand at the end. Results are not affected, but the script should also kill `next-server`.
- The 13 specs marked "passed earlier" were not re-run, as agreed.
- The mobile project and the axe checks inside specs were not run separately; only the desktop project was.

### 8.5 Clean-up

- Test organisations cleared (`delete from public.organisations;`) before every batch and again at the end, on the test project only.
- `private.platform_admins` held one row, the e2e owner account (`e2e-owner@fbhub.test`); removed with `delete from private.platform_admins;`, test project only.
- Not cleaned: the TOTP factor above remains (owner decision needed before the next e2e run).
- **Resolved 08/12/2026 (owner authorised):** the one verified TOTP factor (`268a438b…`, created 03:26 UTC by the stage-i run) on `e2e-owner@fbhub.test` was deleted from `auth.mfa_factors` in the test project `rsunrzmqwyklcxfbjdlz` only. Its 7 challenge rows went with it. A check afterwards found 0 factors and 0 challenges left. Both test accounts are still there (2 users). No password, other auth record, other account or the live project was touched.
- No server left running (checked with `pgrep`).
- `.next` rebuilt normally, without the test environment variables (pass, 48 s).
- Nothing was written to the live project or any other project, and no migration was applied.
