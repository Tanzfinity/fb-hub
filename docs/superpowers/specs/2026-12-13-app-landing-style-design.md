# App in the landing-page style: design

Date: 13/12/2026. Status: mock-ups approved by the owner on 13/12/2026. This document is for the owner
to approve before a build plan is written.

**Source of truth:** these boards on design canvas claude.ai artifact 8hzKd9empeVmLyvWn9vv8T
(version 75):

| Board               | Shows                                                               |
| ------------------- | ------------------------------------------------------------------- |
| `APP0-header`       | the header: resting, inside an area with a hover, area menu open    |
| `APP1-overview`     | the Overview with the clear-glass "Coming up today" panel           |
| `APP2-rota`         | the rota week                                                       |
| `APP3-food-safety`  | food safety today                                                   |
| `APP4-approvals`    | approvals                                                           |
| `APP5-phone-today`  | the phone Overview                                                  |
| `G1-glass-timeline` | the approved glass panel on its own                                 |

The rejected options stay on the canvas for reference:

- header options H1–H5;
- hero options V1–V5;
- hero shapes S1–S5.

## Why

The owner wants the app to look like the new landing page. That means:

- the same colours (sky, mist, navy, blue, teal);
- the same feature cards with a gradient strip along the top;
- calm, short content.

They asked for:

- better visual cards;
- no long lists, with a "See more" link instead;
- this style on every page of the app ("You need to make the whole app pages with the same style").

## Goals

- Every signed-in page uses the landing colours and the approved components.
- Summaries and dashboards show at most a few rows, then a "See more (n)" link.
- One header across the app: the approved blue-to-teal band over a calm white area row.
- Light theme first, matching the boards. Dark theme follows from the same tokens (see question 3).

## Non-goals and anti-goals

- **No change to functionality.** Every button, link, form, filter, permission and route stays as it
  is ("During modifying the design do not touch any functionality without my approval").
- No database, server action or API changes. Everything in this redesign is presentation only.
- The Taventra logo does not change.
- The public site (landing, help, legal, integrations) is already done and is not part of this work.
- No invented figures. Empty states stay honest ("No data yet", "Set up", "Not connected").
- **Anti-goal:** a page that looks right but has lost a control, a count or a link. That counts as a
  failure even if it looks like the board.

## Constraints

- Plus Jakarta Sans, as now.
- Colours come from tokens in `src/app/globals.css`, with no one-off colours in pages (DESIGN_SYSTEM.md).
- WCAG 2.2 AA:
  - text at 4.5:1 (3:1 for large text);
  - icons and edges at 3:1;
  - 44 px touch targets on phones;
  - 0 axe violations.
- Checked at 360 px and on desktop, with no sideways scrolling.
- The rota keeps its department colours ("Do Not change the colours for the menu, rota and important
  things" still applies to the rota grid; the owner lifted it for everything else: "Ignore the colours
  in the app").
- The wording rules stay:
  - "Manager Assistant" only;
  - Practice mode is shown;
  - the "does not guarantee compliance" and "do not certify" lines are kept where they appear today.
- All UI text goes through `next-intl` (en-GB). Any new label, such as "See more", gets a message key.

## Visual language (from the boards)

**Colours (new or changed tokens)**

| Use                  | Value                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Ground               | sky `#DDEFF9` easing to mist `#EAF5FC`                                                    |
| Headings             | navy `#14263D`                                                                            |
| Body text            | ink `#22364F`                                                                             |
| Muted text           | `#52657C`                                                                                 |
| Lines                | `#CFE5F5`                                                                                 |
| Accents              | blue `#1F6BB8` and teal `#0E9F8E`                                                         |
| Main action (CTA)    | `#0A7266`                                                                                 |
| Header band          | blue to teal, 100° gradient, `#1F6BB8 → #1689A6 → #0E9F8E`                                |
| Feature-card strips  | four gradients in turn: lilac→blue, blue→teal, teal→aqua, aqua→blue                       |
| Card shadow          | `0 18px 40px -22px rgba(31,107,184,.38)` with `0 2px 6px -2px rgba(31,107,184,.1)`        |

**Components**

1. **Header** (board APP0).
   - **Top row:** the blue-to-teal band with white controls:
     - pinned pages on a see-through strip, with the current page as a white pill;
     - see-through search;
     - Regulatory with a white outline and a white count badge in red text;
     - Manager Assistant as a white pill with teal text;
     - an outlined round bell;
     - white initials.
   - **Second row:** white, with the 8 area buttons and All pages.
     - The open area gets a gradient icon and a gradient line underneath.
     - Hover gives a soft light-blue background.
   - The area dropdown and All pages panel keep their current content and behaviour, restyled in white
     with a soft shadow and "See all … pages" links.
2. **Phone header and bottom bar** (board APP5).
   - The header is the same band with round outlined buttons.
   - The active bottom tab is filled with the gradient.
3. **Page hero.** A white-to-mist panel with:
   - a small blue capital kicker (date · property);
   - a large navy title whose last word is a blue-to-teal gradient;
   - one line of explanation;
   - the page's existing main buttons (main action in CTA green, the other white);
   - on the right, one visual.
4. **Clear-glass panel** (board G1). An almost see-through frosted panel with:
   - a thin white edge;
   - a light sheen in the top-left corner;
   - the soft blue shadow;
   - no coloured glows behind it.

   On the Overview it holds "Coming up today": time pills in the gradient, the area name with an icon,
   checks done and "See more".
5. **Feature card.** A white card with a 5 px gradient strip along the top, a gradient icon disc, a
   blue-to-teal heading or a big figure, and a "See more" / "Open …" link in CTA green with an arrow.
6. **Short list + "See more (n)".**
   - Summary cards show up to 3 rows (the phone up to 2).
   - The link names how many are left and opens the full page that exists today.
7. **Status tags and counts.** Soft pills for High (red tint), Medium (amber tint) and Waiting (blue
   tint). Count chips are navy, or white on the band.
8. **Progress and charts.** Rounded tracks filled with the gradient. Today's bar is navy.

**Readability fixes found while drawing (carried into the build)**

- White text on the band must stay at 4.5:1. The labels sit over the teal end of the band, so its last
  colour stop will be darkened as needed and checked with a contrast tool during the build.
- Teal gradient words are used only for large headings (3:1 rule).

## Approaches considered

1. **Tokens and shared components first, then page groups (recommended).**
   - Change the tokens and the shared building blocks. Most of the 147 pages pick up the new look from
     these at once:
     - Card;
     - Button;
     - PageHeader (becomes the hero);
     - section tabs;
     - DataTable;
     - feedback and empty states;
     - the header and phone bar.
   - Then go through the pages area by area, adding the hero, the feature cards and "See more" where a
     page shows a summary.
   - Lowest risk to functionality, because page logic is not touched.
   - Each stage can be seen on the preview.
2. **Rewrite page by page from the boards.** This gives the closest match per page. But it is slow,
   touches every page's code and risks losing controls (the anti-goal).
3. **A theme layer of CSS overrides only.** This is fast, but it can't add the hero, the glass panel or
   "See more" links. Pages would look recoloured rather than redesigned.

Approach 1 is the recommendation. Approach 2 is used only for the pages drawn on the boards (Overview,
Rota, Food safety, Approvals, phone Overview), so they match exactly.

## How it will be built (stages)

Each stage is pushed to both branches and checked in the browser before the next one starts:

| Stage | What it covers                                                                                                                         |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| L1    | Tokens, Card / feature card, Button, hero, glass panel, "See more" link, tags, tracks, empty states                                    |
| L2    | Header band and area row, dropdowns, All pages, phone header and bottom bar                                                            |
| L3    | Overview (with the glass "Coming up today"), Today, Approvals, phone Overview                                                          |
| L4    | The 8 area dashboards                                                                                                                  |
| L5    | Operations pages: checklists, tasks, handovers, issues, maintenance, SOPs                                                              |
| L6    | Food & Bev and Safety pages: food safety, allergens, HACCP, suppliers, restaurant, kitchen, bar, events, stock, audits, Regulatory     |
| L7    | People pages: rota (department colours kept), staff, leave, requests, clock, HR and pay screens                                        |
| L8    | Rooms, Finance, Reports, Briefing and Manager Assistant, notifications, search, Me                                                     |
| L9    | Settings and account pages, dark theme, phone pass at 360 px                                                                           |

Each stage is checked for:

- the four repository checks;
- a clean build;
- screenshots compared with the boards;
- 0 axe violations;
- no sideways scroll.

## Left to the builder

- Exact spacing and sizes on pages that have no board, following the components above.
- Which existing figure a feature card leads with, where a page already shows several. Always use an
  existing figure.
- Message keys for the few new labels.

## Questions for the owner

1. **Long lists on full pages.** "See more" applies to summaries and dashboards. Full list pages
   (staff directory, all readings, reports, audit log) keep their full lists in the new table style
   with the paging they have today. Is that right?
2. **Hero visual on other pages.**
   - Recommendation: use the clear-glass panel with a short list from that page's own data, where the
     page has a natural "next up" list (for example, Food safety's latest readings or Approvals' oldest
     requests).
   - Otherwise, show no visual.
   - The approved Food safety and Approvals boards still show the blue-to-teal circle. Should those
     two also become glass panels, or keep the circle?
3. **Dark theme.** The boards are light only. Should dark follow from the same tokens (navy ground,
   the same band, glass with a darker tint), shown on two boards for approval before stage L9? Or
   should the app go light only for now?
