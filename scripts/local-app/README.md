# The whole app on this machine (`scripts/local-app`)

Runs the web app in a browser against the local test database (`scripts/db-local`), signed in as different kinds of manager. **Local testing only:** it never contacts a Supabase project, and it must never be pointed at one.

```text
browser → Next.js app (3100) → stand-in for Supabase's API (3101) → local PostgreSQL (Unix socket)
```

## Use

```bash
pnpm install --frozen-lockfile
export PG_BIN=/opt/postgresql-17/bin           # or PG_MAJOR=17; see scripts/db-local/README.md
export TAVENTRA_DB_DIR=/tmp/taventra-db-mine TAVENTRA_DB_PORT=55110
scripts/local-app/start.sh                     # database, demo data, API, production build, app
node scripts/local-app/visit.mjs               # sign in as three managers and open four pages
node scripts/local-app/calls.mjs               # database and Auth calls per page view
node scripts/local-app/check.mjs               # check the stand-in itself
node scripts/local-app/embed-check.mjs         # spa online booking on another website, start to finish
node scripts/local-app/enquiry-check.mjs       # events enquiry form on another website, start to finish
node scripts/local-app/contract-check.mjs      # events proposal and contract, from the price list to Accept
node scripts/local-app/invoice-check.mjs       # events invoices, payments, a credit note and the files
scripts/local-app/seed-finance.sh              # add Fernhill Hotels, the Finance example of docs/FINANCE_EXAMPLE_MONTH.md
scripts/local-app/stop.sh                      # stop; delete the database and passwords
```

The first start takes about two minutes, mostly the build. After that a build is reused until a source file or a port changes. `start.sh --dev` runs `next dev`, `--fresh` replaces this copy's database, `--no-seed` leaves the data alone. `stop.sh --keep-db` stops only the servers.

After changing a migration that was already applied, use `--fresh`. New migrations are applied at each start; if you apply one while the app runs, use `node scripts/local-app/ctl.mjs reload`.

### Several copies at once

Give each copy its own **git worktree** and its own settings, and use the same settings for every script. Two copies in one checkout are refused, because they would share `.next`.

| Variable                              | Default                  | Purpose                                                              |
| ------------------------------------- | ------------------------ | -------------------------------------------------------------------- |
| `LOCAL_APP_PORT`                      | `3100`                   | the web app                                                          |
| `LOCAL_API_PORT`                      | app port + 1             | the Supabase stand-in                                                |
| `TAVENTRA_DB_DIR`, `TAVENTRA_DB_PORT` | one per checkout         | the database (`scripts/db-local`); `--fresh` and `stop.sh` delete it |
| `LOCAL_APP_RUN_DIR`                   | `<TAVENTRA_DB_DIR>-app`  | logs, passwords, uploaded files; must be outside the repository      |
| `LOCAL_API_POOL`                      | `10`                     | database connections for API requests                                 |
| `LOCAL_APP_FAULT`                     | unset                    | start with a fault, e.g. `action_centre:timeout`                     |

Browsers share cookies between ports of `localhost`, so open two copies in separate browser profiles.

## People

`seed.sh` builds the Oakmere showcase demo with the product's own `private.build_showcase_demo()`, then adds what it lacks. Every role holds exactly its default template's permissions (`check.mjs` proves it). Random passwords are made at each seed and written to `<run dir>/users.json` (mode 600), never printed.

Oakmere is a demo, so nothing in it asks for two-step sign-in; Harbour Inn is a real business and does. The seed takes away the mark of the demo that visitors share, because staff records, pay and finance are read-only there (`seed.sql`, step 6).

| Key                    | Role               | Works in                                  | Workspace level |
| ---------------------- | ------------------ | ----------------------------------------- | --------------- |
| `owner`                | Owner              | the whole business                        | management      |
| `general-manager`      | General Manager    | both properties                           | management      |
| `duty-manager`         | Duty Manager       | the whole of Oakmere House                | management      |
| `spa-manager`          | Department Manager | Spa                                       | department      |
| `restaurant-manager`   | Department Manager | Restaurant                                | department      |
| `foh-manager`          | Department Manager | Front of house, Oakmere Brasserie         | department      |
| `kitchen-manager`      | Department Manager | Kitchen, Oakmere Brasserie                | department      |
| `bar-manager`          | Department Manager | Bar                                       | department      |
| `housekeeping-manager` | Department Manager | Housekeeping                              | department      |
| `reception-manager`    | Department Manager | Reception                                 | department      |
| `maintenance-manager`  | Department Manager | Maintenance                               | department      |
| `events-manager`       | Department Manager | Events                                    | department      |
| `two-departments`      | Department Manager | Restaurant (main) and Bar                 | department      |
| `head-chef`            | Head Chef          | Kitchen, Oakmere House                    | department      |
| `supervisor`           | Supervisor         | Restaurant                                | department      |
| `no-department`        | Department Manager | nothing: no property or department        | staff           |
| `staff`                | Team member        | Restaurant                                | staff           |
| `spa-therapist`        | Team member        | Spa                                       | staff           |
| `new-starter`          | Team member        | Oakmere House, started in the last 90 days | staff           |
| `hr`                   | HR & Payroll       | both properties                           | management      |
| `other-business-owner` | Owner              | Harbour Inn, another business             | management      |

`private.workspace_level()` gives "department" only to someone who runs a department, so "a department-level person with no managed department" cannot exist: `no-department` is the nearest case, and the app treats them as staff.

### With the practice Xero

Oakmere gets a practice Xero only when the practice is switched on before it is seeded:

```bash
scripts/db-local/up.sh --migrate
source "$TAVENTRA_DB_DIR/env" && psql -c "insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on'; update private.integration_providers set enabled = true where key = 'mock_xero'"
scripts/local-app/start.sh
```

## Calls per page

`preload.mjs`, loaded into the app's server, gives each page request an id and passes it on with each Supabase call, so counts are exact even when pages load at the same time. The log is `<run dir>/requests.jsonl`: names, statuses, times and sizes, never tokens, filters or contents.

```bash
node scripts/local-app/ctl.mjs reset-log
node scripts/local-app/visit.mjs --users spa-manager --paths ,/spa --repeat 5
node scripts/local-app/calls.mjs --type document            # medians per page
node scripts/local-app/calls.mjs --type document --detail   # every call of every view
```

`database` counts table and function calls, `dbMs` adds up their database time (they overlap, so it is more than the wait), `firstByteMs` is when the page starts to arrive and `doneMs` when it has all arrived. Types: `document` (address typed or reloaded), `navigation` (link), `prefetch`, `action` (form) and `other`.

## Faults

```bash
node scripts/local-app/ctl.mjs fault action_centre timeout   # by function or table name
node scripts/local-app/ctl.mjs clear
```

| Mode        | What the app sees                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `fail`      | an error at once (500, `XX000`)                                                                     |
| `timeout`   | the database's real statement timeout after 8 seconds (500, `57014`), holding a connection as live  |
| `hang`      | no answer until `clear`                                                                             |
| `slow [ms]` | the real answer, `ms` later (default 3,000)                                                         |

`node scripts/local-app/slow-overview.mjs` slows `action_centre` by 20 seconds, opens the Overview as the owner and the general manager at 1280 and 360 px, and prints when each part was on screen. It fails when the greeting, or a card that does not show Action Centre items, waited for them (`--mode timeout` for a failed read, `--shots <folder>` for pictures).

## What differs from Supabase

- **PostgREST is a stand-in** (`rest.mjs`), because no real one could be downloaded here (not in apt, npm or pip; Docker Hub refused with 429 Too Many Requests; GitHub release downloads are not allowed). It covers the query syntax this app uses. Anything else gets HTTP 501 with code `LOCAL501` and a line in `<run dir>/api.log`, never an empty answer. Not supported: many-to-many embeds, embeds on views or function results, spreads, aggregates, full-text and range filters, CSV, the `Range` header, planned counts and ordering by an embedded table. It has not been compared with a real PostgREST, so error wording, and rarely a code or status, may differ.
- **What decides access is real.** Each request is one transaction as `authenticator` with the token's role, claims and that role's `statement_timeout`; RLS, grants and functions are the repository's own migrations. Answers stop at 1,000 rows, as live.
- **Auth is a stand-in** (`auth.mjs`): password sign-in, refresh, get and update user, sign-out and authenticator apps, with ES256 tokens the app verifies locally. No sign-up, email links, password reset, anonymous demo, one-time codes, rate limits or CAPTCHA: these answer 501. The signing key is made at each start, so everyone is signed out by a restart.
- **Storage is a stand-in** (`storage.mjs`): RLS decides, bucket size and type limits apply, and seeded photos with no file are served as a grey placeholder. No image resizing, copy, move or replace.
- **No Edge Functions, Realtime, scheduled jobs, push or email.** The clock-tablet photo upload fails here.
- **The app's server can reach only this machine.** `preload.mjs` blocks every other address, and `.env.local` is overridden, so the weather and AI services never answer. The build itself may fetch the Google fonts. The browser is not blocked, but the app's Content-Security-Policy limits it to the app and the stand-in.
- **The business is marked as a demo**: the demo banner shows. HR & Pay is on with example records; its management pages ask for two-step sign-in, which works here with any authenticator app.
- **Times are not live times.** The database is local, small and has fsync off, there is no network between the parts, and no Nano-size limits. Use counts, and before-and-after on the same machine; do not quote milliseconds as live speed.
