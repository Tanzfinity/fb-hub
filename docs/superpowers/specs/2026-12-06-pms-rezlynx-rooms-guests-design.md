# PMS integration: RezLynx rooms and guests (design)

_Date: 06/12/2026 · Status: **approved by the owner 06/12/2026** ("I approve it but one mention…", §8.4 landing page) · Owner decisions quoted; everything else marked as Claude's call._

## 1. Intent and why

The owner (06/12/2026): "Now we will start with integrations. First we need to start with PMS systems as this will give Taventra a level up as all necessary data can be shared in Taventra and we can see real figures." First PMS: **Guestline RezLynx** ("Let's connect first Rezlynx"). First figures: **rooms and guests — arrivals, departures, in-house guests and occupancy per day, feeding rota demand and the Today screen** (owner's pick (a)). Approach: **a live, scheduled connection with a practice mode until credentials exist** (owner: "Go with approach 1").

Today the rota's demand forecast (`public.rota_forecasts`: covers and sales per property per day) is typed in by hand. Hotel managers plan breakfast, housekeeping and front-of-house staffing from arrivals, departures and how full the house is. Bringing those numbers in from the PMS means the rota and Today show real figures without anyone retyping them.

## 2. What we know about RezLynx (evidence)

From Guestline's developer portal, read 06/12/2026 ([V], https://developers.guestline.com/ and the "Rezlynx API" details page):

- **Protocol:** SOAP (XML), endpoint pattern `https://developers.azure-api.net/rezlynx-web-service/?soapAction=http://tempuri.org/RLXSOAP19/RLXSOAP19/<method>`. The portal says simpler REST endpoints are planned. The production endpoint is not stated; it comes with the credentials.
- **Authentication:** `LogIn` with **SiteID, InterfaceID, OperatorCode, Password** — "These credentials will be supplied by your Guestline representative. … only certain API methods will be available, based on your InterfaceID." It returns a SessionID; sessions expire after inactivity (error code 7007). `LogOut` exists.
- **`pmsbkg_BookingSearch`:** filters include `BookingStatus` (PreArrival, Resident, Cancelled, CheckedOut, NoShow), `ArrivalDate`, `DepartureDate`, `BookingType`, `Limit` ("default 200"), `ReturnAllGuestsInNameSearches`, `IncludeMasterBookings`. It returns reservations with `BookRef`, `RoomPickID`, `BookingType` (Bedroom, Function, Nra, Master), `BookingStatus`, `RoomTypeCode`, `Arrival`, `Departure`, a `Guests` object, contact, company and cost fields.
- **`pmscfg_RoomTypeList`:** room types with `RoomTypeClass` (Bedroom, FunctionRoom, Other) and `Pax` (maximum people). **No room count per type** is documented.
- **Not found:** webhooks or push notifications (so we poll), fees, a public test environment, certification steps, rate limits, and a ready-made occupancy report. These are questions for Guestline.

Earlier research: docs/INTEGRATIONS_RESEARCH.md §4 (Guestline row).

## 3. Goals

1. A business with the module can connect each **property** to a RezLynx site and see, for **today and each of the next 13 days**:
   - arrivals (rooms and guests);
   - departures (rooms and guests);
   - in-house rooms and guests (staying that night);
   - occupancy % (in-house bedrooms ÷ rooms to sell).
2. The figures refresh **automatically every hour** and on **"Sync now"**. Each property shows when it last synced and whether the last sync worked.
3. **Rota:** the planning area that shows the covers and sales forecast also shows these figures per day, read-only, beside the forecast. The manager still types the forecast; the PMS figures inform it.
4. **Today:** each property's Today screen shows today's arrivals, departures, in-house guests and occupancy, with the sync time.
5. **Practice mode:** a connection can run on made-up figures, clearly labelled "Practice figures", so the demo, tests and the owner can see everything working before any credentials exist.
6. The live RezLynx code is written from Guestline's documented requests and replies and tested against those documented XML examples. It is described as **unproven until a hotel provides credentials**.

## 4. Non-goals (this step)

- No function bookings into Events, no revenue, folio or financial figures, no housekeeping room status, and nothing written back to RezLynx. These are later steps.
- No file upload or import of RezLynx reports (Approach 2 is deferred; the owner may ask for it if credentials are slow).
- No other PMS yet. The design keeps a provider field so Mews, Cloudbeds and others can follow.
- No automatic changes to the covers forecast.

## 5. Anti-goals (would make this a failure even if it works)

- **Storing guest personal data.** Replies contain names and contact details. Only **daily counts** are kept; names, contacts, booking references and costs are discarded in memory and never logged or saved.
- **Practice figures mistaken for real ones.** Every place figures appear says "Practice figures" while in practice mode.
- **Credentials exposed.** The RezLynx password never reaches the browser, logs, the repository or any table a user can read.
- **Spend or outside sign-ups without approval.** £0. Asking Guestline for an interface is the owner's or the hotel's action.
- **Slowing pages down.** Pages read stored counts; nothing calls RezLynx while a page loads.

## 6. Constraints (from CLAUDE.md and the existing system)

- A new optional module, `pms` ("Hotel PMS"), in the catalogue and plans. It is reached only through `module_enabled()` / `requireModule()` and needs a grant. Core never imports it. The rota and Today pages render its components only when the module is on, as Today already does for rota and time.
- New permission keys:
  - `pms.manage`: set up or remove a connection, switch practice mode, enter rooms to sell, Sync now.
  - `pms.view`: see the figures.

  Both go in a migration, `src/core/permissions.ts` and the messages file. Owner and General Manager templates get both; manager templates get `pms.view`.
- New tables carry `organisation_id` and `location_id`, with RLS using the set-based `private.rls_*` helpers and explicit grants. Nothing goes to `anon`. Tables owned by functions get no direct writes. A new SQL suite covers cross-tenant isolation, role limits, anon and direct writes.
- **Credentials** are stored like the NI numbers: the password is encrypted with `pgp_sym_encrypt` under one Vault-held key, into a `private` table (the `hr_field_key` pattern in `20261202220801_hr_pay.sql`, not a Vault secret per row), and reached only through `private` functions. `pms.manage` sets or replaces the password but can never read it back. **Setting or replacing credentials needs a two-step sign-in (`aal2`) session**, like HR and pay (Claude's call: these credentials open a system full of guest data, and setup is rare and done by owners or GMs).
- **Scheduling:** pg_cron (approved 04/12/2026) calls a new Supabase Edge Function `pms-sync` through `pg_net`, as `send-push` is called. The Edge Function holds no secrets in code and uses only Supabase-managed environment values.
- British English, en-GB messages, dates DD/MM/YYYY, Europe/London days (a "day" is a London calendar date), WCAG 2.2 AA, design tokens.
- Supabase's 1,000-row limit: reading 14 days × properties is small, but use `fetchAll()` where a query could grow.

## 7. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| 1. Scheduled live connection, practice mode until credentials | Real figures with no daily task; live part unproven until credentials | **Chosen by the owner** |
| 2. Upload a RezLynx report file daily | Works with real data now, but manual and tied to one report layout | Deferred |
| 3. Both | More to build now | Deferred; upload can be added later |

Also rejected (Claude's call): running the sync from a Vercel cron. The Hobby plan's cron runs at most once a day, and a Next.js route would need a privileged key the app deliberately doesn't have.

## 8. Design

### 8.1 Data (Claude's calls on names and shapes)

- `public.pms_connections`, one per property (`organisation_id`, `location_id` unique):
  - `provider` (`'rezlynx'`) and `mode` (`'practice'` | `'live'`);
  - `site_id` and `interface_id` (not secret, shown to `pms.manage`);
  - `operator_code`;
  - `endpoint_url`, chosen from an allow-list, never free text. The allow-list is a fixed list in a migration (Claude's call: adding a host is a reviewed release, which is fine at pilot scale; no admin screen). It starts with the one documented gateway, `developers.azure-api.net` (path `/rezlynx-web-service/`). Until a hotel confirms its production endpoint, live mode is offered only with that host and the settings card says "Live connection is unproven until Guestline issues your details";
  - `rooms_to_sell` (integer, entered by the manager, because RezLynx documents no room count);
  - `enabled`, `last_synced_at`, `last_status` (`ok` | `error`), `last_error_code`, and `last_error_text` (short and fixed wording, never raw XML);
  - audit columns.

  The password is in Vault, keyed by connection id.
- `public.pms_daily_figures`, keyed `(location_id, day)` with `organisation_id`:
  - `arrivals_rooms`, `arrivals_guests`;
  - `departures_rooms`, `departures_guests`;
  - `inhouse_rooms`, `inhouse_guests`;
  - `occupancy_pct` (generated or computed; null when `rooms_to_sell` is missing);
  - `synced_at`, and `source` (`practice` | `rezlynx`).

  Rows are replaced on each sync for the 14-day window. Past days are kept for reports, trimmed after 400 days.
- `private.pms_sync_log`: when, which connection, result and counts, with **no guest data and no XML**. Kept 30 days.

### 8.2 Counting rules (Claude's calls; to be checked against a real site)

Only `BookingType = 'Bedroom'` counts. Master, Nra and Function bookings are excluded. Cancelled and NoShow are excluded. Each reservation line (`BookRef` + `RoomPickID`) is one room. Guests = the number of entries in `Guests` when called with `ReturnAllGuestsInNameSearches = true`, or 1 if empty. For London day D:

- **arrival** if the Arrival date is D;
- **departure** if the Departure date is D;
- **in-house** for the night of D if Arrival date ≤ D < Departure date and the status is PreArrival or Resident. A guest leaving on D is not in-house on the night of D.

**Departures mean all departures due that day**, including guests who have already checked out (Claude's call: the figure housekeeping plans from should not fall through the day). The Today card shows it as "Departures today" with "of which still to leave" as a smaller line.

To fetch: one search for `Resident` bookings, one `CheckedOut` search with `DepartureDate` = today, plus one `PreArrival` search per arrival date in the window. Each search sets `Limit` above the default. If a reply returns exactly the limit, the sync is marked **partial** and says so, rather than showing a silently low number.

### 8.3 Sync flow

1. pg_cron runs `private.pms_queue_sync()` hourly. It picks enabled connections not synced in the last 55 minutes.
2. It writes a row to a private `pms_sync_jobs` queue and calls the `pms-sync` Edge Function through pg_net with only the job id. Note that `send-push` authenticates nothing (ARCHITECTURE.md), so `pms-sync` must not trust a bare connection id: it **claims a queued, unclaimed, recent job** (single use, expires after a few minutes) through a `private` definer function that only the service role may call. A caller who knows an id but has no queued job gets nothing.
3. The Edge Function, through that claim, gets the connection and the decrypted password. It then runs LogIn, the searches and LogOut (and LogIn again once on code 7007), counts in memory, and writes the counts through a definer function that checks the claimed job.
4. **Practice mode** skips RezLynx and generates believable figures for the property: a fixed seed per day, weekend peaks, within `rooms_to_sell`.
5. **"Sync now"** (needs `pms.manage`) queues the same job for that property, at most once a minute.
6. **Failures:** wrong credentials, timeouts or SOAP faults set `last_status = error` with a fixed message ("RezLynx refused the sign-in details", "RezLynx did not reply in time"). Figures from the last good sync stay visible, marked with their age. After 3 hours of failures, `pms.manage` holders get one Action Centre item through `private.notify()`.

### 8.4 Screens (Claude's calls, within DESIGN_SYSTEM.md)

- **Settings → Integrations → Hotel PMS** (`pms.manage`). A card per property:
  - status, last sync and mode;
  - a "Set up RezLynx" form (Site ID, Interface ID, Operator code, Password, endpoint and rooms to sell);
  - "Use practice figures", "Sync now" and "Disconnect".
  - Guidance text: "Your Guestline representative supplies these details."
- **Rota planning**, where the forecast is entered: a read-only row per day with arrivals, departures, in house and occupancy %, the sync time, and the "Practice figures" label when it applies.
- **Today:** a small card for the selected property with today's four figures, tomorrow's arrivals and the sync time. It is hidden without `pms.view` or the module.
- **Demo:** the Oakmere demo gets a practice connection for the hotel property, built in a new builder step. The owner must ask for a rebuild.

- **Landing page (owner, 06/12/2026):** "Do not add it on the landing page as a module. Add a nice button saying Integrations or something similar and inside list all the integration that we will have available." So there is no Hotel PMS card in the landing page's module list. Instead, the landing page gets an **Integrations** button that opens a public `/integrations` page. That page lists the integrations with an honest status per entry (Claude's call on wording):
  - "In development": RezLynx, Mews, Cloudbeds and Little Hotelier (SiteMinder) (owner, 06/12/2026). These four are the PMS connectors built next, in that order after RezLynx, so the label stays true;
  - "Planned": every other integration, including the other systems on the shortlist in docs/INTEGRATIONS_RESEARCH.md.

  Nothing says "Available" until a live connection has worked with a real customer. The page states that connecting may need an account or approval from the vendor.

  **Logos (owner, 06/12/2026): "On this page I need icons(photos) with the logo of each PMS. Each icon/photo should be clickable and inside the information about what the integration will be about."** When asked, the owner chose official logos now, accepting the trademark risk; the risk is recorded in LAUNCH_REMINDERS. Rules:
  - Each logo is the vendor's own published file (press or brand kit first, otherwise the website). It is saved under `public/integrations/` and never changed in shape or colour. Its source URL and the date are recorded in INTEGRATIONS_RESEARCH.
  - The logo only identifies the system. Near the top, the page says: "Logos and names belong to their owners. Showing them does not mean the owner endorses or partners with Taventra Hub."
  - If a vendor asks us to remove its logo, we replace it with a lettermark at once.
  - If no official file can be found, use a lettermark tile in design tokens.
  - Each tile is a link to its own page, `/integrations/<key>`. That page shows the logo, name, status, and **what the integration will do**: the figures it brings in, where they show in Taventra Hub and what the hotel needs from the vendor. Claims about a vendor's API come only from INTEGRATIONS_RESEARCH, with evidence. For a Planned system that has not been researched, the page only says what we intend to bring in, "subject to the supplier's access terms".

### 8.5 Help and docs

A Help Centre guide, "Connect RezLynx", plus updates to ARCHITECTURE (the decisions table), DATABASE_SCHEMA (plus the migration log), SECURITY (credential handling), COMPLIANCE_CHECKLIST (roles: the hotel is the controller of its guest data and Guestline is its processor; when the hotel connects RezLynx, Taventra becomes a processor of that guest data for the moment it is counted, then discards it. Add an item to bring the data processing agreement and sub-processor wording up to date before any live hotel connects; no legal page changes in this step, because the legal drafts already await solicitor review), INTEGRATIONS_RESEARCH, CHANGELOG and LAUNCH_REMINDERS. LAUNCH_REMINDERS gets: "ask Guestline for an interface and test credentials; confirm fees and certification".

## 9. Left to the builder or the plan

- Exact SOAP envelopes and XML parsing in the Edge Function (Deno). Use Guestline's documented example XML as test fixtures.
- How the signed internal token between pg_net and the Edge Function works. Reuse the `send-push` pattern.
- The practice figure generator's details.
- Exact placement of the rota row and the Today card.

## 10. Open questions for Guestline (owner's action, not blocking the build)

1. How does a hotel request an Interface ID for a third-party system, and is there a fee?
2. Is there a test site?
3. Is certification required?
4. What are the production endpoint and the rate limits?
5. What is the largest `Limit` allowed in `pmsbkg_BookingSearch`?
