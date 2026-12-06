# RezLynx PMS: rooms and guests — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each property can connect to Guestline RezLynx (or run on practice figures) and see arrivals, departures, in-house rooms and guests, and occupancy for today plus 13 days. The figures show on the rota and the Today screen, refresh hourly, and are listed with every other integration on a public Integrations page.

**Architecture:**
- A new optional module `pms`.
- Two tenant tables (connections, daily figures), a private credentials table encrypted with one Vault key, and a private job queue.
- pg_cron queues hourly jobs. **Practice jobs are filled in SQL.** Live jobs call a new Edge Function `pms-sync` through pg_net with only a job id. The function claims the job, talks SOAP to RezLynx, counts in memory and writes counts only.
- Pure counting and XML logic lives in `supabase/functions/_shared/rezlynx/`, so Vitest tests it and Deno deploys it.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Tailwind and shadcn/ui, next-intl (en-GB), Supabase (Postgres 17, RLS, Vault, pgcrypto, pg_cron, pg_net, Edge Functions on Deno), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-pms-rezlynx-rooms-guests-design.md` (approved by the owner 06/12/2026). Read it before every task.

## Global Constraints

- Supabase project `ydqcnuypokrdcpplzaie` only; never "ai-act-ready". Never bypass triggers, RLS or guards on the remote database.
- No paid services, no outside sign-ups, £0. Nothing contacts Guestline except the `pms-sync` function, and then only for a connection in `live` mode.
- **Keep only counts.** Guest names, contacts, booking references, room numbers and costs never reach a table, log, `last_error_text` or the browser. No raw XML is stored or logged.
- **Password:** write-only. Encrypt it with `extensions.pgp_sym_encrypt` under one Vault secret named `pms_credential_key` (the `hr_field_key` pattern in `20261202220801_hr_pay.sql`). Setting or replacing it needs `pms.manage` **and** an `aal2` session (`private.session_is_aal2()`).
- **Endpoint allow-list** in a migration, starting with one entry: host `developers.azure-api.net`, path `/rezlynx-web-service/`.
- **Window:** today plus 13 days, as Europe/London calendar dates. Sync every hour, skipping connections synced in the last 55 minutes. "Sync now" at most once a minute per property.
- **Counting rules** (spec §8.2):
  - Only `BookingType = 'Bedroom'`; exclude Cancelled and NoShow.
  - One room = `BookRef` + `RoomPickID`. Guests = number of `Guests` entries, or 1 if there are none.
  - Arrival: Arrival date = D. Departure: Departure date = D, including CheckedOut today.
  - In-house: Arrival ≤ D < Departure, with status PreArrival or Resident.
  - A reply returning exactly the request `Limit` marks the sync **partial**.
- **Labels:**
  - "Practice figures" wherever practice data shows.
  - Fixed error wording: "RezLynx refused the sign-in details", "RezLynx did not reply in time", "RezLynx returned an error".
  - Integrations page statuses: "In development" (RezLynx, Mews, Cloudbeds, Little Hotelier) and "Planned" only. Official vendor logos are allowed (owner, 06/12/2026), each with a recorded source and the "Logos and names belong to their owners" note.
- **Permissions:**
  - `pms.manage`: Owner, Admin and General Manager templates (those holding `modules.manage`, plus any template with `reports.view` and `locations.manage`).
  - `pms.view`: every template holding `rota.view`.
- Every server action uses `runAction()` (workspace → module → permission → Zod → write → revalidate). All strings go in `src/messages/en-GB.json`. British English, DD/MM/YYYY, 24-hour time.
- RLS:
  - Set-based helpers only (`private.rls_permission_orgs`, `private.rls_module_orgs` and the like), with explicit grants and nothing for `anon`.
  - Function-owned tables get no direct writes.
  - SQL fixtures grant modules first (`subscription_entitlements` through `admin_*`).
- Migrations are timestamped from `20261206140000`, one concern per file, and never edited once applied. Each gets a DATABASE_SCHEMA log row and a CHANGELOG entry.
- After every migration, run **each whole file**:
  - the new suites;
  - `catalogue_test.sql` 8/8 and `table_grants_test.sql` 3/3;
  - `module_plans_test.sql` 15/15, `module_plans_fixes_test.sql` 6/6 and `module_plans_minors_test.sql` 6/6;
  - `access_demo_test.sql`;
  - then `get_advisors` (security).
- Before each commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Before UI pushes: `rm -rf .next && pnpm build`.
- Commit on `claude/fb-hub-product-spec-21oa66` with the trailer lines in the SDD workspace `common.md`. No model IDs. The demo-password grep must print 0.

## Review Focus

1. **A busy hotel where a search returns exactly `Limit` rows.** The figures must show "partial", not a silently low number. Covered by Task 3 test `marks partial when a reply hits the limit`.
2. **A sync that crosses the BST change, or a reservation timestamp with a `+01:00` offset.** The day must be the London date, not the UTC date. Covered by Task 3 test `uses the London date across the clocks change (29/03/2026)`.
3. **A session that expires mid-sync (code 7007).** Log in again once, then fail cleanly. Covered by Task 4 test `re-logs in once on 7007`.
4. **A manager who disconnects while a job is queued.** The job must not run against removed credentials, and future figures must go. Covered by Task 2 suite T07.
5. **No "rooms to sell" entered.** Occupancy is empty and the card says "Add rooms to sell to see occupancy", never 0% or a division error. Covered by Task 1 suite T05 and Task 6 render test.

---

### Task 1: Module, permissions, connection tables and settings functions (SQL)

**Files:**
- Create: `supabase/migrations/20261206140000_pms_module.sql`, `20261206140100_pms_tables.sql`, `20261206140200_pms_settings_functions.sql`
- Create: `supabase/tests/pms_test.sql`

**Interfaces:**
- Produces:
  - `public.modules('pms','Hotel PMS',…,'management',…)`. Permissions `pms.manage` and `pms.view` (module `pms`).
  - `public.pms_connections(id uuid pk, organisation_id, location_id unique, provider text check ('rezlynx'), mode text check ('practice','live'), site_id text, interface_id int, operator_code text, endpoint_key text references private.pms_endpoints(key), rooms_to_sell int check 1..5000 null, enabled bool default true, last_synced_at timestamptz, last_status text check ('ok','partial','error') null, last_error_code text check ('auth','timeout','fault') null, created_by, created_at, updated_at)`.
  - `public.pms_daily_figures(organisation_id, location_id, day date, arrivals_rooms int, arrivals_guests int, departures_rooms int, departures_guests int, departures_left_rooms int, inhouse_rooms int, inhouse_guests int, occupancy_pct numeric(5,1) null, source text check ('practice','rezlynx'), synced_at timestamptz, primary key(location_id, day))`.
  - `private.pms_endpoints(key text pk, url text)`, seeded with `('rezlynx_gateway','https://developers.azure-api.net/rezlynx-web-service/')`.
  - `private.pms_credentials(connection_id uuid pk references public.pms_connections on delete cascade, password_enc bytea)`.
  - Functions:
    - `public.pms_save_connection(p_location uuid, p_mode text, p_site_id text, p_interface_id int, p_operator_code text, p_password text, p_endpoint_key text, p_rooms_to_sell int) returns uuid`. `p_password` null means keep the existing one. A non-null password needs aal2.
    - `public.pms_set_rooms(p_location uuid, p_rooms int) returns void`.
    - `public.pms_disconnect(p_location uuid) returns void`.
    - `public.pms_request_sync(p_location uuid) returns void` (Task 2 fills the queue; here it only checks rights and the once-a-minute limit).
  - Every function is SECURITY DEFINER with `search_path=''` and checks `pms.manage`, the module and the location through set-based helpers.
- Read policy: `pms_connections` and `pms_daily_figures` are SELECT-only for holders of `pms.view` (figures) or `pms.manage` (connections) in that organisation with the module on. There is no INSERT, UPDATE or DELETE grant to `authenticated`.

- [ ] **Step 1: Write `supabase/tests/pms_test.sql`** (a self-rolling-back `do` block in the style of `events_test.sql`) with:
  - **T01:** anon has no privileges on either table or on any `pms_*` function.
  - **T02:** cross-tenant. A `pms.manage` user in org A cannot read org B's connection or figures, and `pms_save_connection` on org B's location raises 42501.
  - **T03:** a `pms.view`-only user reads figures but not connections, and every `pms_*` write function raises 42501.
  - **T04:** a direct `insert`, `update` or `delete` on both tables by `authenticated` is refused.
  - **T05:** with `rooms_to_sell` null, a figures row written by a test helper has `occupancy_pct` null.
  - **T06:** `pms_save_connection` with a password on an aal1 session raises. With aal2 it stores `password_enc`, which is not equal to the plaintext bytes.
  - **T07:** no function or column returns the password. `pms_connections` has no password column, and `authenticated` cannot select `private.pms_credentials`.
  - **T08:** an `endpoint_key` outside `private.pms_endpoints` raises.
  - **T09:** with the module off or not granted, saving raises, and reads return 0 rows.
  - **T10:** `pms_disconnect` removes the credentials row and future figures (day ≥ London today) and keeps past figures.

  It ends with `raise exception 'PMS TESTS PASSED (10/10)'`.
- [ ] **Step 2:** Run it through `execute_sql`. Expected: it fails at T01 (relations do not exist).
- [ ] **Step 3:** Write the three migrations. The module row's description: "Bring arrivals, departures, in-house guests and occupancy in from your hotel system. Practice figures work without a connection." Add the permissions and template grants as in Global Constraints. Create the Vault secret `pms_credential_key` if missing, with `private.pms_key()` read like `private.hr_key()`. `occupancy_pct` is computed by the writing functions (Task 2) as `round(100.0*inhouse_rooms/rooms_to_sell,1)` when `rooms_to_sell` is set.
- [ ] **Step 4:** Apply them with `apply_migration` and run `pms_test.sql`. Expected: `PMS TESTS PASSED (10/10)`. Then run the Global Constraints suites and `get_advisors`.
- [ ] **Step 5:** Add `"pms"` to `MODULE_KEYS` in `src/core/modules.ts`, and `pms.manage` / `pms.view` to `src/core/permissions.ts` with `permissionGroups` labels in `en-GB.json`. Run the checks and commit: `feat(pms): module, permissions, connection tables and settings functions`.

### Task 2: Sync queue, practice figures, job claim and failure alerts (SQL)

**Files:**
- Create: `supabase/migrations/20261206150000_pms_sync_queue.sql`, `20261206150100_pms_practice.sql`, `20261206150200_pms_cron.sql`
- Create: `supabase/tests/pms_sync_test.sql`

**Interfaces:**
- Consumes: Task 1 tables and functions.
- Produces:
  - `private.pms_sync_jobs(id uuid pk, connection_id uuid, queued_at timestamptz, claimed_at timestamptz null, finished_at timestamptz null)`.
  - `private.pms_sync_log(id, connection_id, ran_at, status text, rows_seen int, partial bool)`, kept 30 days.
  - `private.pms_queue_sync(p_connection uuid default null) returns int`. With no argument it picks every enabled connection not synced in 55 minutes. Practice connections are filled immediately in SQL. Live connections get a job and an `net.http_post` to `private.app_settings.functions_base_url || '/pms-sync'` with body `{"job_id": …}`.
  - `public.pms_request_sync` now calls `private.pms_queue_sync(connection)`, at most once a minute.
  - `private.pms_fill_practice(p_connection uuid) returns void`. It is deterministic per (location, day) via `hashtext`, uses `rooms_to_sell` (60 if null), and has a Friday and Saturday peak around 90% and a midweek level around 65%.
  - `private.pms_claim_job(p_job uuid) returns table(connection_id uuid, site_id text, interface_id int, operator_code text, password text, endpoint_url text, window_start date, window_end date)`.
    - Execute is granted to `service_role` only.
    - It succeeds once per job, only if the job is unclaimed, queued under 5 minutes ago, and its connection is still enabled and live.
  - `private.pms_write_figures(p_job uuid, p_days jsonb, p_partial bool) returns void`. Execute is for `service_role` only, and it requires a claimed, unfinished job. `p_days` is an array of `{day, arrivals_rooms, arrivals_guests, departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests}`. It upserts the window, sets `last_status` (`ok` or `partial`) and `last_synced_at`, and logs.
  - `private.pms_fail_job(p_job uuid, p_code text) returns void`, for `service_role` only. `p_code` is one of `auth`, `timeout`, `fault`; it sets `last_status='error'` and `last_error_code`.
  - `private.pms_alert_failures() returns void`. After 3 hours of `error` it sends one `private.notify()` per `pms.manage` holder with kind `pms_sync_failed` and path `/app/<slug>/settings/integrations`. It does not repeat until the next success.
  - Cron jobs:
    - `pms-sync` at `5 * * * *` running `select private.pms_queue_sync()`;
    - `pms-alerts` at `20 * * * *`;
    - `pms-purge` at `33 4 * * *`, which trims the log after 30 days and figures after 400 days.

- [ ] **Step 1: Write `pms_sync_test.sql`:**
  - **T01:** a practice connection plus `pms_queue_sync()` gives 14 rows (London today to +13), `source='practice'` and `last_status='ok'`. A second call within 55 minutes adds no change.
  - **T02:** the practice figures are identical across two runs, and `inhouse_rooms ≤ rooms_to_sell`.
  - **T03:** `authenticated` cannot execute `pms_claim_job`, `pms_write_figures` or `pms_fail_job` (42501).
  - **T04:** as `service_role`, claiming an unknown job returns 0 rows. Claiming a queued job returns 1 row with the decrypted password. Claiming it again returns 0 rows.
  - **T05:** a job queued 6 minutes ago cannot be claimed.
  - **T06:** `pms_write_figures` without a claim raises. With a claim it upserts the rows and sets `partial`.
  - **T07:** after `pms_disconnect`, a queued job can no longer be claimed.
  - **T08:** `pms_fail_job('auth')` sets `error`. `pms_alert_failures()` creates notifications only after 3 hours (backdate `last_synced_at` in the fixture), and only once.
  - **T09:** `pms_request_sync` twice within a minute raises the fixed message 'Wait a minute before syncing again'.

  It ends with `raise exception 'PMS SYNC TESTS PASSED (9/9)'`.
- [ ] **Step 2:** Run it. Expected: it fails at T01.
- [ ] **Step 3:** Write the migrations. The `net.http_post` call is skipped when `functions_base_url` is unset, so tests make no network calls. In the test, set the setting to null for the duration of the block.
- [ ] **Step 4:** Apply and run. Expected: 9/9, Task 1's 10/10 still passing, the Global Constraints suites passing, and no new advisor categories. Commit: `feat(pms): hourly sync queue, practice figures, job claim, failure alerts`.

### Task 3: RezLynx SOAP and counting library (pure TypeScript)

**Files:**
- Create:
  - `supabase/functions/_shared/rezlynx/soap.ts` (builds envelopes, reads replies);
  - `supabase/functions/_shared/rezlynx/count.ts` (reservations to daily counts);
  - `supabase/functions/_shared/rezlynx/types.ts`.
- Create tests: `supabase/functions/_shared/rezlynx/soap.test.ts`, `count.test.ts`, `fixtures/*.xml`. The fixtures are Guestline's documented example replies, with fictional names only.
- Create: `supabase/functions/pms-sync/deno.json` with import map `{"imports":{"fast-xml-parser":"npm:fast-xml-parser@4.5.0"}}`.
- Modify:
  - `vitest.config.ts`: add `supabase/functions/_shared/**/*.test.ts` to `include`;
  - `package.json`: devDependency `fast-xml-parser` `4.5.0` exact;
  - `tsconfig.json` / `eslint.config` only if needed so `_shared` type-checks under Node. It must not import Deno globals.

**Interfaces:**
- Produces (`types.ts`):
  - `type Reservation = { bookRef: string; roomPick: number; type: string; status: 'PreArrival'|'Resident'|'Cancelled'|'CheckedOut'|'NoShow'; arrival: string; departure: string; guests: number }`, holding no names;
  - `type DayCounts = { day: string; arrivals_rooms: number; arrivals_guests: number; departures_rooms: number; departures_guests: number; departures_left_rooms: number; inhouse_rooms: number; inhouse_guests: number }`.
- Produces (`soap.ts`):
  - `loginEnvelope(c: {siteId: string; interfaceId: number; operatorCode: string; password: string}): string`;
  - `bookingSearchEnvelope(sessionId: string, f: {status: Reservation['status']; arrivalDate?: string; departureDate?: string; limit: number}): string`, which always sets `ReturnAllGuestsInNameSearches=true` and `BookingType` empty;
  - `logoutEnvelope(sessionId: string): string`;
  - `soapActionUrl(endpoint: string, method: 'LogIn'|'LogOut'|'pmsbkg_BookingSearch'): string`, giving `${endpoint}?soapAction=http://tempuri.org/RLXSOAP19/RLXSOAP19/${method}`;
  - `parseLogin(xml: string): {ok: true; sessionId: string} | {ok: false; code: string}`;
  - `parseBookingSearch(xml: string): {ok: true; reservations: Reservation[]} | {ok: false; code: string}`. It drops every name, contact and cost field while parsing.
- Produces (`count.ts`):
  - `londonDate(isoDateTime: string): string`, returning YYYY-MM-DD in Europe/London;
  - `countDays(reservations: Reservation[], window: {start: string; days: number}, today: string): DayCounts[]`;
  - `isPartial(returned: number, limit: number): boolean`.
- Constant `SEARCH_LIMIT = 1000`.

- [ ] **Step 1: Write the tests:**
  - `count.test.ts`:
    - `counts arrivals, departures and in-house per spec rules`: three Bedroom reservations across 3 days, with exact expected `DayCounts`;
    - `excludes Cancelled, NoShow and non-Bedroom types`;
    - `counts one room per BookRef+RoomPickID and guests from the Guests list, at least 1`;
    - `counts checked-out guests in today's departures but not in departures_left_rooms`;
    - `uses the London date across the clocks change (29/03/2026)`: an arrival of `2026-03-29T00:30:00+01:00` is day 2026-03-29;
    - `marks partial when a reply hits the limit`: `isPartial(1000,1000)` is true and `isPartial(999,1000)` is false.
  - `soap.test.ts`:
    - the login envelope contains SiteID, InterfaceID, OperatorCode and Password elements in the `http://tempuri.org/RLXSOAP19/RLXSOAP19` namespace;
    - `parseLogin` reads the SessionID from the fixture, and the error fixture gives `{ok:false, code}`;
    - `parseBookingSearch` turns the fixture into `Reservation[]`, and `JSON.stringify(result)` contains none of the fixture's guest names;
    - `escapes XML special characters in credentials`.
- [ ] **Step 2:** Run `pnpm vitest run supabase/functions/_shared`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the code, parsing with `fast-xml-parser` (`ignoreAttributes: true`, `removeNSPrefix: true`).
- [ ] **Step 4:** Run it. Expected: PASS. Then run the full `pnpm test`.
- [ ] **Step 5:** Commit: `feat(pms): RezLynx SOAP and counting library with tests`.

### Task 4: `pms-sync` Edge Function and deployment

**Files:**
- Create: `supabase/functions/pms-sync/index.ts`, plus `supabase/functions/_shared/rezlynx/run.ts` with `run.test.ts`.

**Interfaces:**
- Consumes: Task 2 `private.pms_claim_job`, `pms_write_figures` and `pms_fail_job` (called through `supabase.rpc` on the `private` schema with the Supabase-provided service key, as `send-push` reads it). Also Task 3's library.
- Produces:
  - `runSync(job: ClaimedJob, post: (url: string, action: string, body: string) => Promise<{status: number; text: string}>, today: string): Promise<{ok: true; days: DayCounts[]; partial: boolean} | {ok: false; code: 'auth'|'timeout'|'fault'}>`. It is pure apart from the injected `post`. It logs in, then searches: Resident; CheckedOut with departure today; and PreArrival for each arrival date in the window. Then it logs out, counts, and on 7007 logs in again once.
  - `index.ts` takes `{job_id}` only, with a UUID check. It claims the job (and stops with 200 if nothing comes back), runs `runSync` with a 20-second timeout per request, and writes or fails the job. It never logs bodies, credentials or names.

- [ ] **Step 1: Write `run.test.ts`** with a fake `post`:
  - `logs in, searches, logs out and returns counts`;
  - `re-logs in once on 7007`: the first search returns 7007, the second login succeeds, and the result is ok;
  - `fails with auth when LogIn is refused`;
  - `fails with timeout when post rejects with AbortError`;
  - `never passes the password to anything but the LogIn body`, checked by inspecting every call.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `run.ts` and `index.ts`.
- [ ] **Step 4:** Run it. Expected: PASS, and the full `pnpm test` passes.
- [ ] **Step 5:** Deploy `pms-sync` with `deploy_edge_function` to `ydqcnuypokrdcpplzaie`, with JWT verification off (the function trusts only a claimed job). The owner's plan approval covers this deployment; no secret is added.
  - Smoke test: POST `{"job_id":"00000000-0000-0000-0000-000000000000"}`. Expected: 200 with no work done, and `pms_sync_log` unchanged.
  - Then commit: `feat(pms): pms-sync Edge Function (claims queued jobs only)`.

### Task 5: Settings → Integrations (app)

**Files:**
- Create:
  - `src/modules/pms/queries.ts` (`getConnections(orgId)` and `getFigures(orgId, locationIds, from, to)`, using `fetchAll()`);
  - `src/modules/pms/actions.ts`;
  - `src/modules/pms/schemas.ts`, with `schemas.test.ts`;
  - `src/modules/pms/components/connection-card.tsx`;
  - `src/modules/pms/components/connection-form.tsx`.
- Create: `src/app/app/[orgSlug]/settings/integrations/page.tsx`.
- Modify:
  - `src/app/app/[orgSlug]/settings/layout.tsx`: add an "Integrations" item when the `pms` module is on and the user has `pms.manage`;
  - `src/messages/en-GB.json`: a `pms` namespace.

**Interfaces:**
- Consumes: Task 1 and Task 2 functions.
- Produces actions:
  - `saveConnection(fd: FormData)`;
  - `setRooms(fd)`;
  - `disconnect(fd)`;
  - `syncNow(fd)`.

  Each goes through `runAction({namespace:'pms', module:'pms', permissions:['pms.manage']}, …)`.

  Zod `connectionSchema`:
  - `mode` is `practice|live`;
  - for live: `siteId` 1–32 characters, `interfaceId` an integer 1–99999, `operatorCode` 1–64 characters, `endpointKey` from the allow-list keys;
  - `password` 1–128 characters, optional when editing;
  - `roomsToSell` an integer 1–5000, optional.
- When the form includes a password and the session is not aal2, it reuses the existing MFA challenge flow (as the HR panel does) and shows "Confirm with two-step sign-in to save the password".

- [ ] **Step 1: Write `schemas.test.ts`:** the live mode fields are required, practice mode needs none of them, and an unknown endpoint key, rooms 0 or rooms 5001 are rejected.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Build the page. It shows a card per property with:
  - status (ok / partial / error with the fixed wording / never synced);
  - last sync as DD/MM/YYYY HH:mm, London time;
  - the mode;
  - buttons "Use practice figures", "Set up RezLynx", "Sync now" and "Disconnect" (the last with an in-page confirmation);
  - the help line "Your Guestline representative supplies these details.";
  - the live note "Live connection is unproven until Guestline issues your details".
- [ ] **Step 4:** Run the tests (PASS) and all four checks. In the browser, through the /demo sandbox: switch on Hotel PMS in Settings → Modules, use practice figures and sync. Check at 360 px and 1280 px, in light and dark, with 0 axe violations and no sideways scroll.
- [ ] **Step 5:** Commit: `feat(pms): Settings → Integrations with practice and RezLynx set-up`.

### Task 6: Figures on the rota and the Today screen

**Files:**
- Create:
  - `src/modules/pms/components/pms-today-card.tsx`;
  - `src/modules/pms/components/pms-day-line.tsx`;
  - `src/modules/pms/format.ts`, with `format.test.ts` and `pms-today-card.test.tsx` (the `renderToStaticMarkup` style).
- Modify:
  - `src/app/app/[orgSlug]/today/page.tsx`: fetch figures in the existing parallel `Promise.all` when `m.has("pms") && can(ws,"pms.view")`;
  - `src/modules/rota/components/rota-board.tsx` (day header extras around lines 1041–1064) and its page loader: pass `pmsByDay` when the module is on and the user has `pms.view`. Rota imports `PmsDayLine` only through the page, which passes it as a prop or slot, so `src/modules/rota` never imports `src/modules/pms`.

**Interfaces:**
- Consumes: `getFigures` (Task 5).
- Produces:
  - `occupancyLabel(pct: number|null): string`;
  - `<PmsTodayCard figures={DayFigures|null} tomorrow={DayFigures|null} practice={boolean} syncedAt={string|null} />`;
  - `<PmsDayLine figures={DayFigures|null} practice={boolean} />`.

- [ ] **Step 1: Write the tests:**
  - `occupancyLabel(null)` is `null`, and the card then shows "Add rooms to sell to see occupancy";
  - `occupancyLabel(72.4)` is "72%";
  - the card with practice=true contains "Practice figures";
  - the card shows "Departures today" and "of which still to leave";
  - with figures older than 3 hours it shows "Last updated HH:mm";
  - with null figures the card shows "No figures yet".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The rota day line reads "In house 54 · Arr 12 · Dep 9 · 72%" with a visually hidden full sentence for screen readers.
- [ ] **Step 4:** Run the tests and the checks. Check in the browser that the rota board loads in under the previous timing (no extra sequential query), at 360 px and 1280 px, light and dark, with 0 axe violations.
- [ ] **Step 5:** Commit: `feat(pms): arrivals, departures, in house and occupancy on Today and the rota`.

### Task 7: Public Integrations page with logos, detail pages and landing button

**Files:**
- Create:
  - `src/app/integrations/integrations.ts` (the list) with `integrations.test.ts`;
  - `src/app/integrations/page.tsx` (the logo grid);
  - `src/app/integrations/[key]/page.tsx` (detail; `generateStaticParams` from the list; unknown key → `notFound()`);
  - `public/integrations/<key>.(svg|png)`, the official logo files.
- Modify:
  - `src/app/page.tsx`: an "Integrations" button in the hero or modules section (owner: "a nice button saying Integrations"). It links to `/integrations`. No Hotel PMS card is added to `modules`.
  - `src/messages/en-GB.json` (`integrations` namespace: page copy plus one `items.<key>` block per entry: `summary`, `brings` (a list), `where`, `needs`);
  - `docs/INTEGRATIONS_RESEARCH.md`: a logo source table (key, URL, date fetched, licence or brand-guideline note);
  - `docs/LAUNCH_REMINDERS.md`: "Vendor logos are shown without permission (owner's choice, 06/12/2026). Ask each vendor for permission or partner status before launch. Replace a logo with a lettermark at once if a vendor objects.";
  - `src/proxy.ts`, only if public routes are allow-listed there.

**Interfaces:**
- Produces `INTEGRATIONS: Integration[]`, where `type Integration = {key: string; name: string; category: 'pms'|'epos'|'accounting'|'payroll'; status: 'in_development'|'planned'; logo: string | null; researched: boolean}`. `logo` is a path under `/integrations/`, or null for a lettermark. Entries, in order:
  - pms, in_development (researched: true): `rezlynx` "Guestline RezLynx", `mews` "Mews", `cloudbeds` "Cloudbeds", `little_hotelier` "Little Hotelier (SiteMinder)";
  - pms, planned (researched: false): `opera_cloud` "Oracle OPERA Cloud", `apaleo` "apaleo", `eviivo` "eviivo", `newbook` "Newbook";
  - epos, planned: every EPOS system in INTEGRATIONS_RESEARCH.md §1–2 (researched: true);
  - accounting, planned: `xero` "Xero", plus others in the research doc;
  - payroll, planned: `payroll_csv` "Payroll file export (BrightPay, Sage 50 Payroll, Moneysoft, IRIS)".
- Produces `lettermark(name: string): string`, which returns 1–2 uppercase letters (e.g. "Guestline RezLynx" → "GR"; "Mews" → "M").

- [ ] **Step 1: Write `integrations.test.ts`:**
  - every status is `in_development` or `planned` (no `available`);
  - exactly `rezlynx`, `mews`, `cloudbeds` and `little_hotelier` are in_development;
  - keys are unique and match `^[a-z0-9_]+$`;
  - every non-null `logo` exists on disk under `public/`;
  - every key has `summary`, `brings`, `where` and `needs` in `en-GB.json`;
  - an entry with `researched: false` has a `needs` text containing "subject to the supplier's access terms";
  - the `lettermark` cases above.
- [ ] **Step 2:** Run `pnpm vitest run src/app/integrations`. Expected: FAIL.
- [ ] **Step 3: Fetch the logos.**
  - Use each vendor's press or brand kit first, otherwise the logo file on its website. Prefer SVG.
  - Save files untouched, except for trimming transparent padding. Record each source in the research doc.
  - If a host is blocked by the sandbox network, ask the owner to allow it. If no official file can be found, set `logo: null`.
  - Do not use third-party logo aggregator sites.
- [ ] **Step 4: Build the pages.**
  - **Grid page:**
    - Grouped by category, with headings "Hotel systems (PMS)", "Tills (EPOS)", "Accounting" and "Payroll".
    - Each tile is a link to `/integrations/<key>` containing the logo on a fixed light plate (so dark logos stay readable in dark mode), the name and a status badge. The logo has `alt="<name> logo"`; for a lettermark, the tile shows a tokens-coloured lettermark instead.
    - Top note: "Connecting a system may need an account or approval from its supplier. Taventra Hub keeps only the figures it needs, not guest details."
    - Footer note: "Logos and names belong to their owners. Showing them does not mean the owner endorses or partners with Taventra Hub."
  - **Detail page:**
    - logo, name and status;
    - "What it will do" (the `summary`);
    - "What comes into Taventra Hub" (the `brings` list);
    - "Where you will see it" (the `where`);
    - "What your business needs" (the `needs`);
    - a back link, and the same footer note.
  - Use the same header and footer as `/legal`, `next/image` for logos, and design tokens only.
- [ ] **Step 5:** Run the tests and checks, and `rm -rf .next && pnpm build`. In the browser, check the landing button, the grid and one detail page at 360 px and 1280 px, light and dark, with 0 axe violations and no sideways scroll.
- [ ] **Step 6:** Commit: `feat(site): Integrations page with logos and detail pages, landing button`.

### Task 8: Demo step, help guide, docs and e2e

**Files:**
- Create:
  - `supabase/migrations/20261206160000_demo_pms.sql`, the builder step `private.demo_pms(p_org uuid)`. It grants and switches on `pms` and adds a practice connection for the Oakmere hotel property with `rooms_to_sell` 48. It is patched in with the position() guard and wrapped in `begin … exception when others then raise warning 'demo pms step skipped: %', sqlerrm; end;`. **Do not rebuild the demo**; the owner asks for rebuilds.
  - `e2e/pms.spec.ts`: practice set-up, Sync now, the figures on Today.
- Modify:
  - `src/help/guides.ts`: guide "Connect RezLynx";
  - `docs/ARCHITECTURE.md`: a decisions row, plus the sync flow added next to send-push;
  - `docs/DATABASE_SCHEMA.md`: tables and the migration log rows;
  - `docs/SECURITY.md`: credentials and job claim;
  - `docs/COMPLIANCE_CHECKLIST.md`: roles per spec §8.5, and the DPA / sub-processor update item before any live hotel [A];
  - `docs/INTEGRATIONS_RESEARCH.md`: the RezLynx findings from spec §2 [V];
  - `docs/LAUNCH_REMINDERS.md`: the questions for Guestline (spec §10) and the demo rebuild needed to show PMS;
  - `docs/PROGRESS.md`;
  - `CHANGELOG.md`;
  - `CLAUDE.md`: add `pms_test.sql (10/10)` and `pms_sync_test.sql (9/9)` to the suite list.

- [ ] **Step 1:** Dry-run `private.demo_pms` in a single rolled-back `do` block that raises with its counts. Expected: 1 connection and 14 practice rows. Do not run `build_showcase_demo()`.
- [ ] **Step 2:** Apply the migration. Run `access_demo_test.sql` and the Global Constraints suites, then `get_advisors`.
- [ ] **Step 3:** Write the e2e spec. Run it only if the `E2E_*` variables exist; otherwise report it as not run.
- [ ] **Step 4:** Update the docs. Run the four checks and `rm -rf .next && pnpm build`, and confirm the demo-password grep prints 0.
- [ ] **Step 5:** Commit: `docs(pms): demo step, help guide, docs and e2e spec`.
