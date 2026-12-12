# Header-menu redesign — design (approved boards)

Date: 12/12/2026. Status: boards approved by the owner; this document records them for the build plan
(`docs/superpowers/plans/2026-12-12-header-menu-redesign.md`).

**Source of truth:** the 25 `FINAL-*` boards on design canvas claude.ai artifact 8hzKd9empeVmLyvWn9vv8T
(version 26). The design before this one is kept at commit `7496de3` with screenshots in
`docs/redesign/current-design-2026-12-12/`.

## Why

The owner wants every area of the business one click away, from a header instead of a sidebar. Pages
use the full width, and there is one calm colour scheme. Each business area keeps its own colour so
people can tell where they are.

## What the owner approved (in order)

1. **Header (round 7/9).**
   - The sidebar and the icon rail are removed.
   - The top row holds:
     - the Taventra logo (unchanged);
     - the pinned pages Overview, Today, Approvals (with count) and Rota;
     - search (Ctrl K);
     - the **Regulatory** button;
     - **Manager Assistant**;
     - notifications;
     - the account menu (initials).
   - The second row holds the **8 area buttons**: Briefing, Operations, Food & Bev, People, Safety,
     Rooms, Finance and Reports.
   - Each area button has its colour disc and a count.
   - The active area is shown filled in its own pale colour.
   - Each button opens, in one click, a dropdown with two panes:
     - the area's pages (icon tile, bold name, grey line, red count);
     - "Needs you" cards (urgent text in red);
     - an "Open <area> dashboard" button.
   - **All pages** at the end of the row opens every area's pages in the same dropdown design.
2. **Regulatory button.**
   - A navy glossy pill (`#2C4C7A → #14263D`) with a scales disc, the label "Regulatory" and a red count.
   - It sits between search and Manager Assistant.
   - It opens a dropdown in the area-menu design.
   - On phones it is a navy scales button in the top bar.
3. **Three links** (owner, 12/12/2026): Properties & departments, Settings & permissions, and Help.
   They appear in:
   - the account menu;
   - the footer of All pages;
   - the phone More sheet.
4. **Main dashboard.**
   - One calm blue accent.
   - An area's colour appears only as a small dot or disc.
   - Manager Assistant briefing panel, "Your areas" cards, and the existing customisable widgets.
5. **Area dashboards.** All 8 use one template, each in its own single colour:

   | Area | Colour | Dark shade (for text) | Pale tint |
   |---|---|---|---|
   | Briefing | `#F2A516` | `#8A4B06` | `#FFF3D6` |
   | Operations | `#3A8DDE` | `#1F5FA3` | `#DCEBFA` |
   | Food & Beverage | `#EE6A2C` | `#A6400C` | `#FFE7DA` |
   | People | `#8B6CE0` | `#5636B0` | `#EEE8FC` |
   | Safety & Compliance | `#25A35C` | `#176B3C` | `#DDF4E6` |
   | Rooms & Housekeeping | `#139FAD` | `#0B6A74` | `#D9F3F5` |
   | Finance & Commercial | `#D14D8A` | `#9C2B62` | `#FCE4EF` |
   | Reports & Insights | `#5B6FE0` | `#3446B0` | `#E4E8FC` |

6. **Rota (option A).**
   - Soft department colours.
   - Pill page tabs.
   - Per day, the header shows:
     - the weather symbol, with the day's high and low (for example "9° 4°");
     - the guests expected for breakfast, lunch and dinner;
     - that day's events.
   - Missing data shows "No data", never a made-up number.
7. **Dark mode:** the first dark version (TN11 boards). **Phone:** the boards in the FINAL phone row.
8. **Readability fixes:**
   - White text only on each colour's dark shade.
   - Primary blue is `#1F6BB8`.
   - Department names on the rota use their darker shades.

## Weather (approved provider: Met Office Weather DataHub, Global Spot, Free plan)

- **Terms:** version 13, dated 15/08/2024, read 12/12/2026 [V]. They are summarised in the plan's
  compliance task.
  - Business use in our application is allowed.
  - We must show the credit "Data supplied by the Met Office".
  - We must not pass the raw data on.
  - We must not use the Met Office logo or suggest endorsement.
  - The API key stays secret.
- **Usage:** 360 calls per day on the free plan. Updating each site every 3 hours (8 calls a day)
  covers about 45 sites.

## Non-goals

- No change to routes, permissions, RLS, module access or business logic beyond the weather and
  meal-guest data listed in the plan.
- The public site (landing, help, legal) is not redesigned.
- No Guests, Spa or Marketing modules: they stay "Soon" rows in All pages.

## Anti-goals

- Invented figures: where data is missing, show "No data", "Not connected" or "Not calculated yet".
- Slower pages: dropdown "Needs you" content must not add sequential database calls to every page.
- Failing WCAG 2.2 AA: 0 axe violations at 360 px and desktop, in light and dark.

## Approaches considered

- **A. Rebuild the shell in place, behind no flag (chosen).**
  - The header replaces the sidebar in `app-shell.tsx`.
  - The nav model gains an 8-area header grouping.
  - Pages are untouched except the dashboards and the rota.
  - The earlier design stays recoverable at `7496de3`.
- B. Run both shells side by side, chosen by a per-person setting. This doubles the shell code and
  the tests for a design the owner has already approved. Rejected.
- C. Rebuild page by page. The header is shared by every page, so this would mean a long period
  with mixed navigation. Rejected.
