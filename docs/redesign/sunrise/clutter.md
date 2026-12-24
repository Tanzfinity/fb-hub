# Clutter audit: every signed-in page

Looked at on 24/12/2026 on the local copy (demo data, branch claude/sunrise-simpler-app). Nothing in the repository was changed.

- 177 pages listed; 172 measured in a browser, 5 read in code or not viewable.
- Boxes now 1023, after 269 (measured pages only). "Boxes" counts every card-like box, including the header panel and boxes inside boxes. "After" is my target, not a measurement.
- Heights are pixels at 1440 wide; brackets are 390 wide. They depend on the demo data. Oakmere House figures are used where that property is fuller.
- Phone heights missing in brackets: the page was empty or not available for that property on the phone run.

Labels: **A** look only. **B** something moves to another named place. **C** something disappears or behaves differently: owner decides. Where a row mixes them, the row shows the highest and the text says which part is C (rows marked A or B that mention a C number are safe without it).

## Page rules

1. One plain title, at most one short line under it, no header panel.
2. One main (green) button; other actions are plain or under More.
3. One row of page tabs and one line of filters. One way back: the path or a back link, not both.
4. At most 4 boxes on an overview, 1 on a list page, 3 on a detail page, and never a box inside a box.
5. A number is shown once, on a line above the list it counts. No box for one number, one sentence or one link.
6. Things of the same kind are one table. Edit opens from the row, Add opens from the button.
7. Longer than about two screens: use tabs, or 25 rows and Show more. Print and download always include everything.
8. Empty means one sentence. Safety, allergen, legal, permission and practice-mode wording stays beside what it covers.

## Changes that apply to every page (all A)

- `src/components/app-shell/page-header.tsx`: remove the panel, the date and property line (the property picker already shows it), the coloured title and the `visual` side panel. The `visual` panel always repeats the first rows of the list below (checklists, issues, events, briefings, maintenance, food safety, licences, requests, approvals, areas, today). Keep the "?" help button beside the title.
- `src/components/ui/hero-card.tsx` ("big number and Go to"): stop using it on actions, audits, briefings, events, food-safety, handovers, issues, maintenance, stock, tasks and reports/summary. Its number becomes the count beside the list title.
- `src/components/ui/feature-card.tsx` and `stat-tile.tsx`: replaced by the plain `Box` and one line of figures.
- `area-tabs.tsx`: the row above the page goes, because the new menus replace it. `section-tabs.tsx` stays as the only tab row.
- `breadcrumbs.tsx` and `back` links both appear on detail pages: keep the path, drop the back link on a computer, keep the back link on a phone.

## Must stay (checked while listing)

"Always check before serving", allergen approval steps, "do not certify" and "does not make your business compliant" sentences, HACCP notices, regulatory and Martyn's Law notices, two-step sign-in notices, permission explanations, practice-mode notice, Manager Assistant "check before you act", the rota grid, the staff phone layout.

## Owner decisions (label C)

- **C1** Retire the old addresses `/today` and `/areas/[area]`. The approved plan takes them out of the menus but keeps them working. Recommend: send them to Home and Reports after a month.
- **C2** `/me`: remove the "Everything else" list for managers on a computer (All pages has the same links). Staff phone unchanged. Recommend: yes.
- **C3** Department home and `/departments/[id]`: remove the link-only "Procedures" and "Manage this department" cards and fold empty cards into one line. The approved spec says colours only here. Recommend: yes, but it changes the approved spec.
- **C4** `/assistant` and `/assistant/copilot`: make one Manager Assistant page. Recommend: yes; needs its own check of who may see what.
- **C5** Suppliers are kept in three places (`/allergens/suppliers`, `/stock/suppliers`, `/food-safety/suppliers`) and deliveries in two (`/stock/deliveries`, `/food-safety/deliveries`). Joining them changes stored data. Recommend: not in this redesign; for now name them clearly, e.g. "Approved suppliers (food safety)".
- **C6** One Save instead of many on `/spa/treatments` (Who does what, therapists only by default), `/settings/people/[id]` and `/settings/modules/departments`. Recommend: yes for Spa, leave the other two.
- **C7** `/rota/timesheets`: break buttons and "No break taken" move behind "Correct", one more click for a break change. Recommend: yes; the break length stays visible in the row.
- **C8** `/settings`: remove the Dashboard card once Home has Customise. It is the business-wide choice, so it must first be clear that Customise covers it. Recommend: yes, after Home ships.
- **C9** `/settings/integrations`: hide the seven test-only connections from customers. Recommend: yes, keep them for development.

## Faults found on the way (not clutter)

1. `/regulatory/licences/[id]` shows "Something went wrong". `page.tsx` lines 16 and 162 use `COPY_LABELS` from `src/modules/regulatory/components/licence-copy.tsx`, a browser-only file. Move the list to a shared file. Seen on the local production build; live not checked.
2. `/events/[eventId]/sheet`: at 1440 the title "Function sheet" breaks into a narrow column because `SheetHeaderActions` squeezes it.
3. "Manager Copilot" still shows on `/settings/roles/[roleId]` and `/settings/modules`; it should say Manager Assistant. It is not in the messages file, and the wording was set by migration `20261204222023_p8a_assistant.sql`, so a new migration is needed.
4. `/food-safety/haccp/[planId]/edit`: the same notice is shown twice and the Save bar covers text.

## Home, My work and personal pages

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/` | 5,171 | 33 → 4 | B | Follow the approved Home drawing: figures band, Needs you, Today. Goes: `_dashboard/your-areas.tsx` (7 cards, mostly "No data"), health shown twice (`health`, `health_areas`), Key priorities + Open items + greeting sentence saying the same, `today_glance`, "Not connected" arrivals/departures, empty Rooms chart. All stay available under Customise (`_dashboard/registry.tsx`); area figures move to Reports, "Figures by area". |
| `/today` | 2,337 (4,963) | 19 → 0 | B | Already decided: leaves the menus, address keeps working. Five figures repeat the cards beneath; "Do now" repeats My work. Until retired, only drop the header panel (A). Retiring the address itself = C1. |
| `/inbox` | 1,553 (2,016) | 3 → 1 | B | Becomes My work with tabs All, Checks, To approve, Team, Waiting on others, Updates. One list per tab, no card around each group. |
| `/actions` | 8,165 (11,858) | 6 → 1 | B | `components/action-centre/action-list.tsx`: "Owner and snooze" takes its own line on every row and doubles the height (11,858 px on a phone); move it into a "More" menu on the row. Drop HeroCard (first row is the same item). Put property and type pills on one filter line. `manage-panel.tsx` opens from a "Settings" button. |
| `/approvals` | 3,861 (6,620) | 10 → 1 | B | Drop the header panel and the four "Go to the list" cards (`feature-card.tsx`): they repeat the sections directly below. One table grouped by type. In `modules/rota/requests/components/review-request-row.tsx` hide the note box behind "Add a note or ask a question"; Approve and Decline stay visible. |
| `/approvals/requests` | 5,395 (8,723) | 3 → 1 | B | Same row change: two text boxes are open on every request (5,395 px). Filters card becomes one line. `bulk-leave-list.tsx` stays. |
| `/notifications` | 3,187 (3,138) | 2 → 1 | A | One plain list, no header panel. Already limited to 50. |
| `/requests` | 1,655 (1,743) | 5 → 2 | A | Two boxes: Your requests, Your holiday balance. Header panel and empty cards go. New request opens from the main button (check it still opens by its present link). |
| `/more` | 4,710 (1,070) | 13 → 0 | A | The page becomes the phone Menu in the approved plan; computer users have All pages. No card inside a card. Staff phone layout unchanged. |
| `/me` | 5,729 (6,307) | 11 → 4 | C | `me/page.tsx`: name, email and role shown twice (header and My record): keep once. Two notification cards become one (A). "Everything else" repeats every menu (about 2,560 px): remove for managers on a computer only = C2. Staff phone unchanged. |
| `/search` | 900 (900) | 1 → 0 | A | Fine. Header panel only. |
| `/clock` | 900 (952) | 2 → 1 | A | Fine. Keep one large button; header panel only. |
| `/help` | 3,118 (4,564) | 9 → 1 | A | Uneven cards with large gaps: one list of guides by topic with the search on top. |
| `/account/security` | 900 (900) | 1 → 1 | A | Fine: one box. No change beyond the title style. |
| `/account/terms` | not measured | ? → 1 | A | Read in code only. Legal page: leave alone. |

## Operations

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/areas/[area]` | 2,365 (3,574) | 19 → 0 | B | Already decided: area dashboards leave the menus and figures go to Reports. Clutter now: "Needs you" shown twice (header panel and "Needs attention"), and "Sections" repeats the menu (`areas/_areas/area-dashboard.tsx`, `needs-you-panel.tsx`). Retiring the addresses = C1. |
| `/departments` | 1,375 (1,396) | 3 → 1 | A | Two lists show the same departments ("You run this" and all): one table with a "You run this" tag. |
| `/departments/[departmentId]` | 2,221 (3,271) | 12 → 6 | C | Spec says colours only. Colour change is A. Suggested further: Procedures (link only) and "Manage this department" (five links now in menus) go; empty Open issues, Briefings and Prep cards become one line = C3. Same for the department home at `/` (`departments/_lib/department-cards.tsx`). |
| `/briefings` | 1,052 (1,301) | 4 → 1 | A | Header panel + HeroCard both repeat the first briefing. One list; unread ones marked and first. |
| `/briefings/[briefingId]` | 1,185 (1,226) | 2 → 1 | A | Drop header panel. Keep the "I have read this" button and reader list. |
| `/briefings/new` | 1,448 (1,665) | 1 → 1 | A | One box. Fine. |
| `/checklists` | 1,633 (1,333) | 4 → 1 | A | "Due next" panel, progress card and "Start ..." button all repeat the list row, which has its own Start. Keep the row. "Manage checklists" becomes a plain button: starting a check is the main job. |
| `/checklists/history` | 15,513 (26,670) | 2 → 1 | B | 200 rows, one block each: 15,513 px, 26,670 on a phone. One table (date, checklist, area, who, result) with 25 at a time and "Show more". |
| `/checklists/runs/[runId]` | 2,038 (2,186) | 10 → 2 | A | Box per question group inside a box: `checklist-runner.tsx` uses one box with thin lines. Keep evidence, corrective action and sign-off wording. |
| `/checklists/templates` | 1,450 (2,297) | 2 → 1 | A | One table; header panel goes. |
| `/checklists/templates/[templateId]` | 2,652 (3,575) | 7 → 2 | A | `template-builder.tsx`: cards inside a card. One row per question, opened to edit. |
| `/checklists/templates/new` | 1,815 (2,279) | 4 → 2 | A | As above. |
| `/handovers` | 1,374 (1,352) | 4 → 1 | A | HeroCard repeats the Open issues section; empty state repeats "Write handover". One list, empty = one sentence. |
| `/handovers/[handoverId]` | 1,336 (1,450) | 4 → 2 | A | Drop header panel; Handover and Acknowledgement stay. |
| `/handovers/new` | 1,445 (1,732) | 3 → 2 | A | Drop header panel. Main button stays at the end of the form. |
| `/tasks` | 1,100 (1,259) | 2 → 1 | B | HeroCard "0 open" goes; the full-width "New task" strip becomes the main button and opens the same form. Tabs and filters on one line. |
| `/tasks/[taskId]` | 1,273 (1,521) | 1 → 1 | A | Fine. Header panel only. |
| `/issues` | 1,076 (1,515) | 4 → 1 | A | Header panel + HeroCard + list show the same issue three times. Keep the list, critical first. |
| `/issues/[issueId]` | 1,528 (1,649) | 2 → 2 | A | Drop header panel. |
| `/issues/new` | 1,639 (1,994) | 1 → 1 | A | Fine. Long form but every field is used. |
| `/sops` | 1,271 (1,446) | 3 → 1 | A | One table (procedure, version, status, to read). Coloured cards go. |
| `/sops/[docId]` | 1,538 (1,618) | 4 → 2 | A | Procedure and "I have read this". Header panel goes. Published versions stay as they are. |
| `/sops/new` | 2,267 (2,655) | 4 → 2 | A | Template picker and form; use rows, not cards, for templates. |
| `/sops/[docId]/edit` | not measured | ? → 1 | A | Read in code only. Plain form; keep "changes requested" notice. |

## Food and Beverage

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/restaurant` | 1,786 (3,236) | 10 → 3 | A | Follow the approved drawing. `_hubs/hub-page.tsx`: remove the figures strip (each figure is repeated by the card below), cards that only say "Open ...". One main button. Keep the allergen lookup and its "always check" wording. |
| `/kitchen` | 2,060 (3,568) | 11 → 4 | A | As Restaurant: Needs you here, Fridges and freezers, Off the menu, Prep list. "Record a delivery" moves under New. Keep HACCP and allergen wording beside its link. |
| `/bar` | 1,802 (3,378) | 11 → 3 | A | As Restaurant. Keep the age-check (refusals) link and drinks allergen wording. |
| `/bar/refusals` | 1,430 (2,109) | 4 → 1 | B | Record form opens from the main button; list is one table. Keep the legal note. |
| `/kitchen/prep` | 2,268 (1,172) | 5 → 1 | B | "Add a task" and "Close the list" cards become buttons that open the same forms; prep list is one table. |
| `/kitchen/prep/library` | 2,209 (2,617) | 14 → 1 | A | One card per item (14 boxes): one table; edit opens from the row. |
| `/eighty-six` | 1,046 (1,611) | 4 → 1 | A | One list of what is off, one main button; three part-empty cards go. |
| `/allergens` | 2,642 (3,089) | 8 → 2 | A | Look-up box and results. Keep "Always check before serving" exactly where it is. |
| `/allergens/chart` | 1,858 (2,534) | 3 → 1 | A | Table stays as is. Only the header panel goes. Keep both notices. |
| `/allergens/check` | 1,179 (1,542) | 3 → 2 | A | Fine. Safety page: header panel only. |
| `/allergens/dishes` | 2,557 | 4 → 1 | B | Dishes and Sub-recipes in one table with a type filter; "Add a dish" form opens from the main button (seen as head chef). |
| `/allergens/dishes/[recipeId]` | 5,427 (2,215) | 10 → 4 | B | 10 boxes, 5,427 px. Tabs: Approved information (first, with the notice), Ingredients, Cross-contact, Check and approve. The approval steps, their order and all wording stay. Must be tested with a head chef. |
| `/allergens/ingredients` | 3,074 | 3 → 1 | B | One table; "Add an ingredient" opens from the button. |
| `/allergens/ingredients/[ingredientId]` | 4,912 | 5 → 2 | A | 14 questions, each with a long empty reason box: put the four answers and the reason on one line at computer width. Do not hide any question, answer or reason. |
| `/allergens/menus` | 1,510 | 3 → 1 | B | "Add a menu" form opens from the button. |
| `/allergens/suppliers` | 1,586 | 3 → 1 | B | One table; "Add a supplier" opens from the button. This is a third separate supplier list: see C5. |
| `/stock` | 1,820 (2,405) | 5 → 1 | B | Five link tiles repeat the tabs; HeroCard + "9 items" + "£1,252.24" become one line of figures above one table. Ten type pills become one drop-down. |
| `/stock/order` | 1,310 (1,522) | 3 → 1 | A | One table with a Print button. |
| `/stock/deliveries` | 1,534 (1,769) | 5 → 1 | B | `delivery-form.tsx` opens from "Book a delivery"; one table of past deliveries. |
| `/stock/stocktakes` | 1,148 (1,229) | 3 → 1 | A | One table and one button. |
| `/stock/stocktakes/[stocktakeId]` | 1,655 (1,368) | 3 → 1 | A | One count table; summary becomes a line above it. |
| `/stock/waste` | 2,047 (2,623) | 4 → 2 | B | `quick-waste.tsx` stays open (it is the job done here); the week's figures become one line; entries one table. |
| `/stock/costing` | 900 (978) | 2 → 1 | A | Fine. Header panel only. |
| `/stock/suppliers` | 1,461 (1,588) | 2 → 1 | A | One table. See C5. |
| `/stock/suppliers/new` | 1,277 (1,457) | 2 → 1 | A | Fine. |
| `/stock/suppliers/[supplierId]` | 1,635 (1,827) | 3 → 2 | A | Details and items supplied. Header panel goes. |
| `/stock/items/new` | 1,419 (1,935) | 2 → 1 | A | Fine. |
| `/stock/items/[itemId]` | 2,565 (3,336) | 5 → 2 | B | Five boxes: tabs Details, Movements, Suppliers and cost. Archive goes under More. |

## Events

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/events` | 1,603 (1,338) | 8 → 1 | A | One card per day plus HeroCard plus "Next events" panel repeat the next event. One table with a date column. |
| `/events/new` | 2,531 (3,418) | 2 → 1 | A | Long but every field is real. Group the optional fields under short headings; no nested boxes. |
| `/events/[eventId]` | 3,544 (4,305) | 9 → 3 | B | 8 cards, 3,544 px. Tabs: Overview, Function sheet, Menu and readers, Tasks. `menu-section.tsx` allergen wording and `readers-picker.tsx` stay together. |
| `/events/[eventId]/edit` | 2,226 (3,164) | 2 → 1 | A | Fine. Header panel only. |
| `/events/[eventId]/sheet` | 2,180 (2,476) | 3 → 1 | A | Printed document, keep. Fix the broken title (bug 2). |
| `/events/[eventId]/sheet/edit` | 3,568 (6,436) | 11 → 3 | A | 11 boxes: boxes inside boxes in `sheet-lines-editor.tsx`; use one box per section with thin lines. |
| `/events/tasks` | 900 (900) | 2 → 1 | A | Fine. |
| `/events/rooms` | 1,545 (1,948) | 3 → 1 | B | Every room's edit form is open: one table, form opens from the row (`space-form.tsx`). |
| `/events/settings` | 1,655 (2,420) | 5 → 2 | A | Header panel and nested boxes go; Fields and Sheet templates remain. |
| `/events/settings/templates/[templateId]` | 1,313 (1,659) | 1 → 1 | A | Fine. |

## Rooms (housekeeping)

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/housekeeping` | 3,703 (1,082) | 5 → 2 | A | Counts become one line that filters the board; board stays. Five boxes to two. |
| `/housekeeping/assign` | 2,061 (1,071) | 6 → 2 | A | Unassigned rooms and people; per-person cards become table rows. |
| `/housekeeping/lost` | 1,112 (1,560) | 1 → 1 | A | Already plain. Filter button drops to a second line: put on one line. |
| `/housekeeping/lost/new` | 1,167 (1,426) | 2 → 1 | A | Fine. |
| `/housekeeping/lost/[itemId]` | 1,911 | 5 → 2 | B | Item facts first; Return, Dispose and Edit open from buttons (`lost-forms.tsx`). |
| `/housekeeping/rooms/[roomId]` | 3,211 | 7 → 3 | B | Six form cards open at once. Room status and history first; Report fault, Out of order, Note, Edit open from buttons. |
| `/housekeeping/setup` | 5,170 (2,273) | 6 → 1 | B | Tabs Settings, Room types, Rooms; add forms open from buttons (`setup-forms.tsx`). |
| `/housekeeping/setup/rooms/[roomId]` | 1,317 | 3 → 1 | A | Fine. |
| `/housekeeping/setup/types/[typeId]` | 1,237 | 3 → 1 | A | Fine. |

## Spa

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/spa` | 1,621 (1,963) | 4 → 2 | B | A list of three links repeats the tabs; two rows of figures become one line. Two rows of tabs (5 and 9): keep one. |
| `/spa/diary` | 3,372 (2,296) | 7 → 1 | B | Five rows of controls above the diary become two (tabs; date, day/week, therapist/room). New booking form under the diary opens from "New booking". Booking system card moves to Set-up. Diary itself unchanged. |
| `/spa/my-day` | 900 (918) | 1 → 1 | A | Fine. |
| `/spa/bookings` | 1,112 (1,337) | 3 → 1 | A | One table. Fine. |
| `/spa/bookings/[ref]` | 1,524 | 5 → 2 | B | Booking and payment; Move, Cancel under More. |
| `/spa/appointments/[id]` | 1,276 | 4 → 2 | A | Three green main buttons: keep the next step green, the others plain. Consultation and health wording stays. |
| `/spa/waitlist` | 1,579 (1,897) | 2 → 1 | B | Add form opens from the button. |
| `/spa/vouchers` | 1,746 (2,202) | 3 → 1 | B | Look-up on the filter line; "Issue a voucher" form opens from the button. |
| `/spa/treatments` | 11,793 (1,402) | 9 → 1 | B | 11,793 px, 559 controls. One table of treatments; edit from the row. "Who does what" becomes its own tab. Showing only therapists, and one Save = C6. |
| `/spa/packages` | 1,847 | 3 → 1 | B | Edit forms are all open: one table, form from the row. |
| `/spa/setup` | 5,988 (6,567) | 18 → 2 | B | 17 boxes, 5,988 px. Tabs General, Rooms and equipment, Opening hours, Booking, Consultations (`booking-setup-forms.tsx`). Two-step sign-in notice once per tab, not repeated. |
| `/spa/setup/online` | 3,552 (3,459) | 4 → 2 | A | Joins as the sixth Set-up tab; address unchanged. |

## HR and Payroll

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/rota` | 1,777 (4,009) | 2 → 1 | A | Rota grid unchanged. Around it only: "Add a shift" and "Templates" panels under the grid repeat toolbar buttons; open them from there. Practice-mode notice stays. |
| `/rota/range` | 1,453 (1,587) | 2 → 1 | A | Fine; toolbar and one table. |
| `/rota/print` | 1,512 (2,167) | 1 → 1 | A | Print sheet. Leave. |
| `/rota/today` | 1,126 (1,114) | 2 → 1 | A | Two "open rota" links: keep one. Phone layout unchanged. |
| `/rota/me` | 2,500 (2,597) | 7 → 3 | B | Holiday balance is also on Requests: keep there, one line with a link here. "Who's on today" stays. |
| `/rota/week-plan` | 2,787 (3,049) | 4 → 2 | A | Hotel figures shows seven "No figures yet" rows: one sentence until there are figures. Budget table stays. |
| `/rota/planning` | 6,013 (8,354) | 9 → 2 | B | Eight settings cards, 6,013 px: tabs Staffing levels, Rota settings, Opening hours, Events, Tags, Checks. |
| `/rota/leave` | 3,498 (4,912) | 6 → 2 | B | Tabs Record leave, Leave types, Bank holidays. |
| `/rota/absence` | 1,176 (1,433) | 2 → 1 | A | Fine. |
| `/rota/history` | 4,668 (7,297) | 4 → 1 | B | One table, 25 at a time with "Show more". |
| `/rota/notice` | 14,483 (18,509) | 8 → 2 | B | 14,483 px, 8 boxes. One table of late changes, 25 at a time; the notice-window form becomes a small settings panel. Legal wording stays. |
| `/rota/people` | 8,882 (15,180) | 14 → 1 | B | 14 cards, one form per person. One table, one row per person; edit opens from the row (`modules/rota`). Young worker warnings stay in the row. |
| `/rota/takings` | 1,751 (1,943) | 6 → 2 | A | Three one-number boxes become one line; "Connect a till" sentence moves under the table. |
| `/rota/timesheets` | 23,617 (11,600) | 62 → 1 | B | Longest page: 23,617 px, 62 boxes. One table grouped by person, one line per entry: rota, clocked, break, paid, status, Approve, Correct. "Approve all" stays the main button. Break buttons moving behind Correct = C7. |
| `/rota/clocking` | 1,702 (2,176) | 3 → 2 | A | Tablet link and clocking PINs; location wording stays. |
| `/rota/clocking/poster` | not measured | ? → 0 | A | Not shown in either crawl ("Page not found" for owner and general manager); read in code. Print sheet: leave. |
| `/rota/shifts/[shiftId]` | 1,383 (1,953) | 3 → 2 | A | Shift facts and actions; header panel goes. |
| `/staff` | 1,677 (1,708) | 2 → 1 | A | One table with department and onboarding columns. Eight tabs in one row: put Pay, Sickness pay and HR access log under "Pay and personal" at the end. |
| `/staff/[membershipId]` | 3,818 (4,269) | 10 → 2 | B | Ten boxes. Tabs Details, Onboarding, Qualifications and skills, Pay and personal. Personal details and Pay each show the same two-step message: show once. |
| `/staff/skills` | 4,191 (4,176) | 3 → 1 | A | Table stays. |
| `/staff/competency` | 4,920 (5,822) | 4 → 1 | B | Five one-number tiles become one line; filter card becomes one line; table stays. |
| `/staff/competency/setup` | 3,378 (4,263) | 4 → 1 | B | Two tabs: Requirements by role, Qualifications list. |
| `/staff/onboarding` | 1,380 (1,548) | 2 → 1 | A | One table. |
| `/staff/new-starters` | 1,467 (1,937) | 4 → 1 | A | One table with progress; card per person goes (`new-starter-card.tsx`). |
| `/staff/reports` | 14,291 (20,193) | 13 → 1 | B | 13 reports on one page, 14,291 px. One report at a time chosen from a list; downloads stay on each. |
| `/staff/pay` | 911 (950) | 2 → 1 | A | Only the two-step gate was seen. Gate wording stays. Content: apply the page rules when it can be seen. |
| `/staff/pay/sickness` | 919 (954) | 2 → 1 | A | As above. |
| `/staff/hr-log` | 949 (987) | 2 → 1 | A | As above. Never shorten what is logged. |

## Safety and Compliance

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/food-safety` | 4,535 (6,646) | 8 → 2 | B | Header panel + HeroCard + one card per fridge + seven days of readings. One table "Today" with an input per row (on a phone, one row each), then "Last 7 days" as a second tab. Keep limits, corrective action and the "do not certify" sentence. |
| `/food-safety/cleaning` | 3,383 (4,622) | 6 → 1 | B | Tabs Today, Signed off, Schedule. Missed jobs stay first on Today (`cleaning-signoff.tsx`). |
| `/food-safety/deliveries` | 2,424 (3,012) | 3 → 1 | B | Check form opens from "Record a delivery"; one table of checks. See C5. |
| `/food-safety/equipment` | 2,131 (4,188) | 4 → 1 | B | `equipment-add-form.tsx` opens from the button; one table. |
| `/food-safety/haccp` | 1,133 (1,491) | 3 → 1 | A | One list of plans. Keep the notice. |
| `/food-safety/haccp/[planId]` | 2,599 (3,331) | 7 → 3 | A | Plan document; flatten boxes inside boxes. Wording untouched. |
| `/food-safety/haccp/[planId]/edit` | 7,198 (10,104) | 13 → 4 | B | 7,198 px, 13 boxes. Tabs or a side list per step in `haccp/plan-builder.tsx`. The "Starting point" notice is printed twice: show it once, above the form. Save bar covers the text: leave room. Unsaved work must survive changing tab. |
| `/food-safety/haccp/[planId]/v/[versionNo]` | 2,186 (2,641) | 4 → 3 | A | Published version: header panel only. |
| `/food-safety/suppliers` | 1,914 (2,334) | 3 → 1 | B | Add form opens from the button; one table. See C5. |
| `/food-safety/suppliers/[supplierId]` | 3,559 (4,609) | 7 → 3 | B | Tabs Details, Certificates, Deliveries. |
| `/food-safety/records` | 8,054 (14,129) | 4 → 1 | B | 8,054 px (14,129 on a phone). Tabs per record type on screen; Print and Download must still include every record. |
| `/audits` | 2,470 (3,168) | 5 → 2 | A | HeroCard repeats Due soon. Due soon and Past audits; "Start an audit" is the main button. |
| `/audits/actions` | 913 (976) | 2 → 1 | A | Fine. |
| `/audits/actions/[actionId]` | 1,876 (1,942) | 4 → 2 | A | Action facts and history; header panel goes. |
| `/audits/runs/[runId]` | 1,617 (1,833) | 3 → 2 | A | Fine; `audit-runner.tsx` uses lines between questions. |
| `/audits/templates` | 1,368 (1,692) | 6 → 1 | A | Boxes inside boxes: one table. |
| `/audits/templates/[templateId]` | 5,551 (7,098) | 13 → 2 | A | 13 cards, one per question: compact rows, opened to edit (`template-editor.tsx`). |
| `/audits/templates/new` | 1,851 (2,217) | 3 → 2 | A | Fine; header panel goes. |
| `/regulatory` | 1,495 (2,643) | 13 → 2 | A | 11 cards all saying "Not monitored yet": one table (area, status, last checked). Legal wording stays on top (`area-card.tsx`). |
| `/regulatory/[category]` | 1,072 (1,427) | 2 → 1 | A | Fine. |
| `/regulatory/item/[id]` | not measured | ? → 4 | B | Read in code only: up to 8 panels. Facts, plain-English reading and notices first; Assessment, Duties open; Versions, Checks, Sightings, History in one "Record" tab. Nothing removed. |
| `/regulatory/licences` | 1,549 (2,056) | 8 → 1 | A | Header panel repeats the list; five cards in three groups become one table with a renewal column. |
| `/regulatory/licences/[id]` | not measured | ? → 2 | A | Crashes now (bug 1), so not seen. |
| `/regulatory/martyns-law` | 2,038 (2,537) | 5 → 3 | A | Header panel only. Keep every notice and form. |
| `/regulatory/settings` | 1,222 (1,568) | 2 → 1 | A | Fine. |
| `/maintenance` | 1,165 (1,577) | 4 → 1 | A | Header panel + HeroCard + list repeat the same job. One table, late first. |
| `/maintenance/[jobId]` | 2,161 (2,507) | 5 → 3 | A | Job, Updates, Costs. Header panel goes. |
| `/maintenance/new` | 1,441 (1,641) | 1 → 1 | A | Fine. |
| `/maintenance/equipment` | 1,429 (1,542) | 2 → 1 | A | One table. |
| `/maintenance/equipment/new` | 1,546 (2,193) | 1 → 1 | A | Fine. |
| `/maintenance/equipment/[assetId]` | 2,320 (3,097) | 4 → 3 | A | Details, Services, Jobs. |

## Reports and Manager Assistant

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/reports` | 2,783 (6,904) | 30 → 5 | A | 25+ cards each with Open and Download. One table per group: report, what it covers, problems, Open, Download (`modules/reporting/components/hub-card.tsx`). Plus "Figures by area" from the approved plan. |
| `/reports/summary` | 4,713 (6,571) | 36 → 4 | B | 36 boxes; many figures appear in both a small box and the "Compared with previous" table. Keep the table. Tabs Operations, Food safety, Team, Costs. Download still covers all. |
| `/reports/performance` | 2,361 (3,738) | 5 → 3 | A | Filters on one line; boxes in `performance-block.tsx` flattened. |
| `/reports/[key]` | 3,392 (4,418) | 17 → 3 | A | Four one-number cards become one line; short two-column tables sit side by side. Print unchanged. |
| `/assistant` | 1,261 (1,523) | 2 → 2 | A | Drop header panel. Keep "check before you act" and mode notices. |
| `/assistant/copilot` | 1,487 (1,841) | 3 → 2 | A | Nearly the same page as Manager Assistant. Merging = C4. |
| `/assistant/log` | 956 (1,015) | 1 → 1 | A | Fine. |
| `/assistant/settings` | 1,904 (2,322) | 5 → 2 | A | Tiles become one line. Keep all limits and notices. |

## Settings

| Address | Height now (phone) | Boxes now → after | Label | What to do |
|---|---|---|---|---|
| `/settings` | 1,278 (2,084) | 3 → 2 | C | Title says only "Settings" on every tab: use the tab's name. Dashboard card (extra Overview cards) does nothing useful once the new Home has Customise: remove = C8. |
| `/settings/locations` | 2,491 (3,913) | 4 → 1 | B | One table; edit from the row. |
| `/settings/people` | 8,511 (8,819) | 5 → 1 | B | 8,511 px. One table with search, 25 at a time; `invite-form.tsx` opens from "Invite". |
| `/settings/people/[membershipId]` | 2,963 (3,901) | 10 → 3 | B | Ten boxes, each with its own Save. Tabs Details, Access, Departments, Leaving. Keep each Save. One Save for all = C6. |
| `/settings/people/import` | 1,026 (1,118) | 2 → 1 | A | Fine. |
| `/settings/people/deleted` | 963 (1,051) | 2 → 1 | A | Fine. |
| `/settings/roles` | 1,916 (2,044) | 4 → 1 | A | "Job positions" link card becomes a second tab; one table. |
| `/settings/roles/[roleId]` | 5,961 (8,896) | 6 → 2 | A | Six boxes, 5,961 px. One table of permissions with group headings. Every permission and its explanation stays. |
| `/settings/roles/positions` | 6,897 (11,440) | 3 → 1 | B | An open form per position: one table, edit from the row. |
| `/settings/modules` | 3,948 (6,382) | 26 → 1 | A | 26 boxes. One table: module, what it does, plan, switch. "Your plan" and "Switch on only what you need" become one line. |
| `/settings/modules/departments` | 4,083 (11,545) | 12 → 1 | A | Ten cards of 16 ticks: one grid, departments across, modules down. Keep one Save per department, or one Save = C6. On a phone, one department at a time. |
| `/settings/integrations` | 2,852 (4,174) | 12 → 1 | C | 12 boxes; one table (`connection-card.tsx`). Seven "Test ... (mock, test only)" rows: hide from customers = C9. |

## Not covered

- Pay, sickness pay and the HR log: only the two-step sign-in screen was seen.
- Taventra Console (`/admin`) is for Taventra staff, not customers; first sign-up (`/onboarding`) and the public site were not reviewed.
- Role homes seen: kitchen, housekeeping and spa managers, general manager area pages, and staff. Staff home: "Your next shifts" and "Today's shift" overlap on a computer; no change suggested, since staff home takes colours only.
