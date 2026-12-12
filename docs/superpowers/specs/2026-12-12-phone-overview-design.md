# Phone Overview for managers: design (12/12/2026)

Owner, 12/12/2026, sending the FINAL phone dashboard board: "I want this layout and also a button to
customise. I don't want to be a long scroll. Managers should choose what they need to see. Also the
staff phone app should be different (but we will come to it later, add it to reminders)."

## Intent

A manager opening Taventra Hub on a phone sees today at a glance, on one short screen, and picks
for themselves what else appears. Part of the header-menu redesign (Stage 2/3,
`docs/superpowers/plans/2026-12-12-header-menu-redesign.md`).

## Scope

- **In:** the manager phone Overview (below 768 px) and the phone shell pieces the board shows
  (header, bottom tabs, More sheet, area sheets).
- **Out:** the desktop Overview (Stage 3, Task 7, later); the staff phone app (own layout later;
  on the roadmap). Staff keep today's phone home and tabs.

## The layout (as the board)

1. **Header:** logo, navy Regulatory button with count, search, notifications and the avatar
   (account menu), which stays (owner, 12/12/2026).
2. **Greeting:** "Friday 11/12 · Oakmere Brasserie" and "Good evening, Alex." Tapping the property
   name opens the existing property picker (multi-property only), so the navy strip goes.
3. **8 area tiles** (4 × 2) in their colours, each with its "Needs you" count; areas the person has
   no pages in are left out. Tapping a tile opens that area's sheet: "Open {area} dashboard", its
   pages, and the top "Needs you" item (as the FINAL-phone-areas board).
4. **Cards, compact:** Manager Assistant (3 things and the ask box), Key priorities (top 3 and
   "All {n} →"), Today's plan (next 3). Same data as today, fewer rows on the phone.
5. **Bottom tabs (managers):** Overview, Today, Approvals (count), Rota, More. Rota only when it is
   in the person's menu (else Tasks). Staff tabs unchanged.
6. **More** opens a sheet: name and role, Profile, Properties & departments, Settings &
   permissions, Help, theme (Light, Dark, Device), Sign out, plus everything the account menu has
   today (switch business, security, legal) and an **All pages** row to the full list at `/more`,
   so every page stays reachable. `/more` keeps its address.

## Customise

- A **Customise** button on the phone Overview opens a list of the cards the person may see (only
  those their modules and permissions allow): switch each on or off and move it up or down.
- **Default:** Assistant, Key priorities, Today's plan. **At most 5 cards** on the phone, so it
  never becomes a long scroll; the list says so when the limit is reached.
- Saved for that person only, **separately from the desktop layout**, in the existing
  `member_preferences` table under surface `page:dashboard/phone` (the table already allows `page:`
  surfaces, so **no database change**). Presentation only; never used for access.

## Approaches considered

- **A. Phone keeps its own short card list (chosen):** short by default, the manager adds what they
  need; the desktop layout is untouched.
- **B. The phone follows the desktop layout:** one choice, but the phone gets every desktop card,
  which is the long scroll the owner rejected.
- **C. Fixed phone layout, no choice:** short, but against "Managers should choose".

## Constraints

- No page, permission or route removed; every link stays gated by the nav model.
- Real data only ("No data" where there is none); British English; all strings in en-GB.
- 360 px and 390 px, light and dark, 0 axe violations, 44 px targets, no sideways scroll.

## Owner decisions in this document

Approved by the owner on 12/12/2026: new manager tabs, More as a sheet, area sheets, the
Customise list with at most 5 cards. Not approved: removing the avatar; it stays in the phone
header.
