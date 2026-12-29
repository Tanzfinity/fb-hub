# Sunrise: a simpler, tidier Taventra Hub

**Status:** approved by the owner: look, layout and menus 23/12/2026; this document, with T1–T6 of §10, 24/12/2026. Being built on the side branch; nothing is live.

**Drawings:** canvas "Taventra Hub: simpler layout", page "Sunrise, chosen" (light and dark, computer and phone).

## 1. Why

The owner finds the app "very messy and very hard to work with". A survey of the running app on 23/12/2026 agrees:

- Home was 5.8 screens long, and the header alone was about 320 px tall.
- My work appeared twice in the menus.
- The same jobs were counted four ways, giving 50, 67, 95 and 15.

**It has worked when** a manager opens the app, sees on one screen what needs them and what is on today, and reaches any page from a word menu in two clicks.

## 2. Goals and limits

**Goals:** one short Home; one place for work that needs the person; menus in plain words; one calm look on every page; one count that agrees everywhere.

**Not part of this:** new features, database changes, the public website, guest booking pages, sign-in, prints and emails, and the staff phone layout.

**It has failed if** a page can no longer be found, a permission widens, a record or saved layout is lost, or an error is shown as "0" or "All clear".

**Must stay the same:** the logo; the department colours (the rota grid's other colours follow Sunrise since the owner's change of 24/12/2026, section 8); every record, feature and permission; the wording that the product does not guarantee compliance; practice mode always labelled.

## 3. Approaches

| | What it means | Trade-off |
|---|---|---|
| **A. New shell on the current foundations (chosen)** | New menus, Home and My work, built from the data, access rules and forms that exist today. The other pages change through the shared colours and components. | Most benefit for the least risk. Many tests need updating. |
| B. New colours only | Repaint, keep the layout. | Quick, but the app stays hard to use. |
| C. Rebuild every page | Redraw each page by hand. | Months of work, and risks behaviour that is already tested. |

## 4. Layout

### Computer header, two rows

1. Logo, property picker, search ("Search pages, people and records"), New, My work with a red number, Manager Assistant, the person's name (account menu).
2. Home, Operations, Food & Beverage, Events, Rooms, Spa, HR & Payroll, Safety & Compliance, Reports, and All pages on the right.

Links are words only, at least 44 px high, with a 3 px line under the open one. An open menu is a full-width panel of words in columns with small headings. A menu with nothing in it for that person is not shown. Below 1024 px wide the second row becomes one "Menu" button, so nothing scrolls sideways.

### Menus

> Changed 29/12/2026 (owner): some pages moved, joined the menus or changed name. The list in force is `src/components/app-shell/menu-map.ts`; see CHANGELOG, "Menus and modules put in order".

| Menu | Columns |
|---|---|
| Operations | **Every day:** Checklists, Tasks, Handovers, Briefings. **Problems and repairs:** Issues, Maintenance, Equipment. **Guides:** SOPs, Departments |
| Food & Beverage | **Service:** Restaurant, Kitchen, Bar & drinks, Prep list, 86 board. **Menus and allergens:** Recipes & allergens, Allergy check, Staff menus, Recipe costing. **Stock:** Stock & ordering, Deliveries, Stocktakes, Waste, Suppliers |
| Events | Events and function sheets, Events calendar (added 25/12/2026), My event tasks, Event rooms |
| Rooms | Housekeeping, Assign rooms, Lost property |
| Spa | **Spa day:** Spa dashboard, Diary, My spa day, Bookings, Waitlist. **Spa set-up:** Treatments, Packages, Vouchers, Spa settings |
| HR & Payroll | **Rota:** Rota, Week plan, Labour & budgets. **Time and leave:** Requests, Clock in and out, Timesheets, Absence report. **Team:** Staff, New starters, Skills matrix, Qualifications. **Payroll:** Pay & payroll, Sickness cost, HR access log |
| Safety & Compliance | **Food safety:** Food safety, Cleaning, Delivery checks, HACCP plan, Inspection records. **Audits:** Audits, Audit actions. **Law and licences:** Regulatory, Licences, Martyn's Law |
| Reports | All reports, Performance summary, Workforce reports, Takings |
| All pages | Pinned by you, then every menu above, then Settings: Properties & departments, Settings & permissions, Integrations, Help |

Each link follows the access rule its page already has. The page checks again when it opens.

### The approved picture (owner, 24/12/2026)

The owner: "The layout and colours have to look the same as the photo attached. Exactly the same tone and everything like in the photo. Do not improvise at all." The Sunrise drawings are therefore binding wherever this document says something else: lettering is Inter, the Home band runs from top to bottom, statuses are plain bold words, and lists have no symbols. Three things differ on purpose: the real logo keeps its own colours, the demo account shows its notice bar, and Manager Assistant is added to the phone menu.

### Phone (managers)

Header: leaf, property, Search, New. Bottom bar: Home, My work with its number, Rota, Menu. Menu is a plain list of areas; each opens its grouped pages with "Back to menu". Manager Assistant, All pages, Settings and Help sit at the foot. If someone has no Rota, that tab is left out. Staff keep their own four tabs.

## 5. Home

1. **Top band:** greeting, date, Customise, and four figures: on shift now, checks done today, covers forecast, operational health. Phones show the first three.
2. **Needs you:** three equal boxes, Checks, To approve and Team. Each shows the three most urgent and "See all". Phones show them as tabs.
3. **Today:** Plan; On shift, with those who finished; Jobs by area ("2 to do" or "All clear").

A figure the person may not see, or whose module is off, is left out. A figure that fails to load says so and offers another try.

The new Home starts for everyone with this standard layout. Every card on today's Overview can still be added under Today through Customise. Old arrangements stay saved, unused, so going back is possible. A new business still sees "Getting started" at the top until it is finished.

People who run one department keep their department home, with the same boxes as the approved Kitchen picture and without the two link-only boxes (T2). Staff keep their own home, which takes the new colours only.

## 6. My work

Tabs: All, Checks, To approve, Team, Waiting on others, Updates.

| Group | What goes in |
|---|---|
| To approve | Leave, availability, shift claims and swaps, timesheets, SOP and allergen reviews, checklist countersigns, handovers to acknowledge, audit, stocktake and refusal reviews, online spa requests |
| Team | Certificates and qualifications, new starter check-ins, missing clock-ins or clock-outs, shifts still open |
| Checks | Everything else that needs doing, such as checks, readings, tasks, issues, repairs, stock, events and spa |

- **One list, one count.** Home, My work and the red number use the same list and the same grouping. Snoozed items are not counted.
- **Leave has Decline and Approve** on the row. "Add a note or ask a question" opens today's full form. "Select several" uses today's bulk leave approval.
- **Everything else opens** the page where it is decided today. No new way to decide anything is added.
- **Order:** most serious first, then late, then oldest.
- The Action Centre and Approvals pages stay, reached from My work and from old links. Snooze, owner and settings stay on the Action Centre.

## 7. Clean pages

The owner, 23/12/2026: "I don't want unnecessary cards, everything on the SaaS should look clean and easy to navigate."

On the demo business the 177 pages hold about 1,020 boxes. The target is about 270. Each page's change is listed in `docs/redesign/sunrise/clutter.md`.

1. One plain title and at most one short line. No banner panel.
2. One main button; the rest are plain or under More.
3. One row of tabs, one line of filters, one way back.
4. At most four boxes on an overview, one on a list and three on a detail page. Never a box inside a box. Home is the exception, with its six approved boxes.
5. A number appears once, above the list it counts. No box for one number, one sentence or one link.
6. Things of the same kind share one table. Edit opens from the row, Add from the button.
7. A page longer than two screens gets tabs, or 25 rows and "Show more". Prints and downloads still hold everything.
8. An empty list is one sentence. Safety, allergen, legal, permission and practice-mode wording stays beside what it covers.

Moving something to a tab, a row or a button is part of this design. Removing something is not, unless it is agreed in section 10.

## 8. Colours

| Use | Light | Dark |
|---|---|---|
| Page | `#FFFBF7` | `#1e141b` |
| Boxes | `#ffffff` | `#2a1d26` |
| Soft surface | `#FFF4EC` | `#33242e` |
| Edges | `#f0ddd6` | `#4a3642` |
| Field borders | `#8a7380` | `#a48a99` |
| Text | `#3f2434` | `#f8ecee` |
| Quieter text | `#6c5663` | `#cbb3bf` |
| Links and main buttons | `#7b3f66`, hover `#63304f`, white text | `#e6a9ce`, hover `#f0c1dd`, text `#2b1524` |
| Header | `#FFF4E3` | `#241820` |
| Home band | `#FFF4E3` → `#FFD3B6` → `#D8BFD8` | `#33231f` → `#4a2d2b` → `#432f49` |
| Box strips: peach, mauve, cream | `#FFE4D1`, `#F3E6F3`, `#FFF1DC` | `#4a2f28`, `#3d2c44`, `#40331f` |
| Late or outside a limit | `#b42318` | `#ffb3ab` |
| Red number | `#c42b23`, white text | same |

- Text is at least 4.5:1 and field borders at least 3:1, checked by automatic tests.
- On the Home band, text uses the main text colour only: quieter text is 3.93:1 and red text 3.87:1 at its mauve end, which is too faint.
- Colour never carries meaning alone; a word always goes with it.
- Boxes have 14 px corners and buttons 10 px, both at least 44 px high where they can be pressed.
- Sunrise applies inside the signed-in workspace and the account page only. Every other page, and everything printed, keeps its current colours. Error and "Page not found" screens inside the workspace keep the menus and Sunrise.
- **Changed by the owner, 24/12/2026** ("add Sunrise to rota grid, spa diary"): the rota grid and the spa diary follow Sunrise too, light and dark, from the values above or a mix of two of them. Department colours stay exactly as each business set them, and printed rotas do not change. Before this, the rota grid kept its old colours.

## 9. Points for the owner to check

These follow from the approved drawings, but change what people see:

1. **The red number** counts work that needs the person. Unread notifications no longer add to it; they show as a number on the Updates tab. Today the number is approvals plus unread notifications.
2. **The bell and the Regulatory button** leave the header. Notifications are in My work, under Updates; Regulatory is in Safety & Compliance. Phone alerts do not change.
3. **Today's page** leaves the menu, because Home now does that job. Its address still works.
4. **Area dashboards** no longer open from the menus. Their figures show in Reports under "Figures by area". Old links still work.
5. **Header pictures:** Home starts with the Sunrise band. Anyone who chose a picture can switch it back on in Customise. No picture is deleted. The nine drawn pictures are redrawn in the Sunrise colours (24/12/2026; not live until the owner has seen them): same scenes, white text at 4.5:1 or more wherever it sits.
6. **More pages in the menus:** pages such as Waste, Waitlist and Licences were only reachable from inside other pages. They now show, only to people already allowed to open them.
7. **"Checks" also holds repairs, tasks and stock,** as it is the group for everything that is not an approval or about the team.

## 10. Tidying that removes or changes something

These need the owner's yes, because something disappears or works differently.

| | Change | Recommendation |
|---|---|---|
| T1 | My details, on a computer: remove the long "Everything else" list, which repeats All pages | Yes |
| T2 | Department pages: remove two boxes that only hold links now in the menus, and show empty boxes as one line | Yes |
| T3 | Timesheets: break buttons open from "Correct", one more click. The break length stays in the row | Yes |
| T4 | Spa "Who does what": list therapists only to start with, and one Save for the page | Yes |
| T5 | Settings: remove the Overview cards setting, once the new Home is shown to cover it | Yes |
| T6 | Integrations: hide the seven test-only connections from customers | Yes |
| T7 | Join the two Manager Assistant pages | Not now: who may see what must be checked first |
| T8 | Join the three supplier lists and two delivery lists | Not now: it changes stored records. Name each one clearly instead |
| T9 | Close the old Today and area dashboard addresses | Not now: old links and notifications use them |

## 11. Decisions left to the builder

File layout, how the menu panel animates (none when reduced motion is on), and the exact wording of empty and error messages, in British English.

## 12. Safety and rollout

- Everything is built on the side branch `claude/sunrise-simpler-app`, taken from the live version `0a289be`. The live app does not change until the owner says so.
- No database change, setting, secret or paid service is needed.
- Going back after publishing is a normal roll-back: no data has to be converted.
