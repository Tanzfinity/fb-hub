# Phase A: easy to use — implementation plan

> For the implementer: work through it with superpowers:executing-plans (native, no subagents). Steps use checkboxes.

**Goal:** make the app easier to find your way around and to use, as approved by the owner on 17/12/2026.

**Architecture:**
- Most of the work is in the app shell (`src/components/app-shell`). Pages stay where they are; the shell regroups and links to them.
- There are two small database changes: a search function and notification settings.
- Each release ships on its own, in this order: A1 header, A2 search, A3 "+ New" and breadcrumbs, A4 My work, A5 help and settings.

**Tech stack:** Next.js 16 App Router, next-intl (en-GB), Supabase (RLS), Vitest, SQL suites on the local harness, Playwright scripts for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-17-app-audit-and-proposal.md` §3 (U1–U10) and §4 Phase A. Owner approval, 17/12/2026: "I approve Phase A and yes go from 9 header to 6. Also I want Events to be as a separated header not integrated in Food and Beverage."

## Global constraints

- Behaviour changes are only those listed in this plan. Anything else needs the owner first (rule of 12/12/2026).
- Hiding a link is never a security control. Permissions, modules and RLS still decide access; every new server read goes through `getWorkspace()` and RLS.
- Keep the Taventra logo, the area colours, the rota department colours and every "does not guarantee compliance" line.
- No HR, pay or spa consultation data in search, My work or notifications text.
- British English; all strings in `src/messages/en-GB.json`.
- Check every changed screen at 360 px and 1440 px, light and dark: 0 axe violations and no sideways scrolling.
- Live database: one migration at a time, with owner approval at the time. On live, run only the touched suite, `catalogue_test.sql` and `table_grants_test.sql`.
- Push to both branches with the leak check.

## Review focus

1. **A person with very few permissions** (frontline staff, one module) must still see a sensible header, search, "+ New" and My work: no empty menus and no links to pages that refuse them.
2. **Search terms with `%`, `_`, quotes or 80+ characters** are treated as plain text. Escape them, as `likeTerm` does today.
3. **A business with Events switched off** must show no Events area, and must not leave a gap or a stray colour in the header.
4. **Saved pins pointing to a page the person can no longer open** (module switched off, role changed) are dropped silently.
5. **Quiet hours that cross midnight** (22:00–07:00) are worked out in Europe/London time, including across the clock change.

---

## A1. Header: 7 areas with Events on its own; Overview and Today as tabs; personal pins

**What changes for people:**
- **Header buttons, 9 → 7:**
  1. Operations: Briefings, Assistant, checklists, handovers, tasks, issues, Action Centre, approvals, departments, SOPs.
  2. Food & Beverage, without Events.
  3. **Events** (new, on its own).
  4. Rooms & Spa: Housekeeping, Lost property and the Spa pages.
  5. People & Pay: Rota, Requests, Clock, Timesheets, Staff, Labour and Pay.
  6. Safety & Compliance: Food safety, HACCP, Audits, Maintenance and Regulatory.
  7. Reports.
- The logo and the pinned Overview are the home page.
- **The Regulatory button goes;** Regulatory sits in the Safety & Compliance menu and keeps its count.
- **Overview and Today become two tabs** at the top of the home page. Today leaves the pins and the menu. Its address and content stay the same.
- **Pins:**
  - Each person chooses up to 6 pinned pages (Customise pins).
  - Defaults are Overview, My work (once A4 is done; Approvals until then) and Rota, filtered to what the person can open.
  - Saved in the existing personal preferences store (`member_preferences`, surface `shortcuts`), so **no migration** is needed.
- **Recently visited:** the last 5 pages show in the jump box, kept in the browser only.
- **Colours:** Events takes the freed Briefing amber. Rooms & Spa uses the Rooms teal; People & Pay the People violet; Safety & Compliance the Safety green.

**Files:**
- Modify:
  - `src/components/app-shell/nav-model.ts`: a new `NavGroupKey` `"events"`, with the Events page moved from `fnb` to `events`.
  - `src/components/app-shell/header-areas.ts`: new `HeaderAreaKey` set, order, sources and colours.
  - `src/components/app-shell/needs-you.ts`: `event_*` kinds go to `events`; `briefing_unread` goes to `operations`; `reg_*` goes to `safety`.
  - `header-labels.ts`, `more-sections.ts`, `phone-areas.tsx`, `app-shell.tsx` (pins), `jump-box.tsx` (recent), `regulatory-button.tsx` (removed from the header).
  - `_dashboard/header.tsx` and `your-areas.tsx`.
  - `src/app/app/[orgSlug]/page.tsx` and `today/page.tsx` (tab row).
  - The messages file.
- Create:
  - `src/components/app-shell/home-tabs.tsx`
  - `src/components/app-shell/pins.ts`: `pinsFor(pages, savedKeys, defaults) → NavItem[]`, pure.
  - `src/components/app-shell/pins-editor.tsx`
  - `src/components/app-shell/recent-pages.ts`: `rememberPage`, `recentPages`; localStorage inside try/catch.
- Tests: next to each file.

**Steps:**
- [ ] **Failing tests:**
  - `header-areas.test.ts`: the order is `["operations","fnb","events","rooms","people","safety","reports"]`.
  - Events pages land in `events`, not `fnb`.
  - Spa pages land in `rooms`; Labour and Pay land in `people`; Regulatory lands in `safety`.
  - With the Events module off, there is no `events` area.
  - A frontline person sees only areas that have pages.
- [ ] **Failing tests in `pins.test.ts`:**
  - Saved keys keep their order.
  - Pages the person cannot open are dropped.
  - There are at most 6 pins.
  - With nothing saved, the defaults are used.
- [ ] Failing test in `needs-you.test.ts`: `event_sheet_unissued` maps to `events`.
- [ ] Implement until green. Then update the existing tests that pin the old 9 areas.
- [ ] Home tabs:
  - Overview and Today show the same tab row (`aria-current` on the open tab).
  - Today is removed from the pins and from the Briefing menu.
  - Test: `home-tabs.test.tsx`.
- [ ] Pins editor: a dialog from the pins row ("Customise pins"), saved with the existing `saveWorkspacePreference` action; tested.
- [ ] Recent pages, tested.
- [ ] Full checks and build. Browser check as the demo owner and a frontline person, 360 px and 1440 px, light and dark.
- [ ] Docs:
  - CHANGELOG.
  - The decision row in ARCHITECTURE.md.
  - The header-menu spec note.
  - The help guide "find-your-way-around" text updated.
- [ ] Commit and push.

## A2. One search (Ctrl/Cmd + K) that finds records, settings and help

**What changes for people:**
- **Jump box:** Ctrl/Cmd + K already opens it. It now also lists matching help guides and settings pages, plus "Do" actions (the A3 "+ New" items).
- **Search page:** besides tasks, procedures, checklists and people, it also finds:
  - events, maintenance jobs, issues, stock items, suppliers and audit templates;
  - Spa treatments (never guests or consultations) and Housekeeping rooms;
  - Regulatory licences.
- The search page makes **one database call** for records (plus the existing team list).

**Database (needs owner approval to apply live):**
- Migration `…_search_workspace.sql`: `public.search_workspace(p_org uuid, p_q text) returns table(kind text, id uuid, title text, detail text)`.
  - `language sql stable`, SECURITY INVOKER (RLS applies), `set search_path = ''`.
  - It escapes the search text and matches titles with `ilike`.
  - Up to 6 rows per kind.
  - Each source is checked with `private.module_enabled`.
  - Granted to `authenticated` only.
- Suite `supabase/tests/search_workspace_test.sql`:
  - finds its own business's rows;
  - never finds another business's rows;
  - a person without the department or permission sees nothing that RLS hides;
  - anon gets nothing;
  - a switched-off module returns nothing;
  - `%` and `_` are literal.

**Files:**
- Modify: `src/app/app/[orgSlug]/search/page.tsx`, `src/components/app-shell/jump-box.tsx`, `jump-filter.ts`, the messages file, `CLAUDE.md` (suite list), and `docs/DATABASE_SCHEMA.md`.
- Create: `src/core/search.ts`, containing:
  - `searchHref(kind, id, base)`, pure: where each kind opens;
  - `searchRecords(ws, q)`: one RPC, grouped.

**Steps:**
- [ ] Failing SQL suite on the local harness. Then the migration; the suite passes. Then catalogue and table_grants.
- [ ] Failing Vitest:
  - every kind gets a link;
  - help and settings matches in `jump-filter`.
- [ ] Implement the page and the jump box. Browser check.
- [ ] Docs. Commit and push. Ask the owner before applying live.

## A3. "+ New" button and breadcrumbs

**What changes for people:**
- **"+ New" button** in the header (beside the jump box) and on the phone header. It lists, filtered by module and permission:
  - Task, Report an issue, Report a fault, Leave request, Temperature check, Handover note, Briefing, Event.
  - Each opens the existing form or page. Nothing new is created on the server.
- **Breadcrumbs** on every page below an area's first level: *Area › Section › this page*.
  - Built automatically from the nav model and the page title, so the 155 detail pages need no edits.
  - Existing "back" links stay.

**Files:**
- Create:
  - `src/components/app-shell/new-menu.ts`: `newItemsFor({modules, can, base}) → NavItem[]`, pure.
  - `new-menu.tsx`.
  - `breadcrumbs.ts`: `trailFor(model, pathname) → {label, href}[]`, pure.
  - `breadcrumbs.tsx`, rendered in `main-column.tsx` with `nav aria-label="Breadcrumb"`.
- Tests: next to each file.

**Steps:**
- [ ] Failing tests:
  - a frontline person without maintenance gets no "Report a fault";
  - Events off means no "Event";
  - `trailFor` on `/events/<id>/sheet` gives Events › Event;
  - no trail on an area's first page.
- [ ] Implement. Browser check, including keyboard use of the menu. Docs. Commit and push.

## A4. My work: one inbox

**What changes for people:**
- **A new page, "My work",** with three tabs:
  - **Needs me:** Action Centre items for me, approvals waiting for me, and requests I must decide.
  - **Waiting on others:** my own leave, swap and availability requests; issues and faults I reported that are still open.
  - **Updates:** my notifications.
- **Header:** one My work button with one count, replacing the separate Approvals count. It uses the once-a-minute counts built on 17/12/2026 (a new badge `"inbox"`), so there is no extra database load.
- The Action Centre, Approvals, Requests and Notifications pages stay; My work links to them.
- On the phone, My work replaces Approvals in the manager tabs. Staff tabs do not change in Phase A.

**Files:**
- Create:
  - `src/app/app/[orgSlug]/inbox/page.tsx`
  - `src/core/inbox.ts`: `inboxCount(parts)`, `waitingOnOthers(...)`, pure.
- Modify:
  - `tab-counts-server.ts` and `shell-counts.ts`: the `inbox` badge is `approvals + my open action items + unread notifications`, each read only if allowed.
  - `phone-tabs.ts`, `nav-model.ts`, and the messages file.
- Reuse the existing loaders: Action Centre items, approvals, `loadMyRequests`, notifications.

**Steps:**
- [ ] Failing tests:
  - the inbox count adds only the parts the person may see;
  - a failed part gives `null`, never a wrong 0;
  - Waiting on others lists only the person's own items.
- [ ] Implement. Browser check with the demo owner and a frontline login. Docs. Commit and push.

## A5. Help on every page, setup steps, clearer empty pages, notification settings

**What changes for people:**
- **"?" in each page header** opens that page's help guide in a side panel. Guides gain a `routes` list.
- **New guides:**
  - Spa
  - Housekeeping and lost property
  - HACCP and suppliers
  - Clock-in tablet
  - Restaurant, Kitchen and Bar pages
  - Personalising your workspace (pins, Customise)
  - My work and search
- **Getting started:** besides the 4 steps, a short list per switched-on module (first checklist template, first rota published, first temperature check, first stock item, first event…). It ticks itself from existing data, read in one call.
- **Empty pages:** each empty list says what it is for and offers one "Do this first" button. Wording only, where a create page already exists.
- **Notification settings on Me:**
  - Per area: push on or off.
  - Quiet hours for push.
  - In-app notifications are always kept.
  - Urgent safety kinds (temperature out of range, critical issues, urgent maintenance) always push and cannot be switched off.

**Database (owner approval to apply live):**
- `…_notification_settings.sql`: add `push_off text[] not null default '{}'`, `quiet_from time` and `quiet_to time` to `member_notification_settings` (own-row writes through a function).
  - `private.queue_push()` skips the push when the kind's area is in `push_off` or the London time is within quiet hours, unless the kind is urgent.
  - There is **no Edge Function change**.
- `…_setup_progress.sql`: `public.setup_progress(p_org uuid) returns jsonb`, SECURITY INVOKER: one boolean per step.
- Suites:
  - `notification_settings_test.sql`: own row only, cross-tenant, urgent kinds always push, quiet hours across midnight, anon nothing.
  - `setup_progress_test.sql`.

**Steps:**
- [ ] SQL suites failing first, then the migrations, on the local harness. Run catalogue, table_grants and `push_test.sql`.
- [ ] Failing Vitest:
  - `guideForPath`;
  - a setup steps list with modules on and off;
  - notification settings validation (Zod: times, known areas only).
- [ ] Implement:
  - help panel;
  - guides (screenshots taken with `scripts/help-screenshots.mjs` against the demo);
  - setup card;
  - empty-state pass;
  - Me settings.
- [ ] Browser checks. Docs, including COMPLIANCE_CHECKLIST if push settings change any duty (expected: none). Commit and push. Ask the owner before applying live.

---

## After each release

- Tick it in `docs/ROADMAP.md` and in the checklist artifact (add Phase A items first).
- Report briefly to the owner.

The demo is not rebuilt; nothing here needs new demo data.
