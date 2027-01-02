# Local test database (`scripts/db-local`)

A throwaway PostgreSQL that applies every migration in `supabase/migrations` and runs the SQL suites in `supabase/tests`, with no Supabase project, network or Docker. **Local testing only:** nothing here ever connects to a Supabase project, and nothing here may be pointed at one.

## Use

```bash
scripts/db-local/up.sh --migrate   # fresh cluster + Supabase stand-ins + all migrations (about 10 s)
scripts/db-local/test.sh           # every suite; prints suite → PASS/FAIL with the raised message
scripts/db-local/test.sh rls_core hr_pay push_test   # chosen suites (name, name_test or a path)
TEST_JOBS=4 scripts/db-local/test.sh   # four suites at once, each in its own copy of the database (every suite: under 2 minutes instead of 7)
scripts/db-local/races.sh          # two sessions at once: event rooms, the last owner, the demo, second workplaces and Finance (45 checks; not in CI)
node scripts/db-local/xero-walk.mjs 300 7   # bills to a practice Xero that loses answers, 300 random steps, start 7, against an independent sum (`1 7 many`: 300 bills within Xero's limits; not in CI)
scripts/db-local/migrate.sh        # apply migrations added since the last run (applied ones are skipped)
scripts/db-local/down.sh           # stop and delete (down.sh --keep: stop only)
```

`test.sh` exits non-zero if any suite fails, so it can gate CI. `VERBOSE=1` prints the full psql output of a failing suite. To query the database yourself: `source <dir>/env && psql` (up.sh prints the directory).

A new migration in your branch: run `migrate.sh` (or `up.sh --migrate` for a clean start), then the new suite, `catalogue_test` and `table_grants_test`, as CLAUDE.md asks after every migration.

### Settings

| Variable              | Default                                                    | Purpose                                                   |
| --------------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| `TAVENTRA_DB_DIR`     | `/tmp/taventra-db-<n>` (one per checkout, `<n>` from path) | data, socket, log, `env` file; wiped by `up.sh`           |
| `TAVENTRA_DB_PORT`    | `54329` + 0–599 (one per checkout)                         | server port (the server listens on a Unix socket only)    |
| `PG_MAJOR`            | unset                                                      | use `/usr/lib/postgresql/<n>/bin`; an error if not installed |
| `PG_BIN`              | `PG_MAJOR`'s, else newest `/usr/lib/postgresql/{17,16,15}/bin` | server binaries (any layout; wins over `PG_MAJOR`, which must then match) |
| `TAVENTRA_DB_OS_USER` | `postgres`                                                 | OS user that runs the server when the scripts run as root |
| `NO_SEED`             | unset                                                      | `test.sh` skips `seed.sql`                                |
| `TEST_JOBS`           | `1`                                                        | `test.sh` runs this many suites at once. It copies the database for each, so nobody else may be connected when it starts; the copies are deleted at the end |

A suite with a line `-- Parts: <n>` near its top can run as `n` parts beside each other (`test.part` is 1 to `n`); with `TEST_JOBS` above 1 `test.sh` does that. Without the setting the file runs everything, as it does through the Supabase MCP.

Each worktree gets its own directory and port, so parallel checkouts never share or wipe each other's database. `up.sh` refuses to wipe a directory outside `/tmp` unless `TAVENTRA_DB_ALLOW_DIR=1`.

### PostgreSQL version

The live database is Supabase **Postgres 17**, so use 17 where you can; 16 is the fallback. With neither variable set the scripts take the newest installed major. Pass the same `PG_MAJOR` / `PG_BIN` to every script (`up.sh`, `test.sh`, `migrate.sh`, `down.sh`), or export it once:

```bash
export PG_MAJOR=17                          # Debian/PGDG layout: /usr/lib/postgresql/17/bin
export PG_BIN=/opt/postgresql-17/bin        # any other build (a tarball, an npm-packaged build)
```

Installing 17 on Ubuntu (24.04 ships only 16): add the PostgreSQL apt repository (PGDG) with `sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y`, then `sudo apt-get install postgresql-17`, as CI does. A build without `pg_config` or `psql` (only `postgres`, `initdb`, `pg_ctl`) also works: the extension directory is found next to the binaries, and any `psql` 16+ on `PATH` is used. `up.sh` prints the server version and `test.sh` ends with it and the total run time, e.g. `db-local: PostgreSQL 17.12, total 24.254s (seed + suites)`.

CI (`.github/workflows/ci.yml`, job `database`) runs every migration and suite on both 17 and 16 (a matrix), installed from PGDG.

## What is in it

| File                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `up.sh`                               | `initdb` (bootstrap superuser `supabase_admin`, UTF-8, `C.UTF-8`, UTC, fsync off), starts the server, installs the stand-in extensions, loads `supabase-stubs.sql`                                                                                                                                                                                                                                    |
| `supabase-stubs.sql`                  | roles (`anon`, `authenticated`, `service_role` with BYPASSRLS, `authenticator`, `supabase_auth_admin`, `supabase_storage_admin`, `dashboard_user`, and `postgres` as a **non-superuser** with BYPASSRLS like on Supabase); Supabase's default grants in `public`; `extensions` schema with `pgcrypto` and `uuid-ossp` (pre-installed on Supabase); `auth` tables and `auth.uid()/jwt()/role()/email()`; `storage`; `vault` |
| `extensions/pg_net*`, `pg_cron*`      | stand-in extensions copied into the server's extension directory, so `create extension pg_net` / `pg_cron` in the migrations work unchanged                                                                                                                                                                                                                                                           |
| `migrate.sh`                          | applies each migration in filename order, in its own transaction, as `postgres`; records it in `supabase_migrations.schema_migrations`; stops at the first failure and names the file                                                                                                                                                                                                                |
| `seed.sql`                            | run by `test.sh`: one owner and one business (via `create_organisation`), and the `functions_base_url` setting, because a few suites assume a database that has data and a configured project                                                                                                                                                                                                       |
| `test.sh`                             | runs each suite in its own transaction; PASS only when the raised message says `TESTS PASSED` and every counted check ran (`n/n`, `n of n checks`)                                                                                                                                                                                                                                                   |
| `down.sh`, `lib.sh`                   | stop/delete; shared settings                                                                                                                                                                                                                                                                                                                                                                         |

## Known differences from a Supabase project

Results here are **local PostgreSQL** results (say which major: `test.sh` prints it). The live database is Supabase Postgres 17; record them as such.

- **Run on 17 before trusting a result.** On 16, anything 17-only (for example `JSON_TABLE`, some `MERGE … RETURNING` forms, new `pg_stat_*` columns) fails although it works live, and anything removed in 17 works although it fails live. On 08/12/2026 all 209 migrations and 59/59 suites passed with identical messages on 16.15 and 17.12. A local 17 is still not Supabase's build: its minor version and compile options can differ.
- **No Auth, Storage or PostgREST services.** `auth.*` and `storage.*` are tables and helper functions only: no sign-in, JWTs, MFA flows, file bytes or signed URLs. Tests impersonate users with `set_config('request.jwt.claims', …)` + `set local role`, exactly as on Supabase.
- **Vault is plain text.** `vault.secrets.secret` holds the value unencrypted; `vault.decrypted_secrets` just exposes it. Keys created by migrations (`hr_field_key`, `pms_credential_key`) are random per database, as live.
- **pg_cron never runs a job.** `cron.schedule` / `cron.unschedule` / `cron.job` work; schedules are only recorded. Jobs must be tested by calling their function.
- **pg_net never sends.** `net.http_post` / `net.http_get` insert into `net.http_request_queue` and return an id; there is no worker and no `net._http_response` row.
- **Ownership is simplified.** `postgres` is a member of `supabase_auth_admin` and `supabase_storage_admin` so migrations can add triggers, foreign keys and policies on `auth.users` and `storage.objects`. Supabase achieves this differently; a migration that changes the _structure_ of `auth` or `storage` tables could succeed here and fail live.
- **No Supabase-only extensions or settings:** `supautils`, `pg_graphql`, `pgsodium`, `pg_stat_statements`, `pgaudit`, realtime publications and the platform's role and parameter restrictions are absent. The `statement_timeout` of `anon` (3 s) and `authenticated` (8 s) is set as on Supabase.
- **Performance is not comparable.** The harness also switches off just-in-time compilation (`jit=off`): with a build that has it, one Finance import suite took 88 s instead of 3 s on 16. fsync is off and the tables are tiny; timings say nothing about the live database (use `EXPLAIN` on the live project for that, with the owner's permission).
