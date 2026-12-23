# Spa online booking on each business's website: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** approved by the owner 23/12/2026, D1–D7 as recommended, with a place left for card payments (own plan: `2026-12-23-spa-online-payments.md`). Built on `claude/spa-online-booking`; nothing goes live without approval.

**Goal:** guests book a spa treatment or spa day from the business's own website, with real availability, no sign-in and no card payment, and the booking lands in the spa diary.

**Architecture:** one guest booking screen, served at two addresses: `/book/[slug]` (hosted page, never framed) and `/embed/spa/[slug]` (the same screen, which may be framed only by the website addresses the spa has listed). A small script, `/embed/spa.js`, puts the framed screen on any website and keeps its height right. Visitors reach the database only through seven narrow `spa_public_*` functions; bookings go through the same booking code and slot rule staff use.

**Tech Stack:** Supabase Postgres 17, Next.js 16 App Router, React 19, next-intl (en-GB), Zod, Vitest, Playwright, local SQL harness. No new packages or paid services.

**Spec:** `docs/superpowers/specs/2026-12-21-spa-booking-design.md` §4.1, §4.6, §4.7 and §8 (website integration, owner 23/12/2026).

## Decisions for the owner

| # | Question | Recommendation in this plan |
|---|---|---|
| D1 | Does an online request hold the time? | Yes, until the spa accepts or declines it. Otherwise two guests could be promised one slot. |
| D2 | Who picks the therapist and room? | The system, from therapists with a published shift. The guest never sees names; staff can move it in the diary. |
| D3 | Are bookings accepted automatically? | The spa chooses. It starts on "staff accept each request". |
| D4 | How does the guest hear back, with no email service? | The screen gives a reference and a private link that shows the answer. A phone number is therefore **required** (the design had it optional), so staff can call. Emails come with the email service. |
| D5 | Can guests cancel online? | Yes, up to a notice the spa sets (24 hours to start). |
| D6 | How is it added to a website? | Three ways: booking screen inside the page (one line of code), a framed page (for builders that refuse scripts), or a "Book now" button. |
| D7 | Does it match the website's look? | Light or dark, and one accent colour the spa picks, refused if text on it would be hard to read. |

**Place for payments:** `spa_public_menu` returns `payment: 'none'`, and `BookingFlow` builds its steps from a list, so a payment step can go between "your details" and "done" without changing the others. No payment columns, settings or wording are added now.

## Rulings made while building

- **Package price for several guests:** each guest pays the package price. Staff screens already showed that total, but the booking was saved at one package price; the shared booking code now saves what the screen shows. No live booking has used a package yet, so nothing past changes. A menu price is always per person, so `price_per` was dropped.
- **Couples packages:** the set-up screen accepts only one-guest treatments in a package, so a package holding a couples treatment is not offered online.
- **Price seen is price paid:** the request sends the total the guest saw; if the spa has changed it, nothing is booked (`SP409`) and the new price is shown.
- **Treatment rooms are never shared by strangers:** an online guest gets a treatment room only when nobody else is in it. Thermal rooms are shared by places.
- **A spa with no opening hours offers no online times.**
- **Accepting a request the guest has just cancelled is refused** (`spa_set_booking_status` checks again as it writes).
- Names in the code: `private.spa_online_allot` (plan: `spa_allot`), `private.spa_online_starts`, `private.spa_online_item(s)`. `spa_book_core` has no actor argument: it records whoever is signed in, and nobody for a website visitor. Severity 1 is the most urgent in the Action Centre, so an old request goes from 2 to 1.
- Time to work out one day (5 rooms, 6 therapists, 40 bookings, local): 57 ms for a treatment, 91 ms for a package for two.

- **Browser check:** one script, `scripts/local-app/embed-check.mjs`, replaces `e2e/spa-online.spec.ts` and `scripts/embed-check/`: it needs a database it can change, which the e2e specs do not have.
- **Seventh migration** for the demo (`20261225100060`).
- **Security review 23/12/2026:** refusals after the form check are answers; days outside the window are not counted; answers up to 15 minutes old are used when a spa is busy; cancelled bookings leave the daily limit but count towards a ceiling of four times it; start times fall on clock quarter-hours; a page name stays with its first business. Suite now 21 cases. The proof is not made harder as bookings rise: the check is issued before the spa is known.
- **Wix:** its box refused the frame in our test of a similar box, so the guide recommends the button.

## What website builders allow (checked 23/12/2026)

| Builder | Finding | Way to use |
|---|---|---|
| Any site that can hold a link | [A] | Button |
| Squarespace | Its help centre says scripts and iframes in code blocks need the Core plan or higher [S: support.squarespace.com, articles/206543167] | Button on Basic; either embed on Core or higher |
| WordPress.com | Script and iframe tags need a paid plan with hosting features switched on [S: wordpress.com/support, custom-html-block] | Button on Free; either embed otherwise |
| Wix | Embedded sites must use https; custom code runs in Wix's own sandboxed frame [S: support.wix.com, studio-editor-adding-an-html-iframe-element] | Framed page or button. Whether Wix's extra frame also needs listing is **not known**: Task 7 checks it |
| Own site, WordPress.org | Depends on the site's own security settings [A] | Script |

## Global Constraints

- British English through next-intl; money in integer pence, prices include VAT; Europe/London, 24-hour, DD/MM/YYYY.
- Nothing goes live without the owner's approval at the time: six migrations, then the app. **No real business's website may use it until hosting allows commercial use** (Vercel Hobby does not); the demo may.
- Off for every spa by default. Switching on needs `spa.manage`, a page name, a contact phone, the business's https privacy notice link and at least one online item with a price.
- Public functions: `SECURITY DEFINER`, `search_path = ''`, granted to `anon, authenticated`, listed in `catalogue_test.sql`. `anon` gets no table. Every limit is enforced in the database, because anyone can call these functions directly.
- Never shown to a guest: therapist or room names, other bookings, how many places are left, internal ids of people or rooms. Never collected online: health answers or free-text notes.
- Items needing a consultation say: "You will complete a short health questionnaire when you arrive." Never say a treatment is safe or suitable.
- Limits: party 1–4; 3 online bookings a day per email; 20 unanswered requests per spa; `online_daily_limit` per spa (default 50).
- No cookies, tracking or outside scripts in the guest screen or `spa.js`. Practice and demo spas show "Demonstration: no real booking is made".
- Hosted and all other pages keep `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
- Staff booking behaviour does not change: `spa_test`, `spa_consult_test`, `spa_booking_test`, `spa_diary_board_test`, `access_challenge_test` stay green.

## Review Focus

1. Two guests press Book on the last slot together: one gets it, the other is told it has just gone and keeps their details. → O11, Task 3; Task 5 step 1.
2. A listed site is `https://hotel.co.uk` but visitors arrive at `https://www.hotel.co.uk`: the frame would be blank. Set-up offers to add both. → Task 6 step 1.
3. The spa switches online booking off, the module ends, or a treatment is archived while a guest is part-way: a clear message with the spa's phone, no booking. → O4, O12.
4. Clock-change days (28/03/2027, 31/10/2027): offered times are London times and exist once. → O7, Task 2.
5. Someone floods the page: the spa may show "busy, please call", but the rest of Taventra stays quick. → O8, O13.

## File structure

- `supabase/migrations/202612251000{00,10,20,30,40,50}_spa_online_*.sql`: settings; availability; request; view and cancel; Action Centre; retention.
- `supabase/tests/spa_online_test.sql`: cases O1–O18.
- `src/modules/spa/online/`: `types.ts`, `schemas.ts`, `data.ts` (cookie-free anon client), `actions.ts`, `embed.ts` (addresses, codes, accent check), `components/booking-flow.tsx`, `components/manage-booking.tsx`, `components/online-settings.tsx`.
- `src/app/book/[slug]/page.tsx`, `src/app/book/manage/page.tsx`, `src/app/embed/spa/[slug]/page.tsx`, `public/embed/spa.js`.
- Modify: `src/proxy.ts`, `src/lib/csp.ts`, `next.config.ts`, spa set-up, bookings and overview pages, `src/core/action-centre.ts`, `src/components/app-shell/needs-you.ts`, `src/messages/en-GB.json`, `src/lib/supabase/database.types.ts`.

---

### Task 1: Settings and website addresses

**Files:** Create `20261225100000_spa_online_settings.sql`, `spa_online_test.sql` (O1–O4). Modify `database.types.ts`.

**Produces:**
- `spa_settings` columns: `online_enabled boolean default false`, `online_slug text unique` (`^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$`), `online_days_ahead int default 60` (1–180), `online_min_notice_hours int default 24` (0–72), `online_cancel_hours int default 24` (0–168), `online_auto_confirm boolean default false`, `online_daily_limit int default 50` (1–200), `online_policy_text text` (≤ 2,000), `online_privacy_url text` (`https://`, ≤ 300), `online_contact_phone text` (5–30), `online_accent text` (`^#[0-9a-f]{6}$`), `online_theme text default 'light'` (light/dark).
- `spa_online_sites(id, organisation_id, location_id, origin, created_by, created_at, unique(location_id, origin))`: origin is `https://host[:port]`, lower case, no path, no wildcard; at most 10 per spa. RLS select as `spa_settings`; no direct writes; audited.
- `spa_save_online(p_org uuid, p_location uuid, p_payload jsonb) returns void` and `spa_save_online_sites(p_org uuid, p_location uuid, p_origins text[]) returns void` (`spa.manage`).
- `private.spa_online_location(p_slug text) returns table(organisation_id uuid, location_id uuid)`: a row only when online booking is on, the property is live, and the business is not suspended and has the spa module granted and on. Uses the central entitlement data, never a plan name.

- [x] **Step 1: Write O1–O4.** O1 another business sees no `spa_online_sites` rows and gets 42501 from both saves; O2 `spa.book` alone gets 42501; anon has no table privilege. O3 switching on without a page name, phone, privacy link or priced online item → 22023; `http://`, a path, `*.hotel.co.uk` and an 11th address → 22023; a page name used elsewhere → 23505. O4 `spa_online_location` returns nothing for: off, module off, module ended, suspended, unknown name.
- [x] **Step 2: Run** `scripts/db-local/test.sh spa_online_test` → fails: column `online_enabled` does not exist.
- [x] **Step 3: Write the migration.**
- [x] **Step 4: Run** `scripts/db-local/test.sh spa_online_test spa_test spa_booking_test catalogue_test table_grants_test` → all pass. Update types; `pnpm typecheck` passes.
- [x] **Step 5: Commit** `Spa online: settings and website addresses`.

### Task 2: Public menu, times and frame list

**Files:** Create `20261225100010_spa_online_availability.sql`. Append O5–O9. Modify `catalogue_test.sql` (allowed anon functions).

**Produces:**
- `spa_public_menu(p_slug text) returns jsonb`: `{spa, phone, policy, privacy_url, accent, theme, days_ahead, demo, payment:'none', items:[{key, kind:'treatment'|'package', name, category, description, inclusions, minutes, price_pence, price_per:'person'|'booking', party_min, party_max, consultation}]}`; null when unavailable. `key` is `t:<uuid>` or `p:<uuid>`.
- `spa_public_times(p_slug text, p_on date, p_key text, p_party int) returns timestamptz[]`.
- `spa_public_frame(p_slug text) returns text[]`.
- `private.spa_allot(p_org uuid, p_location uuid, p_key text, p_party int, p_starts timestamptz) returns jsonb`: the lines (`treatment_id, room_id, therapist_id | therapist_ids, starts_at, guest_label`) or null.
- `private.spa_public_slots(location_id, on_date, item_key, party, starts timestamptz[], computed_at)`.

**Rules:**
- Party: a one-guest treatment 1; a couples treatment 2 exactly; a session without a therapist 1–4; a package 1–4, all guests doing each step together. A package made only of couples treatments is for 2. One mixing couples and single treatments is not offered online, and set-up says so. Items priced £0 are not offered.
- `spa_allot` walks the steps in package order, each starting after the last plus turnover. Each step needs one free therapist per guest (published shift covering the step, does the treatment) and rooms with enough places, tested with `private.spa_slot_problem`, passing the party as `p_places` for rooms and equipment. Choice: fewest bookings that day, then lowest id.
- Times every 15 minutes, inside `online_min_notice_hours` and `online_days_ahead`.
- **Protection:** times are reused for 60 seconds; a spa gets at most 60 fresh calculations a minute, then errcode `SP429`. Booking itself always checks live.

- [x] **Step 1: Write O5–O9.** O5 menu returns exactly the keys above, only online, unarchived, priced items. O6 no time offered for a therapist with no published shift, on leave or blocked; two guests need two therapists; 5 guests → 22023; four places of a session refused when three remain. O7 on 28/03/2027 and 31/10/2027 a 09:00–12:00 spa offers 09:00 London time once and never past closing. O8 the 61st fresh calculation in a minute → `SP429` for that spa and works for another. O9 as `anon`: the public functions run, `private.*` and every spa table do not; `spa_public_frame` returns only that spa's addresses, `{}` when off.
- [x] **Step 2: Run** → fails: function `spa_public_menu` does not exist.
- [x] **Step 3: Write the migration.**
- [x] **Step 4: Run** the Task 1 suites → pass. Record the time of one `spa_public_times` call for 5 rooms, 6 therapists and 40 bookings: under 300 ms locally, or reduce the work before going on.
- [x] **Step 5: Commit** `Spa online: menu and available times`.

### Task 3: Request a booking

**Files:** Create `20261225100020_spa_online_request.sql`. Append O10–O14.

**Produces:**
- `private.spa_book_core(p_org uuid, p_location uuid, p_payload jsonb, p_actor uuid, p_source text, p_status text) returns jsonb`: the body of `spa_book_booking` after its permission and source checks. `public.spa_book_booking` keeps its signature and calls it with `confirmed`.
- `private.challenge_spend(p_challenge text, p_signature text, p_solution text, p_bits int) returns void`, taken from `request_access`, which now calls it.
- `spa_public_challenge() returns jsonb`: as `access_challenge()`, one bit harder.
- `spa_public_request(p_slug text, p_payload jsonb, p_challenge text, p_signature text, p_solution text) returns jsonb`: payload `{key, party, starts_at, name, email, phone}`; returns `{ref, status, token}`. Token: 32 random bytes, base64url, returned once; only its SHA-256 is stored in `cancel_token_hash` (unique index).

**Order inside:** resolve spa → validate → spend challenge → take the diary lock → count limits → `spa_allot` → `spa_book_core` with source `online`, status `requested` or `confirmed`. Slot gone: errcode `SP410`. Limit reached: `SP429`.

- [x] **Step 1: Write O10–O14.** O10 a good request makes a booking `requested`, source `online`, payment `unpaid`, correct total and VAT; auto-accept makes `confirmed`; unknown payload keys (`notes`, `payment`, `price_pence`) are ignored. O11 a second request for the last slot → `SP410`, nothing stored. O12 off, archived or below-notice between choosing and booking → refused, nothing stored. O13 fourth booking for an email, 21st unanswered request and `online_daily_limit` + 1 → `SP429`; used, unsolved, forged and 2-hour-old challenges → 22023. O14 token not in any table; `authenticated` cannot select `cancel_token_hash`; missing phone or bad email → 22023.
- [x] **Step 2: Run** → fails: function `spa_public_request` does not exist.
- [x] **Step 3: Write the migration.**
- [x] **Step 4: Run** the Task 1 suites plus `access_challenge_test spa_diary_board_test` → pass.
- [x] **Step 5: Commit** `Spa online: booking requests`.

### Task 4: Guest's own booking, Action Centre and retention

**Files:** Create `20261225100030_spa_online_manage.sql`, `20261225100040_spa_online_attention.sql`, `20261225100050_spa_online_retention.sql`. Append O15–O18. Modify `action-centre.ts`, `needs-you.ts` and their tests.

**Produces:**
- `spa_bookings.guest_cancelled_at timestamptz` (granted to `authenticated`).
- `spa_public_view(p_token text) returns jsonb`: `{spa, phone, ref, status, party, items:[{name, starts_at, minutes}], total_pence, can_cancel, cancel_by, cancelled_by:'guest'|'spa'|null, policy}`. No name, email or phone. Null once the last appointment has ended.
- `spa_public_cancel(p_token text) returns void`: takes the diary lock, only while every line is still `booked` and before `cancel_by`; uses `private.spa_apply_status(…, 'cancelled', null)` so the waitlist match works as usual.
- Action Centre kind `spa_online_request`: severity 2, 3 once 24 hours old or starting within 24 hours; holders of `spa.book` in the spa's department; department list `['spa']`; text is treatment and time only. Leaves when accepted, declined or past. Re-create the functions from their latest versions: `20261224010010` (`action_items_for`), `20261224020010` (`action_kind_departments`, `action_items_scoped`).
- `private.spa_blank_booking_guest` also clears `cancel_token_hash`; the nightly job also deletes `spa_public_slots` rows older than a day. No new schedule.

- [x] **Step 1: Write O15–O18.** O15 a token shows only its booking; wrong, empty and expired tokens all give null; no contact details in the result. O16 cancel frees the slot, sets `guest_cancelled_at`; refused after `cancel_by`, after check-in and twice. O17 the item appears for spa staff, not for a kitchen member or another business, shows no guest name, and goes on accept. O18 purge and erase clear the token, after which the link gives null.
- [x] **Step 2: Run** → fails: function `spa_public_view` does not exist.
- [x] **Step 3: Write the three migrations and the app maps.**
- [x] **Step 4: Run all suites** `scripts/db-local/test.sh` → all pass, `SPA ONLINE TESTS PASSED (18/18)`; `pnpm test` passes.
- [x] **Step 5: Commit** `Spa online: guest view, cancel and Action Centre`.

### Task 5: Guest booking screen

**Files:** Create the `online/` files except `online-settings.tsx`, plus the three pages. Test: `schemas.test.ts`, `booking-flow.test.tsx`, `manage-booking.test.tsx`.

**Produces:** `BookingFlow({slug, menu, mode}: {slug: string; menu: PublicMenu; mode: 'page' | 'embed'})`; actions `timesAction`, `requestAction`, `viewAction`, `cancelAction`, each returning `{ok: true, …} | {ok: false, error: 'gone' | 'busy' | 'invalid' | 'closed' | 'generic'}`. `data.ts` creates its own anon client with no cookies, so a signed-in member of staff is treated as any visitor.

**Screen:** four steps on one page: choose, date and time, your details, done. Dates and times are buttons usable by keyboard; a day with no times says so and offers "Next day". The done step shows the reference, "Requested" or "Booked", what happens next, and the private link with a Copy button. In `embed` mode there is no header or background, and the private link opens the hosted page in a new tab.
**Private link:** `/book/manage#<token>`. The part after `#` is never sent in the page address, so it stays out of server logs; the page posts it in an action, sets `noindex` and `Referrer-Policy: no-referrer`.

- [x] **Step 1: Write failing tests:** slot gone keeps name, email and phone and reloads the times; `busy` and `closed` show the spa's phone; consultation line only when needed; couples item fixes the party at 2; £ total matches party × price; no time offered twice after a double click (one request sent); manage page with no `#` part says the link is incomplete.
- [x] **Step 2: Run** `pnpm test src/modules/spa/online` → fails: module not found.
- [x] **Step 3: Build it** with the existing components, DESIGN_SYSTEM tokens and messages under `spaOnline`. Accent goes in one CSS variable, used for buttons and the selected time only.
- [x] **Step 4: Run** the tests → pass. Browser: 360 px and 1280 px, light and dark, 0 axe violations, no sideways scroll.
- [x] **Step 5: Commit** `Spa online: guest booking screen`.

### Task 6: Website integration

**Files:** Create `embed.ts`, `public/embed/spa.js`, `online-settings.tsx`, `embed.test.ts`, `spa-embed-script.test.ts`. Modify `proxy.ts`, `csp.ts`, `next.config.ts`, spa set-up page, `actions.ts`, `schemas.ts`.

**Produces:**
- `buildCsp(nonce, isDev, requestOrigin?, frameAncestors?: string[])`: default stays `'none'`.
- In `proxy.ts`, `/embed/spa/[slug]` skips the sign-in refresh, asks `spa_public_frame` (2-second limit, reused for 60 seconds) and sets `frame-ancestors` to that list. No answer or empty list → `'none'`. `next.config.ts` leaves `X-Frame-Options` off that path only.
- `spa.js`: for each `<div data-taventra-spa="page-name"></div>`, adds one titled iframe, and sets its height from messages whose `origin` is Taventra's and whose `source` is that iframe, limited to 200–5,000 px. The guest screen sends only its height, only to the page that frames it.
- `normaliseSite(input: string): {origin: string; pair: string | null} | null` (`pair` = the www / non-www partner); `accentIsReadable(hex: string): boolean` (≥ 4.5:1 with its text colour); `embedCodes(base: string, slug: string): {script: string; frame: string; button: string}`.
- Set-up → Online booking: on/off, page name, rules, policy, privacy link, phone, colour, website addresses, the three codes with Copy, a preview, and a list of what still stops guests booking (no published shifts, no online items, mixed packages, £0 prices).

- [x] **Step 1: Write failing tests.** `normaliseSite('hotel.co.uk/spa')` → `https://hotel.co.uk` with pair `https://www.hotel.co.uk`; `http://`, `javascript:` and `*.` → null. `buildCsp` with two addresses lists exactly those; without → `'none'`. Proxy: unknown page name or database failure → `'none'`; `/app` and `/book` keep `'none'`; next.config still sends `DENY` to them. Script: two boxes make two frames; a message from another origin or another window is ignored; height 99999 → 5000; loading the script twice adds nothing.
- [x] **Step 2: Run** `pnpm test embed csp proxy` → fails.
- [x] **Step 3: Build it.** Read the bundled Next.js 16 docs on `headers` path matching first.
- [x] **Step 4: Run** the tests → pass; then `rm -rf .next && pnpm build`, and `curl -sI` on `/embed/spa/<slug>`, `/book/<slug>` and `/app` to confirm the headers.
- [x] **Step 5: Commit** `Spa online: booking on the business's website`.

### Task 7: Staff side, end-to-end checks and docs

**Files:** Modify bookings list and booking page, spa overview, demo builder; create `e2e/spa-online.spec.ts`, `scripts/embed-check/` (plain pages acting as websites); docs.

- [x] **Step 1: Staff side.** Requests first in the bookings list, with Accept and Decline (existing `spa_set_booking_status`), "Online" and "Cancelled by guest" in words, and the count on the spa overview. Component tests first.
- [x] **Step 2: Real cross-site test.** Serve `scripts/embed-check` on another origin, listed and unlisted. In Chromium: script, framed page and button all book; the unlisted site shows nothing; no cookies are set; height follows the content; the booking appears in the diary; accept shows on the private link; cancel frees the time. Repeat inside a second, sandboxed frame, as Wix does, and record what must be listed.
- [x] **Step 3: Guides.** Help guide "Take spa bookings on your website" with steps per builder from the table above, saying plainly which were tried and which were only read about.
- [x] **Step 4: Docs.** CHANGELOG, DATABASE_SCHEMA, SECURITY (public functions, framing exception), ARCHITECTURE decision, DESIGN_SYSTEM (guest screen), COMPLIANCE_CHECKLIST §24 (guest contact details, who is the controller, privacy link), LAUNCH_REMINDERS (commercial hosting before any real website), CLAUDE.md suite list, ROADMAP and its checklist page. Demo builder gains rooms, therapists, prices and a demo page name; the demo is rebuilt only when the owner asks.
- [x] **Step 5: Full checks.** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, build, all SQL suites, then an independent security review of the public functions and the framing exception. Fix findings.
- [x] **Step 6: Commit**, push the side branch, report, and ask before the six live migrations and before publishing.

## Later, not in this plan
Email and text confirmations, deposits and card payment, online vouchers, choosing a therapist, a booking address on the business's own domain, website visit statistics, and other modules on the website.
