# Saved design: crystal-glass sidebar (12/12/2026)

This is how Taventra Hub looked on 12/12/2026, before the header-menu redesign (area buttons in the header, department-coloured rota). The owner asked to keep it so we can go back to it.

## How to get it back

- The code is commit `7496de3` (full id `7496de3dc9d2109660d49f93f4c2bb0e1ac77ab5` on `claude/fb-hub-product-spec-21oa66`), which stays in both branches' history. A tag `crystal-design-backup-2026-12-12` exists only in the session that made it: this environment cannot push tags.
- To look at it: `git checkout 7496de3`, then build and start as usual.
- To return to it later, start a new branch from that commit. Database changes made after this date stay, so check the migration log in `docs/DATABASE_SCHEMA.md` first.

## What it looks like

These screenshots were taken from the Oakmere demo account at commit `7496de3`.

| File | Page |
|---|---|
| `overview-desktop-light.png` | Overview, desktop, light |
| `overview-desktop-dark.png` | Overview, desktop, dark |
| `people-area-desktop.png` | People & Workforce area dashboard, desktop |
| `rota-desktop.png` | Rota, desktop |
| `overview-phone-light.png` | Overview, phone (390 px), light |
| `overview-phone-dark.png` | Overview, phone (390 px), dark |

## Main features of this design

- A rounded, navy, crystal-glass sidebar that floats beside the page. It lists the business areas, has the Manager Assistant card near the bottom, and keeps Properties & departments, Settings & permissions and Help in its footer.
- A mint and turquoise palette on a light ground. Buttons are glossy and turquoise. The Overview has a dark crystal header.
- Pages use the full width of the screen.
- The Overview can be customised: anyone can drag cards, hide them, add them back and choose full or half width.
- Each business area opens its own dashboard first, with tabs for its pages.
- On a phone, the navy header has area tiles, with a bottom bar for Overview, Briefing, Tasks, Approvals and More.
