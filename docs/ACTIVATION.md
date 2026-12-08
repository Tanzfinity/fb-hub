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
| 1 | Integration framework (connections, sync runs, webhook intake) | Implemented, disabled | Per connection, in Vault | None | £0 |
| 2 | AI provider (Anthropic API) | Implemented, disabled; awaiting credentials and paid provider | `ANTHROPIC_API_KEY` | Pay per use | Not estimated in the repository: unknown, check before activation |
| 3 | Email (application messages) | Preview implemented; real providers not implemented | Provider API key | Provider plan | Shortlist figures in EMAIL_PROVIDERS.md [S-off], none chosen |
| 4 | Email (Supabase Auth: sign-up, reset) | Supabase test sender only; awaiting paid or free provider | SMTP credentials | Provider plan | As row 3 |
| 5 | SMS | Preview implemented; not researched; not implemented | Provider credentials | Unknown | Unknown, check before activation |
| 6 | Hotel PMS: Guestline RezLynx | Implemented; live mode awaiting credentials | Site ID, Interface ID, operator code, password (per hotel) | Guestline interface for the hotel | Unknown (research found none) |
| 7 | Hotel PMS: Mews | Not implemented; mock only | Mews Connector API tokens | Mews certification for a listing | "Free to build against" [S-vendor]; Marketplace fees not found |
| 8 | EPOS (Square, SumUp POS, Epos Now, Zettle; later Lightspeed, Toast, Zonal, Tevalis) | Not implemented; mock only; partner-gated ones awaiting partnership | OAuth or per-venue API keys | Developer accounts; some venue add-ons | Square APIs free [S-vendor]; Epos Now venue add-on price unknown [S]; others unknown |
| 9 | Accounting: Xero (and later QuickBooks, Sage) | Not implemented; mock only | OAuth client per app, tenant consent per business | Xero Developer Platform tier | Starter free up to 5 connections; Core AUD 35/month [S-vendor] |
| 10 | Payroll files (BrightPay, Sage 50 Payroll, Moneysoft, IRIS) | Hours CSV export implemented; generic CSV exporter implemented; vendor formats not implemented | None | None | £0 [S-vendor/S] |
| 11 | Spa booking systems | Not researched; mock only; awaiting partnership | Unknown | Unknown | Unknown, check before activation |
| 12 | Restaurant reservation systems | Not researched; mock only; awaiting partnership | Unknown | Unknown | Unknown, check before activation |
| 13 | Monitoring (error tracking) | Not implemented (structured logs only) | Provider DSN or key | Provider plan | Sentry free tier listed, commercial terms unverified (BUDGET.md) |
| 14 | Supabase compute and plan | Free plan in use; awaiting paid provider | Owner's Supabase account | Supabase Pro and a compute size | Pro ~US$25/month (BUDGET.md, indicative); compute size unknown |
| 15 | Commercial hosting | Vercel Hobby (owner testing only); awaiting paid provider | Owner's Vercel account | Vercel Pro or a verified alternative | ~US$20/user/month (BUDGET.md, indicative) |

## The configuration switches

Integrations have three independent switches. All three must be on for anything to happen, and each is off by default.

1. **Deployment flags** (server environment variables, `src/core/integrations/flags.ts`):
   - `INTEGRATIONS_ENABLED=true` turns the framework on (webhook intake, sync runner). Without it the webhook route answers 404.
   - `INTEGRATIONS_PROVIDERS=key1,key2` lists the providers allowed on this deployment.
   - `INTEGRATIONS_ALLOW_MOCKS=true` allows mock providers in a production build. Mocks are otherwise allowed only in development and test builds.
2. **Platform switch per provider** (`private.integration_providers.enabled`, migration `20261209400100`): seeded `false` for every provider. Switching one on is a reviewed migration (or a future platform-admin action). A connection cannot be made active, and the webhook intake refuses deliveries, while it is off.
3. **Business switch per connection** (`integration_connections.status`): a manager with `integrations.manage` saves settings (status _configured_) and switches it on (_active_) or off (_disabled_).

Email and SMS have their own setting: `NOTIFY_EMAIL_PROVIDER` and `NOTIFY_SMS_PROVIDER` (default `preview`; `off` disables; a real provider name selects an inert stub until that provider is built).

## Security requirements that apply to every integration

- Secrets (passwords, API keys, OAuth refresh tokens, webhook signing secrets) live only in Supabase Vault, written by `integration_set_credential` / `integration_rotate_webhook_secret` (two-step sign-in needed) and read only by the service-role claim `integration_claim_run`. They are never in `config`, the repository, logs, audit entries or the browser. `config` refuses keys that look like secrets.
- The web app has no service-role client (CLAUDE.md). Sync work runs in a worker with the service role (an Edge Function, as `pms-sync` does). That worker does not exist yet for the general framework: building and deploying it is part of activating any provider other than RezLynx.
- Data minimisation: providers keep only what Taventra Hub needs (the RezLynx rule: counts only, never guest names, contacts or booking references). Webhook payloads are dropped once processed; deliveries are deleted after 30 days and sync runs after 90 days by `private.integration_purge()` (not scheduled yet).
- Webhooks: per-connection HMAC-SHA256 over `timestamp.delivery_id.body`, five-minute window, one stored copy per delivery id (`src/core/integrations/signature.ts`). A vendor that signs differently needs its own verifier in a reviewed migration.
- Each new vendor that receives or sends personal data is a sub-processor: update `docs/COMPLIANCE_CHECKLIST.md`, the DPA and the sub-processor list before a live connection.
- Outbound hosts are fixed allow-lists in code and SQL (the `pms_endpoints` pattern), never free text entered by a business.

---

## 1. Integration framework

- **What it is:** connections, sync runs (history and counts), external references (no duplicate imports), webhook intake, provider registry, retry with back-off, error reporting. Migrations `20261209400000`–`20261209400200`; code in `src/core/integrations/`; route `POST /api/integrations/webhooks/[provider]/[connectionId]`.
- **Credentials:** per connection, stored in Vault (see above).
- **Plan / cost:** none; £0.
- **Configuration steps:** apply the three migrations (owner approval: a remote migration is an external change); set the deployment flags; switch the provider on in `private.integration_providers`; a manager saves and activates a connection.
- **Activation:** only together with a real provider (sections 6–12). There is no business-facing settings screen for the framework yet.
- **Verification:** `supabase/tests/integrations_framework_test.sql` (13/13 on the local Postgres 16 harness, 08/12/2026), `catalogue_test.sql`, `table_grants_test.sql`; Vitest suites under `src/core/integrations/`.
- **Deactivation / fallback:** unset `INTEGRATIONS_ENABLED` (route returns 404 at once); set the provider's `enabled` to `false`; a manager can set a connection to _disabled_ or delete it (its Vault secrets go with it).
- **State:** implemented, disabled. Not applied to any remote database.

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
- **Configuration steps:** free developer account and demo company (owner); build the provider (bills for supplier costs; Payroll UK timesheets, scope `payroll.timesheets` [S-vendor]); seed it switched off.
- **Security:** supplier and amount data only; no bank details.
- **Verification:** demo company round trip.
- **Deactivation / fallback:** switch off; Xero bills CSV import remains [S].
- **State:** not implemented; `mock_accounting` stands in.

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
