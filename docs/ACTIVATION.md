# Activation register

Every external dependency Taventra Hub has or may have, what it would take to switch it on, and where it stands today. **Nothing in this register is switched on by this document.** Every activation needs the owner's explicit approval; anything that costs money also needs an entry in `docs/BUDGET.md` first (CLAUDE.md: £100 total budget, all spend approved in writing).

_Created 08/12/2026 (agent A5, Integrations). Update it whenever an integration, channel or paid service changes state._

## How to read it

- **State** is one of: _implemented_ (built and working without the dependency, or already live), _disabled_ (built, switched off by configuration), _awaiting credentials_, _awaiting paid provider_, _awaiting partnership_, _not implemented_. Several can apply.
- **Mock providers are development stand-ins.** They return invented fixture data and never contact anyone. No mock is a live integration, and none may be presented to a customer as one.
- **Cost** is quoted only where the repository already documents it, with its evidence tag ([V] verified, [S]/[S-vendor]/[S-off] seen through search or a third party, [A] assumption). Anywhere else it says "unknown, check before activation".
- Vendor facts come from `docs/INTEGRATIONS_RESEARCH.md` (04/12 and 06/12/2026) and `docs/EMAIL_PROVIDERS.md` (04/12/2026). Almost none of them are [V]; re-check each on the vendor's own page before any decision.

## Summary

| # | Dependency | State | Credentials needed | Plan or subscription | Cost (repository evidence) |
| --- | --- | --- | --- | --- | --- |
| 1 | Integration framework (connections, sync runs, webhook intake, Connections settings screen, mock sync worker) | Implemented, disabled (worker not deployed) | Per connection, in Vault | None | £0 |
| 2 | AI provider (Anthropic API) | Implemented, disabled; awaiting credentials and paid provider | `ANTHROPIC_API_KEY` | Pay per use | Not estimated in the repository: unknown, check before activation |
| 3 | Email (application messages) | Preview implemented; real providers not implemented | Provider API key | Provider plan | Shortlist figures in EMAIL_PROVIDERS.md [S-off], none chosen |
| 4 | Email (Supabase Auth: sign-up, reset) | Supabase test sender only; awaiting paid or free provider | SMTP credentials | Provider plan | As row 3 |
| 5 | SMS | Preview implemented; not researched; not implemented | Provider credentials | Unknown | Unknown, check before activation |
| 6 | Hotel PMS: Guestline RezLynx | Implemented; live mode awaiting credentials | Site ID, Interface ID, operator code, password (per hotel) | Guestline interface for the hotel | Unknown (research found none) |
| 7 | Hotel PMS: Mews | Not implemented; mock only | Mews Connector API tokens | Mews certification for a listing | "Free to build against" [S-vendor]; Marketplace fees not found |
| 8 | EPOS (Square, SumUp POS, Epos Now, Zettle; later Lightspeed, Toast, Zonal, Tevalis) | Not implemented; mock only; partner-gated ones awaiting partnership | OAuth or per-venue API keys | Developer accounts; some venue add-ons | Square APIs free [S-vendor]; Epos Now venue add-on price unknown [S]; others unknown |
| 9 | Accounting: Xero (and later QuickBooks, Sage) | Xero: built and switched off, never tried against Xero itself (§9). Others not implemented | OAuth client per app, tenant consent per business | Xero Developer Platform tier | Starter free up to 5 connections; Core AUD 35/month [S-vendor] |
| 10 | Payroll files (BrightPay, Sage 50 Payroll, Moneysoft, IRIS) | Hours CSV export implemented; generic CSV exporter implemented; vendor formats not implemented | None | None | £0 [S-vendor/S] |
| 11 | Spa booking systems | Not researched; mock only; awaiting partnership | Unknown | Unknown | Unknown, check before activation |
| 12 | Restaurant reservation systems | Not researched; mock only; awaiting partnership | Unknown | Unknown | Unknown, check before activation |
| 13 | Monitoring (error tracking) | Not implemented (structured logs only) | Provider DSN or key | Provider plan | Sentry free tier listed, commercial terms unverified (BUDGET.md) |
| 14 | Supabase compute and plan | Free plan in use; awaiting paid provider | Owner's Supabase account | Supabase Pro and a compute size | Pro ~US$25/month (BUDGET.md, indicative); compute size unknown |
| 15 | Commercial hosting | Vercel Hobby (owner testing only); awaiting paid provider | Owner's Vercel account | Vercel Pro or a verified alternative | ~US$20/user/month (BUDGET.md, indicative) |
| 17 | HR partners (payroll, pension, job adverts, applicants, health cover) | Framework, files and practice companies implemented, disabled; every real company awaiting partnership | Per company, in Vault | Unknown | Unknown, check before activation |

## The configuration switches

Every switch is off by default. **The database switches are the real gate.** The webhook intake function `public.integration_webhook_intake` can be called by anyone through the Supabase API directly, without going through the app's route, so only the checks inside the database decide whether a delivery is stored. The app's deployment flags are a second layer.

**To stop all webhook intake at once:** set `private.app_settings` key `integrations_enabled` to anything other than `on`, or delete the row (absent means off). From the next call the intake answers `disabled` and stores nothing (suite T13). This is a database change, so on the remote project it needs the owner's approval like any other.

1. **Database switches** (checked first, inside `integration_webhook_intake`, migration `20261209400300`):
   - `private.app_settings` `integrations_enabled` = `on`: the platform kill switch above. Not set anywhere today.
   - `private.integration_providers.enabled` per provider (migration `20261209400100`): seeded `false` for every provider. Switching one on is a reviewed migration (or a future platform-admin action). While it is off a connection cannot be made active and the intake answers `disabled`.
   - `private.app_settings` `integrations_allow_mocks` = `on`: mock providers are refused (`disabled`) unless this is set. It must never be set on a database that holds real businesses.
2. **Business switch per connection** (`integration_connections.status`): a manager with `integrations.manage` saves settings (status _configured_) and switches it on (_active_) or off (_disabled_). Deliveries to a connection that is not _active_ or _error_ are rejected.
3. **Deployment flags** (server environment variables, `src/core/integrations/flags.ts`), a second layer in the app only:
   - `INTEGRATIONS_ENABLED=true` turns the app side on (webhook route, sync runner). Without it the webhook route answers 404 before calling the database. It does not stop a direct call to the database function.
   - `INTEGRATIONS_PROVIDERS=key1,key2` lists the providers the app will handle on this deployment.
   - `INTEGRATIONS_ALLOW_MOCKS=true` allows mock providers in a production build of the app. Mocks are otherwise allowed only in development and test builds.

Who manages which connection: a holder of `integrations.manage` manages every **business-wide** connection (no property) in their business, whatever their assignments, and a **property** connection only when they can reach that property (`locations.access_all` or an assignment there). This is deliberate and pinned by suite T14; give `integrations.manage` only to people trusted with the whole business's connections.

Email and SMS have their own setting: `NOTIFY_EMAIL_PROVIDER` and `NOTIFY_SMS_PROVIDER` (default `preview`; `off` disables; a real provider name selects an inert stub until that provider is built).

## Fault reports: accept them from the server alone (optional)

The app reports its own errors to `private.app_faults` (Taventra Console, **Faults**) without any set-up. Because the app has no secret database key, the function it calls, `public.record_app_fault`, can also be called by anyone who knows the project's public address. It accepts no text, keeps at most 100 faults a day and sends at most 5 notices a day, so the worst a stranger can do is add invented faults. To close it:

1. Make a random value of 32 or more characters and set it as `FAULT_REPORT_SECRET` in Vercel (Production), then redeploy.
2. Store its SHA-256 in the database: `insert into private.app_settings (key, value) values ('fault_report_sha256', '<64 hex characters>')`.

In that order: once the second step is done, reports without the value are dropped. Deleting the row opens it again. `GET /api/health` answers `ok` or `not ok` and needs nothing; an outside uptime check that calls it is the only way to hear about the whole site being down.

## Security requirements that apply to every integration

- Secrets (passwords, API keys, OAuth refresh tokens, webhook signing secrets) live only in Supabase Vault, written by `integration_set_credential` / `integration_rotate_webhook_secret` (two-step sign-in needed) and read only by the service-role claim `integration_claim_run`. They are never in `config`, the repository, logs, audit entries or the browser. `config` refuses, at any depth, keys that look like secrets and string values that look like one. Keys are compared with case and separators removed (so `X-API-KEY`, `access-key` and `accesskey` are the same) against secret, password, passwd, passphrase, pwd, token, apikey, privatekey, accesskey, credential, signature, authheader, authorization, cookie, jwt and bearer, and are split into words (camelCase and any separator) to catch a word `key`, `pass`, `auth` or `session` (so `clientKey` and `X-Auth` are refused but `passenger` and `monkey` are not). Values are refused when they start with an HTTP auth scheme (Bearer, Basic, Token, Digest, Negotiate, NTLM and others) followed by any whitespace, including non-breaking and zero-width spaces; when they carry user information in a URL with or without a scheme (`https://u:p@host`, `//u:p@host`, `u:p@host`); or when they look like a JWT. The rule errs on refusing (a value "Basic plan" is refused). It is a heuristic and defence in depth only. It runs in the app's settings server action (`saveIntegrationSettings`, through `checkConnectionSettings` / `configHasSecrets`, before the database is called) and again in SQL (`private.integration_config_ok`, migration `20261209400600`).
- The web app has no service-role client (CLAUDE.md). Sync work runs in a worker with the service role, outside the web app. **Mock providers:** the worker exists but is not deployed or scheduled (decision 08/12/2026, agent A5): `src/core/integrations/worker.ts`, entry point the Edge Function stub `supabase/functions/integrations-sync` (service key as bearer token; JWT verification on). Chosen over a Next.js route (would need a service-role client in the web app, which CLAUDE.md forbids) and over a pure SQL/pg_cron path (the runner and providers are TypeScript). Every queued sync run puts one `integration.sync.<provider>` job on `private.jobs` (trigger, migration `20261209410000`); the worker claims through `integration_claim_sync_jobs` → `private.claim_jobs` (5-minute lease, at most 5 jobs and 2 minutes per call, 3 job attempts), runs each run through the runner with the mock registry and the no-network transport, and completes or fails the job. It refuses, and leaves every job untouched, while `INTEGRATIONS_ENABLED` is not `true`, `integrations_enabled` or `integrations_allow_mocks` is not `on`, or no mock provider it may run is switched on (migration `20261209410100`, suite `integrations_sync_jobs_test.sql`). **Real providers** are never claimed by it: each needs its own reviewed worker before activation (sections 6–12). The stub has not been run under Deno (no Deno toolchain in the repository); check it with `supabase functions serve` before any deployment, since it imports files outside `supabase/functions`.
- Data minimisation: providers keep only what Taventra Hub needs (the RezLynx rule: counts only, never guest names, contacts or booking references). Webhook payloads are dropped once processed; deliveries (payloads included) are deleted after 30 days and finished sync runs after 90 days by `private.integration_purge()`, scheduled in pg_cron as `integrations-purge` daily at 04:47 UTC (migration `20261209400400`). The job only deletes old rows, so it is harmless while integrations are off.
- Stuck runs: `private.integration_sweep_runs()`, scheduled as `integrations-sweep` every 10 minutes, cancels queued runs more than 5 minutes past their due time ("not claimed in time") and fails running runs claimed more than 15 minutes ago (`timeout`, "worker did not finish"), marking an active connection as in error. A retry is blocked only by a run that can still be claimed or finished, so a stuck row never blocks retries for good. For the worker design: a worker still running after 15 minutes no longer blocks a retry, so two runs can overlap on one connection until the sweep fails the old one; the worker must stop at its own time limit well inside 15 minutes. The `integrations_enabled` switch stops webhook intake, the mock sync worker (`20261209410100`) and Sync now (`20261209410300`: refused with "Integrations are switched off", and no run queued any other way goes on the job queue). Queued `integration.sync.*` jobs whose run is closed, overdue or gone (connection deleted) are marked done by `integrations-sweep` (every provider) and by the worker's claim (its own kinds, only while every gate is open), and the daily `purge-jobs` deletes them after 14 days, so no sync job is left queued for good.
- Retry bound: exactly one provider call per run (`MAX_CALLS_PER_RUN` in `runner.ts`; a provider's or caller's `maxAttempts` cannot raise it), each failed run retried at most once (`retry_of` is unique, so repeated or concurrent `integration_retry_run` calls create one successor), and at most 5 runs per failure chain (attempt 1 plus up to 4 retries, `attempt < 5`). So at most **5 provider attempts per failure** (`MAX_RUN_ATTEMPTS`). Auth, config and validation failures are never retried. A manager's "Sync now" starts a new chain and is limited to once a minute per connection.
- Webhooks (signing scheme v2): per-connection HMAC-SHA256, hex, sent as `sha256=<hex>`, over

  ```
  <unix timestamp>\n<delivery id>\n<event type, or empty>\n<raw body>
  ```

  (`\n` is a newline). Delivery ids must match `^[A-Za-z0-9_-]{1,128}$` (no dots or newlines) and event types `^[A-Za-z0-9._:-]{1,80}$`, so every field boundary is fixed and the event type is covered by the signature. Five-minute window; one stored copy per delivery id; bodies up to 256 KB and JSON only (`src/core/integrations/signature.ts`, migration `20261209400300`). A vendor that signs differently needs its own verifier in a reviewed migration.
- Webhook answers: `stored` (202), `duplicate` (200), `disabled` (404), `bad_request` (400), `stale` (401) and `rejected` (401). Unknown connection, wrong provider, inactive connection, no signing secret and a bad signature all give the same `rejected`, so a caller cannot probe which connections exist. The precise reason goes only to the database server log (connection id and reason; never a secret, signature or body).
- Each new vendor that receives or sends personal data is a sub-processor: update `docs/COMPLIANCE_CHECKLIST.md`, the DPA and the sub-processor list before a live connection.
- Outbound hosts are fixed allow-lists in code and SQL (the `pms_endpoints` pattern), never free text entered by a business.

---

## 1. Integration framework

- **What it is:** connections, sync runs (history and counts), external references (no duplicate imports), webhook intake, provider registry, retry with back-off, error reporting. Migrations `20261209400000`–`20261209400600`; code in `src/core/integrations/`; route `POST /api/integrations/webhooks/[provider]/[connectionId]`.
- **Credentials:** per connection, stored in Vault (see above).
- **Plan / cost:** none; £0.
- **Configuration steps:** apply the seven migrations `20261209400000`–`20261209400600` **together, in one go**, with `20261209410000`–`20261209410300` (job queue `20261209100000` first; the settings screen needs `410200` as soon as `400000` gives anyone `integrations.manage`) (owner approval: a remote migration is an external change). Do not apply `400000`–`400200` on their own first: `400300` adds the stricter delivery-id constraint as validated, and it fails if deliveries with old-format ids (dots, colons) were stored in between; clear the pre-activation items below; set `integrations_enabled` to `on` in `private.app_settings`; switch the provider on in `private.integration_providers`; set the deployment flags; a manager saves and activates a connection.
- **Activation:** only together with a real provider (sections 6–12). **Settings screen:** Settings → Integrations → Connections (integrations.manage holders) lists every provider with honest labels ("Not available yet", "Disabled", "Mock (test only)", "Awaiting credentials"; a switched-on mock reads "On (test data only)", never live), and lets a manager add a connection to an available mock, change its non-secret settings, pause or switch it on, ask for a sync, store a credential and remove it (the last two need two-step sign-in). No real provider can be added there yet. **Mock worker, to try it on a development database only:** deploy `integrations-sync` (owner), set its secrets `INTEGRATIONS_ENABLED=true`, `INTEGRATIONS_PROVIDERS=mock_pms` (for example) and `INTEGRATIONS_ALLOW_MOCKS=true`, set `integrations_enabled` and `integrations_allow_mocks` to `on` and switch the mock on in `private.integration_providers`, then call the function with the service key, or schedule it **every minute** with pg_cron + pg_net, as the PMS queue does (not done; needs owner approval). It must run at least every minute or two: a run can be claimed only for 5 minutes after it is due, so a slower schedule makes most syncs miss their window (they are cancelled by the sweep and their jobs retired, not left behind). Never set `integrations_allow_mocks` on a database with real businesses.
- **Pre-activation items (from the 08/12/2026 review; not done, must be done before any real provider is switched on):**
  - **M4 Rate limiting, timing and log growth.** The webhook route and the anonymous database function have no rate limit. Each call does a little work (a lookup, a Vault read and an HMAC) and a bad call stores nothing, but a flood still costs database time. Two related effects: the answer is the same `rejected` for every connection failure, but only an active connection with a signing secret reaches the Vault read and HMAC, so response **timing** can still tell such a connection apart from an unknown one; and every rejected call writes one line to the database **log**, so anonymous callers can grow the log without limit. Add a limit at the edge (hosting firewall or a gateway, per IP and per connection) before activation, and consider sampling or capping the rejection log line; the choice and any cost need the owner's approval.
  - **M7 Secret rotation has no grace period.** `integration_rotate_webhook_secret` replaces the signing secret at once, so deliveries the vendor signed with the old secret are rejected until the vendor has the new one. Agree a rotation window with each vendor, or add an overlap (accept the previous secret for a short time) in a reviewed migration.
  - **M8 Vault update and delete not proven on Supabase.** The local harness stands in for Vault; `vault.update_secret` and deleting rows from `vault.secrets` (used by rotation and by connection delete) have not been run on a real Supabase project. Run `integrations_framework_test.sql` on a development branch or the test project, with the owner's approval, before activation.
- **Verification:** `supabase/tests/integrations_framework_test.sql` (18/18) and `integrations_sync_jobs_test.sql` (13/13, 09/12/2026) on the local Postgres 16 harness, 08/12/2026; `catalogue_test.sql`, `table_grants_test.sql`; Vitest suites under `src/core/integrations/` (including `worker.test.ts`, `labels.test.ts`) and `src/components/integrations/`.
- **Deactivation / fallback:** set `integrations_enabled` to `off` in `private.app_settings` (intake stops at once, nothing stored); set the provider's `enabled` to `false`; unset `INTEGRATIONS_ENABLED` (the route answers 404 too); a manager can set a connection to _disabled_ or delete it with a two-step sign-in (its Vault secrets go with it).
- **State:** implemented, disabled. Mock sync worker implemented, not deployed or scheduled. Not applied to any remote database.

## 2. AI provider (Anthropic API)

- **Credentials:** `ANTHROPIC_API_KEY`, server-side only (Vercel environment variable, never committed).
- **Plan / cost:** pay per use by tokens; not estimated in the repository (BUDGET.md): unknown, check before activation.
- **Configuration steps:** LAUNCH_REMINDERS §2: approve a monthly AI budget and record it in BUDGET.md; open an Anthropic API account with a spend limit; accept its commercial terms and DPA and add Anthropic as a sub-processor (COMPLIANCE 12.2); add the key in Vercel; re-check models and prices in `src/modules/assistant/live.ts`.
- **Security:** the key never reaches the browser; health and HR/pay data are never sent to a model (Master Assessment §11); the in-app monthly limit caps use per business.
- **Activation:** a business manager chooses AI answers in Assistant → Settings once the key is present.
- **Verification:** ask a question in a test business with the monthly limit set low; check the answer is logged with its sources.
- **Deactivation / fallback:** remove the key or switch the business back to practice answers; the Assistant keeps working in practice mode at £0.
- **State:** implemented, disabled; awaiting credentials and a paid provider. (The AI Core work by agent A3 may change the wiring; this row follows it.)

## 3. Email for application messages

- **What it is:** `src/core/notify-channels/` renders templates (`notifyChannels.templates` in the en-GB messages file) and hands them to the configured provider. Only the **development preview** works: it writes a redacted line (masked address, template, length) to the server log and keeps recent messages in memory. Nothing is sent.
- **Candidates:** the pilot shortlist in EMAIL_PROVIDERS.md §1 [S-off, not verified]: Brevo free plan (300 emails/day), Scaleway Transactional Email (300/month free, then €0.25 per 1,000), Resend free plan (3,000/month, 100/day; customer data stored in the US). They are listed as inert stubs (`brevo`, `scaleway_tem`, `resend`). None is chosen.
- **Credentials:** the chosen provider's HTTP API key, as a server environment variable or Supabase secret; never committed.
- **Plan / cost:** as above [S-off]; re-check on the provider's page before approval.
- **Configuration steps:** owner chooses a provider and approves any cost; accept its terms and DPA, add it as a sub-processor; verify a sending domain (SPF, DKIM, DMARC) on the company domain (needs the domain, LAUNCH_REMINDERS §2); build the provider adapter in `channels.ts` (it is a stub today); set `NOTIFY_EMAIL_PROVIDER`.
- **Security:** send through the provider's HTTP API (Supabase Edge Functions cannot use ports 25 or 587 [S-off]); no personal data in subjects beyond what the message needs; unsubscribe and lawful-basis wording reviewed for anything that is not a service message.
- **Activation:** set `NOTIFY_EMAIL_PROVIDER=<provider>` after the adapter is built and reviewed.
- **Verification:** send each template to a test inbox; check headers authenticate (SPF/DKIM pass) and the preview log line no longer appears.
- **Deactivation / fallback:** `NOTIFY_EMAIL_PROVIDER=preview` (or `off`); in-app and push notifications are unaffected.
- **State:** preview implemented; real providers not implemented; awaiting a provider decision (and a paid plan if the volume needs one).

## 4. Email for Supabase Auth (sign-up, invitation, password reset)

- **Credentials:** SMTP host, user and password of the chosen provider, entered in the Supabase dashboard (Authentication → SMTP settings). Claude has no tool for this setting.
- **Plan / cost:** as section 3. Supabase custom SMTP starts at 30 messages an hour [S-off].
- **Configuration steps:** LAUNCH_REMINDERS §1–2: choose the provider, set SMTP in Supabase, replace "F&B Hub" in every Auth email template.
- **Verification:** sign up and reset a password with a test address; check the sender name and template text.
- **Deactivation / fallback:** remove custom SMTP; Supabase's built-in sender (testing only, team members only) takes over.
- **State:** Supabase test sender only; awaiting a provider.

## 5. SMS

- **What it is:** the same channel abstraction as email, preview only. Recipients must be UK mobiles in `+447…` form; messages are capped at 612 characters.
- **Candidates:** none. No SMS provider has been researched in the repository; the stub is `sms_unselected`.
- **Credentials / plan / cost:** unknown, check before activation.
- **Configuration steps:** research providers (UK sender ID rules, cost per message, data location, DPA); owner decision and budget approval; build the adapter; set `NOTIFY_SMS_PROVIDER`.
- **Security:** consent and purpose for staff mobile numbers (COMPLIANCE_CHECKLIST); no sensitive data in SMS text.
- **Verification:** send each template to a test phone.
- **Deactivation / fallback:** `NOTIFY_SMS_PROVIDER=preview` or `off`; push notifications remain.
- **State:** preview implemented; not researched; not implemented.

## 6. Hotel PMS: Guestline RezLynx

- **What it is:** the existing Hotel PMS module (`pms`): `pms_connections`, `pms_daily_figures`, the `pms-sync` Edge Function and the shared client in `supabase/functions/_shared/rezlynx/`. Counts only (arrivals, departures, in house, occupancy) for today and the next 13 days. Practice mode works with no Guestline contact. It is also registered in the framework as provider `rezlynx` through an adapter (`src/core/integrations/providers/rezlynx.ts`) that calls the same client unchanged; that registration is switched off, and the live path is still the `pms_*` one.
- **Credentials:** per hotel: Site ID, Interface ID, operator code and password, "supplied by your Guestline representative" [V, developers.guestline.com, 06/12/2026]. The password is encrypted under the Vault secret `pms_credential_key` and needs a two-step sign-in to set.
- **Plan / cost:** Guestline fees unknown (research found none); the hotel's own Guestline subscription.
- **Configuration steps:** LAUNCH_REMINDERS §3: the hotel or owner asks Guestline for an interface and test credentials and the questions listed there (endpoint, rate limits, subscription-key header, largest `Limit`). A new endpoint changes `private.pms_endpoints` (migration), `ENDPOINT_KEYS` in `src/modules/pms/schemas.ts` and `ALLOWED_HOST` in `run.ts`, then `pms-sync` is redeployed by the owner. `functions_base_url` must be set in `private.app_settings` for the hourly queue to call the function.
- **Security:** counts only; the password is decrypted only in `pms_claim_job`; logs hold the job id, outcome and counts; DPA and sub-processor wording updated before a live hotel connects (COMPLIANCE 13.2).
- **Activation:** a manager with `pms.manage` enters the details, sets the password with two-step sign-in and switches the connection from practice to live.
- **Verification:** Sync now, then check the figures and the sync result on the connection card; `pms_test.sql` and `pms_sync_test.sql` pass.
- **Deactivation / fallback:** switch back to practice mode or disconnect (removes credentials and future figures; past figures stay). The hourly sync skips disabled connections.
- **State:** implemented; live mode awaiting credentials (unproven until a hotel's credentials have worked).

## 7. Hotel PMS: Mews

- **Evidence:** open Connector API documentation and a demo environment; "open and free to build against"; certification (48 hours on the demo environment, review, two-week pilot) for a Marketplace listing; a private integration is also possible. Fees sit in the Marketplace "Integration Specific Terms", not found [S-vendor, INTEGRATIONS_RESEARCH §4].
- **Credentials:** Mews Connector API tokens per property (format to confirm from Mews docs before building).
- **Plan / cost:** unknown beyond the above; check the Marketplace terms before activation.
- **Configuration steps:** owner obtains demo access; build a `mews` provider on the framework contract (pull and, if Mews offers it, webhooks); seed it in `private.integration_providers` (off); certification if listing is wanted.
- **Security / verification / fallback:** as the framework (section 1); verify against the demo environment only until a hotel consents.
- **State:** not implemented; the `mock_pms` provider stands in for development.

## 8. EPOS (tills)

- **Candidates and evidence** (INTEGRATIONS_RESEARCH §1 and shortlist): Square (free self-serve APIs, OAuth, no partner approval for own customers [S-vendor]); SumUp POS (API open to all its stores, per-customer credentials, webhooks for new sales [S-vendor]); Epos Now (self-serve developer sign-up; the venue may need a paid "API module" add-on, price not published [S]); Zettle (self-serve, OAuth; fees not found [S-vendor]). Partner-gated: Lightspeed, Toast, Zonal, Tevalis (unpublished terms) [S/S-vendor].
- **Credentials:** OAuth client and per-venue consent (Square, Zettle) or per-venue API keys (SumUp POS, Epos Now), stored in Vault per connection.
- **Plan / cost:** Square APIs free to developers [S-vendor]; Epos Now venue add-on unknown; others unknown, check before activation.
- **Configuration steps:** pick the vendor by pilot venue; developer account (owner); read the developer terms; build the provider (sales per hour for labour %, items sold for stock) and seed it switched off; register the webhook URL and signing secret where the vendor supports it.
- **Security:** sales totals and item counts only; no card data or customer details.
- **Verification:** sandbox data through a test connection; compare totals with the till's own report.
- **Deactivation / fallback:** switch the connection off; CSV sales upload remains the fallback [A, INTEGRATIONS_RESEARCH §c].
- **State:** not implemented; `mock_epos` stands in; partner-gated vendors awaiting partnership.

## 9. Accounting: Xero (later QuickBooks, Sage)

- **Evidence:** Xero OAuth 2.0, tiered plans since 02/03/2026: Starter free up to 5 connections, Core AUD 35/month for 50 connections, App Partner certification from Plus upwards [S-vendor]. QuickBooks needs Intuit's App Assessment even for private use [S-vendor]. Sage Accounting API described as free [S-vendor].
- **Credentials:** an OAuth app (client id and secret, owner's developer account) and each business's consent; refresh tokens in Vault.
- **Plan / cost:** as above; Xero Developer Platform Commercial Terms not read: check before activation.
- **Configuration steps:** free developer account and demo company (owner); the list below. Payroll is not part of it.
- **Security:** accounts, suppliers, amounts and photos of bills; balances without bank account numbers. A photo can show a supplier's bank details. SECURITY.md §1bh.
- **Verification:** demo company round trip.
- **Deactivation / fallback:** see the undo of each step; accounts from a spreadsheet keep working.
- **State (02/01/2027):** written and tested with a practice Xero (`mock_xero`), **not live**, and not tried with Xero itself. Plan: `docs/superpowers/plans/2026-12-31-finance-part-5-xero.md`.

### Going live, in this order

Each step waits for the owner's approval and for the check of the one before. Nothing is offered to a business before step 5, and no real business connects before step 8.

| # | Step | Check | Undo |
|---|---|---|---|
| 1 | Apply the migrations one at a time: `20270211100010_fin_links`, `…100020_fin_link_reads`, `…100025_fin_link_asked`, `…100030_fin_link_cash`, `…100040_fin_link_sends`, `…100050_demo_finance_xero`, and any later one of Part 5. All switches stay off | `catalogue_test`, `table_grants_test`, `cron_spread_test`, `clean_ups_listed_test`; the security advisors | The files `docs/rollback/2027-02-11-*.sql`, the last migration first. They delete what was connected, read and sent |
| 2 | Put the app live (the usual push). "Connect to Xero" says that it is not available yet | Finance opens as before; Settings → Xero says so | Push the earlier version |
| 3 | Put the function live with the platform's JWT check **off**: `supabase functions deploy fin-accounts --no-verify-jwt`. The database calls it without a token; for everything else the function checks the session itself. Try its bundle with `supabase functions serve` first: it has run under Deno 2.9.10 with the practice Xero, never on Supabase | A call without a session is refused; a call with a made-up job id does nothing | `supabase functions delete fin-accounts` |
| 4 | The practice, for demos only: `enabled` for `mock_xero` in `private.integration_providers`, then `integrations_allow_mocks` and `integrations_enabled` to `on` in `private.app_settings`. The last two switch on every other practice system that is enabled too, so look at that list first | In a demo of the owner's own: connect, read, use a month, send a bill | `enabled` of `mock_xero` to false; then the two settings as they were |
| 5 | The reading at night: `select cron.schedule('fin-accounts-night', '49 0-4 * * *', 'select private.fin_link_night()');` (UTC, always after midnight in London; no other job uses minute 49). 20 companies an hour, once a night each, three tries at most | `cron_spread_test`; the next morning "Last read" on the card | `select cron.unschedule('fin-accounts-night');` |
| 6 | Sending bills: `select cron.schedule('fin-accounts-send', '0,15,30,40,50 * * * *', 'select private.fin_send_round();');`. Without it bills go only when a person presses "Send to Xero" | `cron_spread_test`; an approved bill of that demo becomes a draft | `select cron.unschedule('fin-accounts-send');`. Each business can also choose "Don't send" |
| 7 | **The trial** with Xero's own demo company (Task 10). The owner makes a free developer account, reads Xero's terms, and in Xero's developer site sets the return address `https://<the app>/api/finance/accounts/return`. The owner saves the function's secrets `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET` and `SITE_URL` (`https://<the app>`) in Supabase, never in chat or code. Then `enabled` for `xero` in `private.integration_providers` | The list below | `enabled` of `xero` to false; delete the three secrets; in Xero's developer site, delete the app's secret |
| 8 | A first real business, after everything under "Before a real business" below | One month compared with Xero's own report, account by account | The business disconnects; or `enabled` of `xero` to false for all |
| 9 | If the owner wants the practice Xero in the shared example: rebuild Oakmere with the practice on (step 4). It has no Xero part when it is off | Settings → Xero of the example; one month to check, five bills | Rebuild it with the practice off |

**To stop everything at once:** `integrations_enabled` to `off` in `private.app_settings`. Nothing is asked of Xero from that moment, people can still disconnect, and the figures in use stay. It stops every other connection as well; `enabled` of `xero` to false stops only Xero.

**Never run these suites live** (they move the mark of the shared demo, turn switches on or build a demo): every `fin_link*_test.sql`, `demo_finance_xero_test.sql`, `fin_example_xero_test.sql` and `showcase_demo_test.sql`.

Nobody needs a key for the schedules, and nothing for them is in Vault: each company that is due gets a job with an id of its own, which works once and for 5 minutes. They are not in a migration, because nothing may call out before the function is live. Connections that were made before sending was switched on have to sign in again, because adding bills is a permission of its own.

### What the trial has to show

A bill with VAT at 20%, one without, one in two parts, a credit note and a photo; a time-out on purpose; a payment, part of one and its removal; a voided draft and a voided bill that was approved; "Open in Xero" from a bill; disconnecting from each side. Three months compared with Xero's own report. Not known from Xero's documentation: whether a new payment or file changes the date by which changed bills are asked for, whether a draft without a due date is taken, whether credit notes can be asked for by their ids in `where` (documented for invoices only; **without it no sent credit note is read**), and what the bank summary looks like. Until the trial has passed, `/integrations` says "In development".

### Before a real business

1. Hosting that allows commercial use (§15) and the bigger database plan (§14).
2. Xero's terms read in full: commercial use of the free level, how long data may be kept after a disconnect, who is responsible for it, AI, the 24-hour notice of an incident, and whether somebody without a registered company can accept them.
3. An accountant confirms: figures split by property, the wording of the bank balance, VAT differences of up to 10p, credit notes.
4. A solicitor confirms the privacy wording ([draft](legal/xero-wording-draft.md)), and that showing a balance from the accounts is outside the rules on bank data. The public legal pages change only after that.
5. Xero's limits: 5 connected organisations are free, then 35 Australian dollars a month [S]: read the price on Xero's page and record it in BUDGET.md first. 1,000 calls a day for each organisation.
6. The incident plan names Xero (SECURITY.md §1bh).

## 10. Payroll files

- **What exists:** the HR & Pay payroll export (`/app/[orgSlug]/staff/pay/export`, approved hours and estimated gross per person, logged in the export audit) and, in Core, the payroll exporter interface with a generic CSV (`src/core/integrations/payroll/exporters.ts`; not yet wired to a route).
- **Evidence:** BrightPay, Sage 50 Payroll, Moneysoft and IRIS import hours from files, with no API, partner or fee [S-vendor/S, INTEGRATIONS_RESEARCH §3 and §6].
- **Why no vendor exporter yet:** the repository does not hold their exact column layouts or sample files, so a vendor format would be invented. Each needs a sample import file from the product (owner's trial or a customer) before it is built and marked `vendorFormat: true`.
- **Credentials / plan / cost:** none; £0.
- **Security:** pay data needs `pay.manage` and an `aal2` session; exports are logged; files carry no bank or National Insurance details.
- **Verification:** import the file into each product's trial and check the mapping.
- **Deactivation / fallback:** the generic CSV with the product's column mapping.
- **State:** hours export implemented; generic CSV exporter implemented (not wired); vendor formats not implemented.

## 11. Spa booking systems

- **Evidence:** not researched (Master Assessment §10). Partnerships likely [A].
- **Credentials / plan / cost:** unknown, check before activation.
- **Security:** appointment slots, durations, treatment codes and status only; never health or consultation data, which belongs in the protected spa store (owner decision D-P4).
- **State:** not implemented; `mock_spa_booking` stands in; awaiting research and partnership.

## 12. Restaurant reservation systems

- **Evidence:** not researched (Master Assessment §10). Partnerships likely [A].
- **Credentials / plan / cost:** unknown, check before activation.
- **Security:** date, time, party size and status; guest names or contact details only if a feature needs them and the DPA covers it.
- **State:** not implemented; `mock_reservations` stands in; awaiting research and partnership.

## 13. Monitoring (error tracking)

- **Evidence:** BUDGET.md lists Sentry's free tier with commercial terms to verify; no provider chosen.
- **Credentials:** provider DSN or key as a server environment variable.
- **Plan / cost:** Sentry free tier (terms unverified); others unknown.
- **Configuration steps:** the structured logging by agent A6 (`src/lib/log/`) comes first; choose a provider; scrub personal data before sending; add it as a sub-processor.
- **State:** not implemented. Integration code writes one structured log line per outcome (ids, codes, counts only) ready for it.

## 14. Supabase compute and plan

- **Evidence:** Free plan in use; Pro (~US$25/month, indicative) recommended before real customer data for backups and no pausing (BUDGET.md); the 05/12/2026 slowdown points at shared CPU on small compute [S/A] (LAUNCH_REMINDERS §2).
- **Configuration steps:** owner approval and BUDGET.md entry; upgrade in the Supabase dashboard; choose a compute size from the CPU graph; enable leaked-password protection (Pro).
- **Verification:** page timings and the CPU graph after a normal day.
- **Deactivation / fallback:** none for live data; stay on Free for owner testing only.
- **State:** awaiting paid provider.

## 15. Commercial hosting

- **Evidence:** Vercel Hobby is personal and non-commercial only and its DPA covers Pro and Enterprise only (LAUNCH_REMINDERS §2); Vercel Pro ~US$20/user/month (BUDGET.md, indicative); free alternatives need their commercial terms verified.
- **Configuration steps:** owner approval ("pay at launch", 05/12/2026); upgrade or move; check `lhr1`; set the server environment variables listed in this register.
- **State:** awaiting paid provider; Vercel Hobby used for owner testing only.

## 16. Regulatory monitoring (R2)
- **What it is:** the `reg-monitor` Edge Function and the 30-minute `reg-monitor` cron queue (`supabase/functions/reg-monitor`, shared code in `supabase/functions/_shared/regulatory/`). Free: public official feeds only, no API keys, no AI.
- **Switch on:** apply migrations 003500 to 003700; deploy `reg-monitor` with JWT verification off; in Console → Regulatory run **Test now** on each source and switch on the ones that pass; approve Library candidates; then set `private.app_settings.reg_monitor_enabled` to `on`. `functions_base_url` must be set for the queue to call the function.
- **Live status (11/12/2026):** migrations 003500–003700 applied; all eleven sources switched on by the owner; `reg-monitor` deployed (version 2, JWT verification off; version 1 had lost the non-breaking space in the text tidy-up and was replaced the same day, before any fetch). A call with an unknown job ID answers `{"skipped":true}`. **Test now** run on all eleven the same day (from SQL, one job per host at a time): all eleven pass (30 relevant entries, 31 versions, awaiting verification); legislation.gov.uk UK SIs timed out once on its slow feed (about 9 s from here) and passed on retry; Welsh SIs had nothing relevant, so it stays "not checked" by design. The owner had all 33 Library candidates approved the same day (applied from SQL, actor null, note "Approved by the owner 11/12/2026"; 33 Library items, each logged as `library_added`) and the kill switch set to `on` at 16:49 UTC; the 30-minute queue then reads each new Library document, a few per run. The first 34 versions were decided the same day on the owner's instruction (applied from SQL, the owner recorded as verifier, each with a note): 15 verified (the three Library documents read so far and twelve relevant feed items; Tips regulations' nations corrected to England, Wales and Scotland [V], Employment Rights Act commencement No. 7 likewise [A], the DBT Make Work Pay paper's category corrected to employment), 18 rejected as not duties for hospitality businesses, and the Environmental Permitting (England) amendment left in the Console queue for the owner. First two scheduled runs watched: 17:00 UTC (117 ms) and 17:30 UTC (145 ms), both succeeded, each queued three Library document reads (one per host), all six stored a version; no cron failures or open jobs. The remaining 27 Library documents are read at about three per run. `reg-monitor` version 3 deployed the same day with the keyword-rule fix (the regulator's own name no longer counts as a food standards topic; everyday "tips" no longer counts as employment); deployed files checked against the repository, and an unknown job ID still answers `{"skipped":true}`. Migration `20261213003800_reg_not_relevant` applied the same day (rejected feed items now "Not relevant", off businesses' cards) and `reg-monitor` version 4 deployed with the stricter feed filter (title keyword, or summary keyword for GOV.UK guidance only); files checked against the repository and the unknown-job check still answers `{"skipped":true}`. Later the same day, on the owner's instruction (through `reg_admin_verify` as the owner): the Environmental Permitting (Amendment) (England) Regulations 2026 verified as England only (extends to England and Wales, but amends the waste exemptions only for England [V], reg 1(5), regs 4–5), in force from 06/01/2027; Northern Ireland removed from the DBT Make Work Pay paper (employment law is devolved there [A]), and its areas set to People and department to Management (left over from its earlier consumer category). The Console queue is empty.
- **Library check (12/12/2026):** on the owner's instruction, the 39 Library documents awaiting verification were verified through `reg_admin_verify` as the owner (each with a note), after a title, extent and nations check against legislation.gov.uk data and the GOV.UK Content API. Corrections: Health Act 2006 and SI 2006/3368 to England; RIDDOR 2013 to England, Wales and Scotland; Terrorism (Protection of Premises) Act 2025 category to other [A]. Price Marking (Food and Drink Services) Order 2003 kept as England, Wales and Scotland [A]. Library now 64 verified, 10 never read ("too large", 2.2–6.6 MB): fixed by an 8 MB cap for legislation.gov.uk documents. `reg-monitor` version 6 deployed the same day on the owner's approval (JWT verification off); deployed files checked byte for byte against the repository (sections.ts differs only by a literal non-breaking space for `\u00a0`, as in version 5), and an unknown job ID still answers `{"skipped":true}`. The ten Acts' `doc_checked_at` was cleared so the queue reads them one per run.
- **Switch off:** set `reg_monitor_enabled` to anything other than `on` (or delete the row); scheduled checks stop at the next run. Single sources are switched off in the Console. Nothing already stored is removed.
- **Explanations (R3, built 11/12/2026, migration 003900 applied to live 11/12/2026; budget £0, so live AI is off):** Console → Regulatory → Explanations, "Analyse waiting versions". Practice mode is free and needs nothing. Live AI needs, in order: owner approval of a monthly amount recorded in BUDGET.md; the AI Core live switches (§ AI Core: provider key, live flag, `AI_CORE_RUN_SECRET`, kill switch off); then `private.app_settings.reg_ai_monthly_budget_pence` set to that amount in pence. Each press explains up to 3 versions live; the database refuses a record that would go over the month's budget.
- **Sources:** `docs/regulatory/sources.md` (what each is, why, test-fetch results); Library candidates in `docs/regulatory/library/`.

## 17. HR partners: payroll, pension, job adverts, applicants, health cover

- **What exists:** one common layout ([HR_PARTNER_FORMAT.md](integrations/HR_PARTNER_FORMAT.md)), files both ways, allowed details chosen one by one, a queue with retries, a box for what comes in, and five practice companies (`mock_*`) with made-up people. Page: Settings → Integrations → HR connections.
- **State:** nothing real. No company was chosen, contacted or tested. Files work without any of the switches. Practice needs `integrations_enabled` and `integrations_allow_mocks`, and the practice provider switched on.
- **Credentials / plan / cost:** unknown, check before activation.
- **Before any real company, in this order:**
  1. The owner approves the company and any cost (`docs/BUDGET.md`).
  2. A signed data processing agreement, a place in the sub-processor list, a privacy notice that names the kind of company, and a DPIA for payroll, pension and health cover. A solicitor checks them.
  3. A security review of the company and of its provider code.
  4. A provider in `src/core/integrations/providers` that maps the common layout to the company's own names. It must send each line's key, and the company must treat a repeated key as the same line: after a time-out the line is sent again. If the company can't do that, a line can arrive twice, so don't connect it.
  5. The provider puts the site address before `link`: the database keeps only the path.
  6. A trial with made-up people on the company's own test system. For payroll, a payroll professional checks that a file loads and that the sums agree.
  7. A row in `private.integration_providers` with `is_mock = false` and `enabled = false`, by a new migration. Then the owner switches it on.
- **Verification:** suites `hr_partners_test`, `hr_partner_send_test`, `integrations_framework_test`, `integrations_sync_jobs_test`; then one business, one small batch, and compare the counts.
- **Deactivation:** set the provider's `enabled` to false (all businesses), or Disconnect on the page (one business). Waiting lines are cancelled and the credential is deleted. What the company already holds is theirs to delete: the business must ask them.
- **Fallback:** the same data as a file.
