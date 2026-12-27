# Sunrise Phone Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** the owner approved the pictures on 27/12/2026. This plan waits for the owner's approval; no app code changes before it.

**Goal:** On a phone, Taventra opens on 3D tiles in the Sunrise colours, and a tile opens that area's pages as a list with a 3D symbol each.

**Architecture:** Below 768 px only. The tiles and lists are a new drawing of the menus the app already works out (`loadMenus`), so nobody sees a page they could not open before. The 3D symbols are small picture files made once by a script. No database change, no new package, no paid service.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, next-intl, Vitest.

**Spec:** the approved pictures in `docs/superpowers/plans/2026-12-27-sunrise-phone-drawings/`, and "What stays and what moves" below.

**Where:** branch `claude/phone-sunrise`, cut from the live version f7c93cc, apart from the Finance work, so either can go live first.

## What stays and what moves

A phone keeps everything it can do today. These things move:

| Today on a phone | New place |
|---|---|
| New | A word beside "Today" on Home, and the first line of Menu. Other pages keep it in their header |
| Account, settings, switch business, sign out | The initials circle at the top left (managers and staff), and the Settings tile |
| Manager Assistant | The star button at the top right, for people who may open it |
| Needs you: three urgent jobs under each word | One card with the three numbers. It opens My work, which has the full list. **One more tap to a job** |
| Greeting, date and figures | "Home" with the property under it; the figures are the second card |
| Today box (Plan, On shift or Jobs by area) | Under the cards |
| Cards a person added with Customise | Under the cards, in the person's order |
| "Getting started" and "figures cover the whole property" notes | Between the tiles and "Today", when they apply |
| A person's own Home photo | Computers only; the phone shows the Sunrise colours |
| Staff: briefing text and its confirm button | The briefing card opens the briefing, where the button is. **One more tap** |
| Staff: to-do list | One card with the two numbers. It opens Checklists, or Tasks when only tasks are due. **One more tap** |
| Staff: quick buttons | The tiles, which hold more of them |
| Staff: what is waiting, and cards they added | Under the cards |

Not changed: computers and tablets, every form, table and record page, the rota, who can open what, notifications, offline work. A department manager keeps their department page as Home and gets the new header, Menu and lists.

## Global Constraints

- Every rule of this design sits below 768 px. A picture of the same page at 1280 px before and after must be identical.
- Colours are Sunrise tokens in `globals.css`, light and dark. No yellow. The logo is not changed.
- Words, numbers and links are real data. Nothing to show: say so; a failed read: "could not be loaded" with a retry. Never a zero in its place.
- Tiles, rows and buttons are at least 44 × 44 px. Text contrast at least 4.5:1. Symbols are decoration (`alt=""`); the name is always written.
- Tile and row pages come from `loadMenus` / `buildNav`; no second list of permissions, and no role names.
- British English through `src/messages/en-GB.json`. "Manager Assistant" only. No phrase that promises safety or compliance.
- Everything still works before JavaScript loads: a tile links to `/more`, a card to its page.
- Symbols: WebP, light and dark, at most 12 KB each; all pictures on Home together at most 150 KB in one theme.
- `prefers-reduced-motion`, `prefers-contrast` and `forced-colors` are respected.

## Exact values from the pictures

- Side space 24 px (16 px up to 400 px wide). Tiles: 3 across, 100 px high, 8 px apart, 14 px corners, symbol 44 px high, name 14 px / 600.
- Header: 44 px circles, title 24 px / 600, property 13 px / 500. Glow on Home and Today: circle from the top right, `--phone-glow-1..3` = `#d8bfd8 #ffd3b6 #fff4e3` (dark `#432f49 #4a2d2b #33231f`).
- Cards: 160 × 188 px (140 px wide up to 400 px), 14 px corners, swipe sideways with snap. Mauve `#f3e6f3`, cream `#fff1dc`, peach `#f2b79a` (dark `#3d2c44 #4a2f28 #f2b79a`). Number 44 px / 600.
- Rows: at least 80 px high, 10 px apart, symbol 52 px, name 16 px / 600, line under it 14 px. Fixed heights in the pictures become minimum heights, so larger text never gets cut.
- Bottom bar: the capsule stays where it is; solid surface instead of clear glass, open tab solid plum `#7b3f66` with white (dark `#e6a9ce` with `#2b1524`), as in the pictures.

## Review Focus

1. A person with two permissions: two tiles, no empty places, no heading over nothing.
2. Text at 200% and long names ("Safety & Compliance", a 40-letter property): nothing cut, nothing sideways.
3. Going back: tile, page, phone's Back button returns to where they were; Escape and "Back" return focus to the tile.
4. No signal, or symbols that fail to load: names and links still work, and nothing jumps.
5. Cards at the edge: reachable by keyboard and screen reader, and the last card is not behind the bar.

---

## Stage A: the look, on Home and Menu

### Task 1: The 3D symbols

**Files:** Create `scripts/phone-icons/{engine,icons,render}.mjs` (from the approved drawings' source), `public/phone-icons/{light,dark}/<key>.webp`, `src/components/app-shell/phone-icon.tsx`, `src/components/app-shell/phone-icon-map.ts` + `.test.ts`.

**Produces:** `PHONE_ICONS: Record<string, IconKey>` keyed by the menu's page key; `<PhoneIcon name={IconKey} size={44 | 52 | 74} />`, which draws the light and the dark file and shows one by theme.

- [ ] Give menu pages their key: `NavItem.key?: string`, set in `buildMenus` and `settingsLinks`.
- [ ] Failing test: every page key the menus can produce, each settings page, tile and card has an entry in the map; every entry has both files; each file is at most 12 KB.
- [ ] About 40 symbols are drawn. Draw the missing ones in the same silver, peach and mauve, about 35, so that no list shows the same symbol twice (same test).
- [ ] Look at the whole sheet in light and dark at real size; redraw any that cannot be recognised at 44 px. Tests pass; commit.

### Task 2: Header and bottom bar

**Files:** Create `phone-top.tsx` + test. Modify `phone-header.tsx`, `phone-bar.tsx`, `app-shell.tsx`, `globals.css` and their tests.

**Produces:** `<PhoneTop title back? avatar? search? notifications? assistant? property />`, used by Home, Today, Menu and the lists. Other pages keep today's header with the same round buttons.

- [ ] Failing tests: the assistant button only for people who have that page; one property shows its name without an arrow; the initials open the account menu with sign out in it; the bar's open tab has `aria-current`, and its number is read out.
- [ ] Build; measure contrast of every new pair; browser 320, 360 and 440 px, light and dark. Commit.

### Task 3: Tiles, Menu and area lists

**Files:** Create `phone-tiles.tsx`, `phone-area-list.tsx` + tests, `phone-tiles-shape.ts` + `.test.ts`. Modify `phone-menu-sheet.tsx`, `en-GB.json` (`app.menus.lines.<page>`: one short line for each of the 80 pages).

**Produces:** `managerTiles(menus, { departments, settings, allPages }): Tile[]`, where `Tile = { key, label, icon, href, opens: MenuKey | "settings" | null }`; an event that opens the sheet at an area from a Home tile.

- [ ] Failing tests: the twelve tiles in the pictures' order for an owner; an area without pages has no tile; an area with one page opens that page; Departments appears once; every page has a line of at most 38 letters, and none is the page's own name.
- [ ] Menu shows New, the tiles, then Manager Assistant and Help. An area opens its list with headings, Back and Search. Settings opens as today with the account in it.
- [ ] Focus, Escape, Back, scroll lock and the no-JavaScript link are tested as they are for the present sheet. Commit.

### Task 4: Manager Home

**Files:** Create `_home/phone-home.tsx`, `_home/phone-cards.tsx`, `_home/phone-cards-shape.ts` + tests. Modify `_home/home.tsx`, `_home/band.tsx`, `_home/needs-you.tsx` (their present phone parts go), `home.test.tsx`.

**Produces:** cards `needs` (total and three groups from `groupWork`), `figures` (the first three of `FIGURES`, reused), `briefing` (today's briefings, only with that module). The reads are the ones Home makes today, plus one small one for the briefing.

- [ ] Failing tests: total = the red number = My work; "not recorded" and "could not be loaded" are shown as words; no briefing today says so; no Briefings module, no card; a person's added cards still show in their order.
- [ ] Build; browser at 320, 360 and 440 px, light and dark, real demo data; axe 0; 1280 px picture identical. Time to first picture on a slow phone no worse than today, measured before and after. Commit.
- [ ] **Independent review. Pictures from the real app to the owner, beside the approved ones.**

## Stage B: staff, and everywhere else

### Task 5: Staff Today

**Files:** Create `staff-home/phone-tiles.ts` + test, `staff-home/phone-today.tsx`. Modify `staff-home.tsx`, `staff-cards.tsx`, `phone-tabs.test.ts`.

**Produces:** `staffTiles(model, pages): Tile[]` in the pictures' order (Clock, Tasks, Briefings, Handovers, Requests, Allergy check, SOPs, Issues, 86 board), then any other page of theirs that has no tab; more than twelve ends with "All pages".

- [ ] Failing tests: only their own pages; the shift card uses the shift as announced, with the clock button only where the present card has it; a tablet-only clock says so; "No shift today"; confirming a briefing still works from the card's page.
- [ ] A computer or tablet keeps the present staff Today. Browser as Task 4 with a staff sign-in; clock in and out, a checklist offline and back. Commit.

### Task 6: The other phone pages

**Files:** Modify `more/page.tsx`, `search`, `notifications`, `inbox`, `me`, `departments/_lib/department-home.tsx`: header, tiles or rows only, no change to what they do.

- [ ] All pages, Me and Search use the new rows and round header buttons. A department manager's Home has the new header.
- [ ] Walk 25 pages from every module at 360 px in both themes: no sideways scrolling, nothing behind the bar. Commit.

### Task 7: Finish

- [ ] DESIGN_SYSTEM.md: a phone section with these values; the rules it changes ("no symbols", the clear glass bar) say "from 768 px" or name the new one. CHANGELOG, ARCHITECTURE decisions table, help guides that describe the phone menu, and their pictures.
- [ ] `e2e/` specs that use the phone menu follow the new names.
- [ ] Format, lint, types, all Vitest tests, build; the phone specs on the local app; larger text, more contrast, reduced motion; leak check 0.
- [ ] **Independent review of the whole branch; fix; pictures to the owner. Then ask before publishing.** Publishing uses the one roll-back step and needs no database change.

## Cannot be checked here

A real iPhone or Android phone. The owner should open Home, a tile, the cards and the bar on their own phone before real managers use it.
