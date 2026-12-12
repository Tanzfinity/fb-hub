# Tidy colours (Option A · Calm) — short design

**Owner decision, 12/12/2026:** "I like option A. Go ahead with option A." Mock-up:
https://claude.ai/artifact/DiRYFwsZMWJj5wWWkqPVK9 (Option B, not chosen: https://claude.ai/artifact/D21X15XBQuCCr7vYR7WJ1C).

## Why
The owner finds the app "too many colours … looking messy" and wants it "more professional" and
tidy. Do **not** change the colours of the menu, the rota and important things (warnings); do
change the colour of some cards.

## Goals
- One button colour for the main action: solid blue (`--primary`), keeping the iPhone-style rim
  and shadow. Every other button stays clear glass.
- The selected sub-menu tab, page tab and filter pill: dark navy (`--ink`).
- The blue headline card (`HeroCard`, `StatTile variant="hero"`): a white card with a dark
  number and a white button.
- Counts on sub-menu tabs: grey; red only when one of the counted items is overdue.
- "Critical" labels: pale red with red text (not solid red).
- Icon squares: grey (`neutral`) instead of pale blue or the area colour; page headers lose the
  coloured left edge and the coloured icon square.
- Overview "Your areas" cards and area dashboards: grey icons (area colour only in the menu bar).
- Ad-hoc mint fills (`bg-accent`) on filter pills, chart bars and progress bars: navy or blue.

## Non-goals (unchanged)
- Top bar, area menu bar, phone bar, All pages panel (their counts stay red).
- Rota board and department colours; rota pages are not touched.
- Status colours: success, warning, danger tints for real states (Within limits, Outside limits,
  Reorder, Overdue).
- The Taventra logo, the demo banner, the sign-in panel, public pages, the Manager Assistant look.
- No functionality changes.

## Approaches
1. **Change the shared components** (Button, HeroCard, StatTile, CountPill, Badge, IconCircle,
   PageHeader, LinkTabs, SectionTabList, SettingsNav), then sweep pages for ad-hoc colours.
   Chosen: one change reaches every page, and the sweep is small (about 25 places).
2. Change the tokens (`--hero`, `--tint`): fastest, but `--hero` also colours the top menu's
   current item, which must not change. Rejected.
3. Restyle page by page: slow and drifts. Rejected.

## Left to the builder
Exact class strings; dark mode follows the existing tokens (`--ink`, `--neutral-tint`,
`--surface`). The "late" flag for a tab count is "any counted Action Centre item with `due_at`
before now".
