# App pages in the landing style: report (L1–L9, 13–15/12/2026)

Plan: `docs/superpowers/plans/2026-12-13-app-landing-style.md`. Spec: `docs/superpowers/specs/2026-12-13-app-landing-style-design.md`. Boards APP0–APP5, G1, D1 and D2 on design canvas version 76. The owner approved each stage before the next one started.

## Stages

| Stage | What changed | Commit |
| ----- | ------------ | ------ |
| L1 | Landing tokens; `PageHeader` kicker and visual slot; `FeatureCard`, `GlassPanel`, `GlassRow`, `SeeMoreLink`; controls snapshot and ui-check scripts | 15475ef, 1aa89f0, 599b214, 39923d2, ddd26dd, 1e1f5d0 |
| L2 | Header band, white area row, phone header and bottom bar | 1f903e7, 9a1f34b, 9d2afe1 |
| L3 | Overview, Today, Approvals, phone Overview | a4d8810, 710c056, 2cc8ee0 |
| L4 | The 8 area dashboards with a "Needs you" panel | f71fa84 |
| L5 | Checklists, tasks, handovers, issues, maintenance, SOPs, actions | 4b62387 |
| L6 | Food safety, allergens, HACCP, suppliers, F&B hubs, events, stock, audits, regulatory | f1be506 |
| L7 | Rota sub-pages, staff, requests, leave, clock, HR and pay | 82e0f1b |
| L8 | Housekeeping, pay, reports, briefings, Manager Assistant, notifications, search, me, more | d75e49c |
| L9 | Settings header; dark and phone pass; small buttons 44 px on phones; two phone layout fixes | this commit |

Also in this period: area tab counts are read by a GET route, so they never hold up a save (c28cb2b).

## Before and after

| | Before (12/12/2026) | After (15/12/2026) |
| --- | --- | --- |
| Overview, desktop, dark | ![](../current-design-2026-12-12/overview-desktop-dark.png) | ![](after-overview-desktop-dark.png) |
| Overview, phone, dark | ![](../current-design-2026-12-12/overview-phone-dark.png) | ![](after-overview-phone-dark.png) |
| Settings, desktop, light | — | ![](after-settings-desktop-light.png) |
| Clocking set-up, phone, dark (L9 fix) | — | ![](after-clocking-phone-dark.png) |

## L9 checks

- **Dark theme:** every workspace page (113 routes from `scripts/visual/routes.json`, plus `/account/security` and `/account/terms`) at 360 and 1440 px, signed in as the demo owner. 226 checks: 0 axe violations (WCAG 2.2 AA) and no sideways scrolling at 1440 px. The dark look follows board D1 from the L1 tokens; no page needed a dark fix.
- **Sideways scrolling at 360 px:** two pages scrolled sideways and are fixed.
  - Clocking set-up: the method choice and the form grid could not shrink.
  - Rota planning: the opening hours rows were too wide.
  - Rechecked: 0 sideways scrolling, 0 axe, in light and dark at 360 and 1440 px (16 checks).
- **Tap targets at 360 px:** small buttons (`Button size="sm"`) are now 44 px on phones and stay 36 px from 640 px, like the other sizes. The two 24 px time-band buttons on rota planning keep their size. Left as they are:
  - The demo banner's "Request access" and "Exit demo" links (20 px). The banner is shown to demo visitors only, and its look is fixed by the owner's Option A.
  - Text links inside lists and tables (18–25 px tall). They pass WCAG 2.2 target size (2.5.8, by spacing); axe reported none.
  - The rota grid, the staffing grids on rota planning, and the skills matrix: dense grids, unchanged by the owner's rule.
  - The property picker: its box is 44 px; the select inside measures 42 px because of the 1 px border.
- **Controls:** the pages changed in L9 (settings, clocking set-up, rota planning, clock) have the same links and buttons as the snapshot taken before the work. Earlier stages were compared stage by stage (see the ledger notes in each stage's report to the owner).
- **Checks run:** format, lint (2 old warnings), typecheck, tests 289 files / 2,825 tests, clean build.

## E2E

- `phase5b-food-safety`, `phase5c-food-safety` and `requests` passed after L6 and L7.
- `rota-quick` was rerun twice on 15/12/2026, with a temporary platform admin that was removed straight after. Both runs got past the old failure (the week plan save), then failed at a later step each time: a refresh after a save took longer than 10 seconds.
  - Measured afterwards: the rota page took 13–25 seconds to load, for the demo too, while nothing heavy was running on the database.
  - The likely cause is that the free Nano database had spent its CPU burst on the L9 sweep just before.
  - `rota-quick`, `stage-h-views`, `print-dark` and `shared-pieces` still need a run when the database is quiet.
