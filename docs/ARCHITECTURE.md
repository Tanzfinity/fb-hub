# Architecture

_Last updated: 01/12/2026 · Status: Core Platform implemented (Phase 1); module sections remain design_

## 1. Principles

1. **Core works without modules.** Modules depend on Core; Core never depends on a module.
2. **Security in the database first.** Postgres Row Level Security (RLS) is the source of truth for tenant isolation; server-side checks add permission logic; UI hiding is cosmetic only.
3. **One entitlement system.** "Can this organisation use module X?" and "can this user do Y?" are answered in exactly one place each (DB functions mirrored by one server helper). No scattered `if (plan === 'pro')`.
4. **Immutable history for regulated records.** Published SOP versions, approved allergen records, checklist responses and audit logs are append-only.
5. **Connect information to actions.** Every module can emit *action items* consumed by the Manager Action Centre and notifications.
6. **Boring, free-tier-friendly tech.** No paid services without approval.

## 2. Stack

| Layer | Choice | Notes |
|---|---|---|
| Web app + marketing site | Next.js (App Router), React, TypeScript (strict) | One codebase; route groups separate marketing, auth and app. |
| Styling/UI | Tailwind CSS + shadcn/ui (copied components, owned by us) | Themed via design tokens (CSS variables). |
| Forms/validation | Zod schemas shared by client and server | Every server action validates input with Zod. |
| Data | Supabase Postgres 17, RLS, SQL migrations in `supabase/migrations` | Generated TypeScript types. |
| Auth | Supabase Auth (email + password, magic link); MFA available for managers later | `@supabase/ssr` cookie sessions. |
| Files | Supabase Storage, private buckets, path = `{org_id}/...`, RLS on `storage.objects` | Signed URLs only. |
| PWA | Web manifest + service worker (Serwist or hand-written), IndexedDB outbox | Offline scope limited (see §7). |
| i18n | `next-intl`, `en-GB` only at launch | All UI strings in message files from day one. |
| Tests | Vitest (unit), Playwright (e2e), pgTAP or SQL tests for RLS | RLS tests are mandatory for every tenant table. |
| CI | GitHub Actions (free minutes for private repos, within quota) | Lint, typecheck, unit tests, migration lint. |
| Hosting | **Vercel Hobby (owner testing only)** — project `fb-hub` in the owner's Vercel team, production branch `claude/fb-hub-product-spec-21oa66`, https://fb-hub-eight.vercel.app. Environment variables set by the owner in Vercel. | Approved by the owner on 01/12/2026 for their own testing. Hobby forbids commercial use: move to Vercel Pro (or a verified alternative) with budget approval before any customer pilot. |

## 3. Repository layout (proposed)

```
fb-hub/
├─ src/
│  ├─ app/
│  │  ├─ (marketing)/            # public website
│  │  ├─ (auth)/                 # sign-in, sign-up, reset, invite acceptance
│  │  ├─ app/[orgSlug]/          # authenticated workspace — URL /app/<org-slug>
│  │  │  ├─ dashboard/
│  │  │  ├─ actions/             # Manager Action Centre
│  │  │  ├─ settings/            # org, locations, people, roles, modules
│  │  │  └─ m/[module]/...       # module routes (gated by entitlement)
│  │  └─ api/                    # webhooks only (future Stripe), minimal
│  ├─ core/                      # auth, tenancy, permissions, entitlements, audit, notifications
│  ├─ modules/                   # one folder per module: ui, server actions, queries, action-providers
│  │  ├─ daily-operations/
│  │  ├─ sops/
│  │  └─ ...
│  ├─ components/ui/             # shadcn-based design-system components
│  ├─ lib/supabase/              # server/browser clients (no service key in browser bundle)
│  ├─ i18n/                      # en-GB messages
│  └─ styles/tokens.css
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                # timestamped SQL, one concern per file
│  ├─ seed.sql                   # reference data only (modules, permissions, allergens) — no real people
│  └─ tests/                     # RLS tests
├─ docs/
└─ .github/workflows/
```

A monorepo (Turborepo) is **not** needed yet; split only if native apps arrive.

## 3a. Server request flow (implemented)

1. `src/proxy.ts` → sets a fresh CSP script nonce for the request (`src/lib/csp.ts`), refreshes the session cookie; signed-out users hitting `/app/*` or `/onboarding` are redirected to `/sign-in?next=…` (open-redirect safe).
2. `src/core/tenancy.ts#getWorkspace(slug)` → verifies the user with the Auth server, loads the organisation **through RLS** (a non-member gets a 404, indistinguishable from "does not exist"), the membership, role permissions and enabled modules. Deduplicated per request with React `cache`.
3. Pages/actions use `can()` / `requirePermission()` / `requireModule()` from the same workspace object. Navigation is built from these, so employees only see what applies to them.
4. Every Server Action validates input with Zod schemas from `src/core/schemas.ts`.
5. Links into `/app` use `@/components/ui/link`, which prefetches only on intent (pointer over, touch, focus). Workspace pages are dynamic with a `loading.tsx`, so a viewport prefetch renders the workspace layout on the server (workspace and properties queries) and is never cached in the browser; with `next/link` the sidebar alone caused about 60 server renders per page view. ESLint blocks `next/link` in `src/app/app`, `src/app/admin`, `src/modules` and `src/components` (except the public Help Centre).

## 4. Multi-tenancy model

```
organisation ─┬─ locations ─┬─ departments (e.g. Kitchen, FOH, Bar, Housekeeping)
              │             └─ outlets (e.g. "Rooftop Bar" in a hotel)
              ├─ memberships (user ↔ organisation, with role)
              ├─ employee_assignments (membership ↔ location/department, optional scope)
              ├─ organisation_modules (enabled modules)
              └─ every domain row carries organisation_id (+ location_id where relevant)
```

- `organisation_id` on **every** tenant-owned table, indexed, NOT NULL, used by RLS.
- A user may belong to several organisations (e.g. consultants, group staff); active org chosen via `orgSlug` in URL.
- Group accounts: a hospitality group is one organisation with many locations. Separate legal entities under one group are a future "organisation group" concept — deliberately not built now.

## 5. Authorisation

**Two layers, both enforced in Postgres and mirrored in server code:**

1. **Membership & scope** — `is_org_member(org)`; optional location scope via `employee_assignments` (a supervisor at Site A cannot see Site B's checklists).
2. **Permissions** — string keys (e.g. `sops.publish`, `checklists.complete`, `people.manage`). Roles are per-organisation bundles of permission keys, seeded from system templates:

| Template role | Intent |
|---|---|
| Owner | Everything incl. billing & deleting the organisation |
| Admin | Everything except ownership transfer / billing |
| Manager | Run a location: approve SOPs, assign training, see reports |
| Supervisor | Run a shift: assign tasks, review checklists, write handovers |
| Team member | Complete assigned work, read SOPs, take training |

Customers can create custom roles from the permission catalogue. Postgres helper functions (`SECURITY DEFINER`, fixed `search_path`, `STABLE`) evaluate permissions in RLS policies:

```sql
has_permission(org_id uuid, permission_key text, location_id uuid default null) returns boolean
```

## 6. Modules and entitlements

- `modules` — catalogue (key, name, dependencies, default visibility). Seeded by migration.
- `organisation_modules` — which modules an org has enabled (and by whom, when).
- `subscription_entitlements` — *why* an org is allowed a module (grants). Since 05/12/2026 (module plans) a module is usable only when it is **granted now** (a `module` grant, or a `package` grant whose plan in `public.plans` lists it; `valid_from <= now() < valid_to`, `valid_to` exclusive at 00:00 UK time after the last contract day) **and** switched on in `organisation_modules`. Grants are recorded by the platform admin from a signed contract (`admin_grant_plan`, `admin_grant_module`, `admin_end_grant`, `admin_save_plan`); there are no online payments. Demos get trial grants automatically.
- `department_modules` — which department-scoped modules a department uses (no rows = not restricted), written by `set_department_modules()`. People modules (`staff`, `rota`, `time_attendance`, `hr_pay`; `modules.department_scoped = false`) are never limited. A person reaches a department-scoped module when their role sees all departments or locations, they have no current placement or a whole-property placement, or one of their departments allows it (`private.person_module_ok`).
- `module_enabled(org_id, module_key)` (business level: granted and on), `module_member` / `rls_module_orgs` (adds the person rule) used in:
  - RLS policies of module tables (data for a disabled module is retained but not readable/writable through the API — avoids data loss on downgrade),
  - server-side route guards (`requireModule('sops')`),
  - navigation rendering.
- Business templates (`business_type` → recommended modules, dashboard widgets, starter content) are data, not code.
- Payment is by signed contract, invoiced outside the product; nothing in the app takes payments.

## 7. Cross-cutting services

| Service | Design |
|---|---|
| **Audit log** | `audit_logs` append-only (no UPDATE/DELETE policies; revoked privileges). Written by generic triggers on sensitive tables + explicit server events (sign-in, role change, publish, approve). Stores actor, org, entity, action, before/after diff (minimised to avoid copying personal data unnecessarily). |
| **Versioned content** | Pattern: `X` (stable identity, current pointer) + `X_versions` (immutable once status ≥ published). Used for SOPs, recipes, allergen records, checklist templates. |
| **Acknowledgements** | Per-domain tables (e.g. `sop_acknowledgements`) referencing an exact version id → strong FKs, simple RLS. |
| **Action Centre** | Each module exposes an *action provider*: a SQL view/function returning rows `(org_id, location_id, kind, severity, due_at, title_key, link, assignee)`. The Action Centre unions enabled providers and orders by severity then due time. No duplicated "alert" storage → no stale alerts. Materialise later only if performance requires. |
| **Notifications** | `notifications` table (in-app, realtime via Supabase Realtime). Email later via approved SMTP provider. Push later via Web Push (free). |
| **Scheduling/recurrence** | Recurring checklists generate due instances. Option A: generate on read for a time window (no cron needed, free-tier friendly). Option B: `pg_cron` nightly. Start with A. |
| **Files** | Private buckets `evidence`, `documents`, `training-media`; object path prefixed with `org_id`; storage RLS checks membership + module. Max sizes enforced; images compressed client-side (free-tier storage is 1 GB). |
| **Time** | Store `timestamptz` (UTC); display Europe/London; DD/MM/YYYY via `Intl` with `en-GB`. |
| **Money** | GBP stored as integer pence. |

## 7a. Push notifications (implemented 02/12/2026, Option A)

- **Device registration:** the Me/More page switch registers `public/sw.js` (push and notification clicks only, no caching), subscribes with the public VAPID key (`src/lib/push.ts`) and saves the subscription through `save_push_subscription()` (signed-in, non-demo users; a shared device moves to whoever uses it now). `push_subscriptions` is readable and deletable only by its owner.
- **Sending:** an `after insert` trigger on `notifications` calls the `send-push` Edge Function through `pg_net` with the notification ID only, and only when the recipient has a device. The function (no JWT, it authenticates nothing from the caller) claims the notification by setting `pushed_at` (fresh notifications only, at most once), reads the recipient's devices with the Supabase-provided service key, signs with `VAPID_PRIVATE_KEY` (Edge Function secret) and removes endpoints that return 404/410.
- **Privacy:** the push contains only the title and a relative link; lock screens show "Tap to open Taventra Hub." as the body.
- **Limits:** on iPhone/iPad, Web Push works only for the app added to the Home Screen. Browser push services do not charge for Web Push [S]; Edge Function use is expected to stay within the free plan at pilot scale, to be confirmed against current Supabase limits [A].
- Source: `supabase/functions/send-push/index.ts` (deployed by the MCP tools; Deno, excluded from the Next.js typecheck and lint).

## 7b. Hotel PMS sync (Guestline RezLynx, implemented 06/12/2026)

Next to `send-push`, a second Edge Function, `pms-sync`, is driven by the database through `pg_net` with an ID only:

1. pg_cron `pms-sync` (at :05 every hour) runs `private.pms_queue_sync()`. It picks enabled connections (module `pms` on) not synced in the last 55 minutes. "Sync now" (`pms_request_sync`, needs `pms.manage`, at most once a minute per property) queues one connection the same way.
2. A **practice** connection is filled at once in SQL (`private.pms_fill_practice`: 14 London days, repeatable figures, labelled "Practice figures" everywhere). Nothing is sent anywhere.
3. A **live** connection gets a row in `private.pms_sync_jobs` and a `pg_net` post of `{job_id}` to `functions_base_url || '/pms-sync'`. The function runs with JWT verification off (pg_net sends no token) and trusts nothing in the call: it **claims** the job through `public.pms_claim_job` (service role only; a queued, unclaimed job under 5 minutes old whose connection is still enabled and live). Only the claim decrypts the password.
4. The function answers 202 at once and syncs in the background (`waitUntil`; 20 seconds per request, 2 minutes in all): `LogIn`, the booking searches, `LogOut`. It counts in memory (`supabase/functions/_shared/rezlynx`, pure functions with Vitest tests) and keeps counts only. Replies over 5 MB, or with a DOCTYPE, are refused.
5. It writes through `pms_write_figures` (replaces the whole 14-day window; a reply that hit the search Limit is marked partial) or `pms_fail_job` (fixed codes `auth`, `timeout`, `fault`). A claimed job must finish within 15 minutes. A job that never finishes (the post was lost, the function address is unset, the function failed before claiming, or the worker was killed) is closed by `private.pms_expire_jobs()` at the start of the hourly queue and alert runs, which marks the connection as failed (`fault` if never claimed, `timeout` if claimed) unless it has synced well since.
6. pg_cron `pms-alerts` (:20) notifies `pms.manage` holders once after 3 hours without a good sync (`private.notify()`); `pms-purge` (04:33) keeps the sync log 30 days and figures 400 days.

Pages only read stored counts (`pms_daily_figures`); nothing calls RezLynx while a page loads. Core does not import the module: the Today and rota pages render the `src/modules/pms` components only when the module is on and the person holds `pms.view`. Details: docs/superpowers/specs/2026-12-06-pms-rezlynx-rooms-guests-design.md.

## 8. Offline strategy (PWA)

Scope for MVP: **checklist completion, temperature entries, handover notes**. Not offline: admin, SOP editing, approvals.

**Implemented in Phase 3 (first cut):** checklist answers (tick, note, number, temperature) work offline inside an already-open checklist. Unsent answers go to a per-user outbox in `localStorage` (`src/modules/daily-operations/outbox.ts`) and are flushed when the browser comes back online or on "Send now". Photos need a connection. Opening new pages offline (service-worker page caching) and offline handover notes are still to do.

- Templates & assigned instances cached in IndexedDB when online.
- Each submission gets a **client-generated UUID** (idempotency key) → retries cannot duplicate.
- Records carry `completed_at` (device time, what the user did) and `received_at` (server time). Large clock skew is flagged, not silently trusted.
- Checklist responses are append-only, so sync is conflict-free; edits create a new response superseding the old one (audited).
- UI shows "Saved on this device – waiting to sync" until the server confirms. No silent loss: the outbox persists across reloads.
- Offline completions are scored on `completed_at`, avoiding the "counted as missed" problem.
- Auth: a session must exist; offline use is bounded by token lifetime (refresh on reconnect).

## 9. Internationalisation

- UI: `next-intl` message catalogues; `en-GB` only. Profile has `preferred_locale`.
- Content: translatable content (SOP versions, lessons) will get `*_translations` tables keyed by `(version_id, locale)` with `source_version_id` so translations are flagged outdated when the source changes. Not built in MVP.
- No translation API calls without approval.

## 10. Public website vs app

Same Next.js app. Marketing pages were static (SSG); since 05/12/2026 every page is rendered per request so it can carry the CSP script nonce (a small cost on the landing and help pages, accepted for security). App routes are dynamic and authenticated via middleware that refreshes the Supabase session.

## 11. Future native apps

The PWA is the mobile strategy until there is evidence (push reliability on iOS, camera/BLE thermometer needs, app-store discovery) that justifies native. If needed, React Native/Expo can reuse Zod schemas, types and Supabase APIs.

## 12. Decisions log

| Date | Decision | Status |
|---|---|---|
| 01/12/2026 | Stack as specified (Next.js + Supabase); no change needed — repo is empty, nothing to migrate | Proposed |
| 01/12/2026 | RLS-first tenancy with permission keys and per-org roles | Proposed |
| 01/12/2026 | Action Centre computed from module providers (views), not stored alerts | Proposed |
| 01/12/2026 | Explicit `GRANT`s in every migration (do not rely on default privileges for PostgREST) | Implemented |
| 01/12/2026 | Workspace URLs are `/app/<org-slug>` so organisation slugs can never collide with marketing or auth routes | Implemented |
| 01/12/2026 | Next.js 16: `src/proxy.ts` (formerly middleware) refreshes the Supabase session and redirects signed-out users; real authorisation stays in server code + RLS | Implemented |
| 01/12/2026 | `cacheComponents` disabled: authenticated, per-tenant pages render dynamically so tenant data can never be cached across sessions. Revisit for marketing pages only | Implemented |
| 01/12/2026 | RLS helper functions live in a non-exposed `private` schema (not callable through the Data API) | Implemented |
| 01/12/2026 | Organisations are created only through the `public.create_organisation()` RPC (atomic bootstrap of org, system roles, owner membership, first location) | Implemented |
| 01/12/2026 | Supabase publishable key (`sb_publishable_…`) used instead of the legacy anon JWT key | Implemented |
| 01/12/2026 | Invitations are shareable single-use links (hashed token, email-bound, 7-day expiry) rather than emails, because no production email provider is approved yet. Email delivery can be added later without schema changes | Implemented |
| 01/12/2026 | Business rules that protect integrity (module dependencies, archived roles, last owner) are enforced by database triggers, not only server code | Implemented |
| 01/12/2026 | Dashboard widgets are an organisation-level ordered list validated in the database; per-user layouts deferred | Implemented |
| 01/12/2026 | Settings server actions share one wrapper: resolve workspace → check permission → validate (Zod) → write through RLS → revalidate; database messages from our own triggers (P0001) are shown to users verbatim | Implemented |
| 01/12/2026 | Module server actions use `runAction()` in `src/core/server-action.ts`: workspace → module enabled → permission → validate → write through RLS → revalidate | Implemented |
| 01/12/2026 | Action Centre computed by one `action_items()` RPC over live tables (no stored alerts); module providers can be added to it as modules ship | Implemented |
| 01/12/2026 | Notifications are created only by database triggers/RPCs via `private.notify()` (never by the client); links are stored as internal paths and re-checked before redirecting | Implemented |
| 01/12/2026 | Offline checklist answers use a per-user localStorage outbox with client-generated IDs; device time is accepted within +5 min / −72 h | Implemented |
| 01/12/2026 | Workflow states (SOP approval, handover acknowledgement, checklist completion) are enforced by triggers/RPCs; the UI only reflects them | Implemented |
| 01/12/2026 | Form success messages are shown in a workspace-wide notice area (`NoticeProvider`) so confirmation survives the form disappearing | Implemented |
| 01/12/2026 | Staff data visibility follows shared locations (`private.can_view_member`); the person always sees their own record | Implemented |
| 01/12/2026 | Quiz answer keys are a separate table readable only by training managers; scoring happens only in `submit_training_attempt()` | Implemented |
| 01/12/2026 | Modules talk through the database (e.g. SOP publish → training assignment trigger), not through imports; shared helpers live in `src/core` or `src/components` | Implemented |
| 01/12/2026 | Writes to tables with non-updatable key columns use update-then-insert, not PostgREST upsert (which also updates key columns) | Implemented |
| 01/12/2026 | Theme preference is stored on the device and applied by an inline pre-paint script, so pages stay statically renderable; saving it to the profile comes later | Implemented |
| 05/12/2026 | **Acceptance of the legal pages** (owner: "build points 1–5"): the business owner accepts the terms of service, DPA and acceptable use policy when creating a workspace. Everyone else accepts the acceptable use policy once per `LEGAL_VERSION` before using a workspace. The workspace layout checks this alongside the property query and sends people to `/account/terms`. A failed lookup lets them through, so a database hiccup never locks people out. Each acceptance is a row in `legal_acceptances` (date and version), written only by `accept_legal_documents()` and never changed | Implemented |
| 05/12/2026 | **Sign-in cookie lifetime** (owner decision, Phase 8E): the Supabase auth cookie ends with the browser unless "Keep me signed in" is ticked (30 days, renewed on refresh). `@supabase/ssr` always asks for 400 days, so the server, proxy and browser clients pass cookie options through `authCookieOptions()` (`src/lib/supabase/session-cookie.ts`) | Implemented |
| 05/12/2026 | **Legal pages** at `/legal` and `/legal/<slug>` render `docs/legal/drafts/*.md` up to their drafting notes (one source for the site and the solicitor), with a small safe Markdown renderer (`src/components/legal/legal-markdown.tsx`, no raw HTML). Company details come from `src/legal/company.ts`; `{{EMAIL}}`, `{{TELEPHONE}}`, `{{COMPANY_NUMBER}}` and `{{ICO_NUMBER}}` show "to be added before launch" until set. The files are traced into the server build (`outputFileTracingIncludes`) | Implemented |
| 05/12/2026 | Content Security Policy built per request in `src/proxy.ts` with a random nonce (`script-src 'self' 'nonce-…' 'strict-dynamic'`, no inline scripts without it); every page is rendered dynamically as a result. Styles keep `'unsafe-inline'` for React style attributes | Implemented |
| 01/12/2026 | "Properties" is an interface name for the existing `locations` table; no schema rename | Implemented |
| 02/12/2026 | Current property is an httpOnly cookie per organisation (`src/core/properties.ts`), validated against the properties the user may use; it filters lists, while RLS remains the access control | Implemented |
| 02/12/2026 | Workspaces are created only with approval (access grants or platform admin), enforced by a trigger on `organisations`; no online payment or self-service subscription | Implemented |
| 02/12/2026 | Public demo = per-visitor anonymous session plus a seeded, expiring demo workspace (`start_demo()`), isolated by the normal RLS | Implemented |
| 02/12/2026 | Training module removed at the owner's request | Implemented |
| 02/12/2026 | Navigation is grouped sections built from modules and permissions (`buildNavSections`); related pages share an entry and are linked by section tabs, so URLs never change | Implemented |
| 02/12/2026 | Frontline staff (no team-management permissions, `isFrontline()`) get a separate phone home and tab bar; chosen by permissions, never role names | Implemented |
| 02/12/2026 | Issues and briefings are separate modules (`incidents`, `briefings`), on by default; briefings are immutable once published | Implemented |
| 02/12/2026 | Web Push sent by a Supabase Edge Function triggered via `pg_net`, ID-only payload, VAPID key as a Supabase secret (owner chose Option A) | Implemented |
| 02/12/2026 | Department scoping is a narrowing rule on top of property access: a department on an assignment limits the person unless their role has `departments.access_all`; one SQL helper serves RLS and notifications | Implemented |
| 02/12/2026 | Managers get Overview/Briefing/Approvals/Tasks/More on phones; the approvals inbox reads existing records (no separate approvals table) | Implemented |
| 02/12/2026 | Light theme is the default (owner request); `<html data-theme="light">` unless the person chooses Dark or System. Navigation uses light surfaces, not the dark `ink` colour | Implemented |
| 02/12/2026 | Reports are computed on request from existing records by one SECURITY INVOKER function (no warehouse or materialised tables yet); revisit if volumes need it | Implemented |
| 02/12/2026 | Request path is kept to a minimum of database round trips: local session verification (`getClaims`), one `workspace_context()` call per page, a workspace `loading.tsx` for instant feedback | Implemented |
| 02/12/2026 | Vercel Functions run in London (lhr1), next to Supabase (eu-west-1, Ireland). Set by the owner in Vercel on 02/12/2026; it was previously a South America region | Implemented (owner) |
| 02/12/2026 | **Database moved to London** (Supabase `eu-west-2`, project `ydqcnuypokrdcpplzaie`) so staff and HR data stay in the UK. A region cannot be changed, so a new Free-plan project was built from the migrations and the Ireland project paused (the Free plan allows two active projects). Started clean (test data only). Cost £0 | Implemented; owner to update Vercel env vars and Auth URLs |
| 03/12/2026 | Function region pinned in `vercel.json` (`"regions": ["lhr1"]`) so it stays in London whatever the dashboard says | Implemented (owner approved) |
| 01/12/2026 | Taventra Hub will not run payroll (PAYE/NI/RTI/pensions); it exports approved hours and pay data to UK payroll software | Proposed |
| 04/12/2026 | Workspace links prefetch on intent only (`@/components/ui/link`), not on entering the viewport: viewport prefetches of dynamic routes were most of the database load | Implemented |
| 05/12/2026 | CI also runs on pushes to the feature branch (`claude/fb-hub-product-spec-21oa66`), which is the default branch, so every push is checked. Project `.claude/settings.json` pre-approves read-only commands and blocks deploying, Vercel setting changes, force pushes and reading `.env` files | Implemented (owner approved) |
| 05/12/2026 | Module plans: modules are sold by signed contract (a monthly plan of core modules plus extra modules); the platform admin records plans and grants, businesses switch granted modules on and allocate operational modules to departments. No online payments; Stripe is not planned | Implemented |
| 05/12/2026 | Plan visibility: the business's plan name and granted-module list go only to people with `modules.manage`; plan definitions are readable by platform admins only. Grants dated to start later are switched on by an hourly job (`module-grants-start`) | Implemented |
| 05/12/2026 | Event menus (owner request): stored as versioned files in a private bucket `event-menus` (`<org>/<event>/<uploader>/<file>`), recorded in `ev_menus` by `ev_add_menu`, which reads the file's type and size from Storage's own record rather than trusting the caller. Versions are never changed, only withdrawn; the issued sheet records the menu version current at issue. New permission `events.menu` (Head Chef template), with `events.manage` also allowed. Files open only through signed links, readable when the caller can see the `ev_menus` row. | Keeps the menu with the function sheet without a separate document store; the Storage record and RLS, not the browser, decide what is accepted and who can open it. |
| 05/12/2026 | Event function sheets (owner request): extra booking fields are set once per business in Events settings (up to 50) and asked on every booking; their answers are frozen on the issued sheet as "Extra details". Templates are ready-made sheets (lines, prices, starting answers) copied onto a booking; a template never changes once applied | Implemented |
| 05/12/2026 | Sheet writers: permission `events.sheets` lets team leads edit the working sheet and apply templates without `events.manage`. Priced lines are locked for writers (no removal or quantity change) and writers never see prices, also not in error messages. Only an events manager issues a sheet | Implemented |
| 05/12/2026 | Sheet readers: an events manager or sheet writer picks departments (up to 20) and people (up to 50) who may read the issued snapshot of a confirmed or completed event only; no working sheet, prices or organiser details | Implemented |
| 05/12/2026 | Sharing a sheet: "Email sheet" opens the sender's own email app (`mailto:`, no recipient, no dietary details or extra answers, only a link behind the sign-in) and "Print or save as PDF" uses the browser print window. Each press is audited through `log_export` (kind `event_sheet`) before it acts. No email service or PDF vendor is used | Implemented |
| 05/12/2026 | Event menus use permission `events.menu` with a private versioned bucket (up to 20 versions, 10 MB, PDF, JPEG, PNG or WebP); a withdrawn menu shows "Menu withdrawn" on issued sheets. The sheet editors need JavaScript (they are client components); the issued sheet itself is server-rendered | Implemented |
| 06/12/2026 | **Hotel PMS (Guestline RezLynx), owner request:** an optional module `pms` brings daily counts (arrivals, departures, in house, occupancy) for today and the next 13 days into Today, the rota board and the week plan. An hourly pg_cron job queues syncs; a `pms-sync` Edge Function claims a single-use job through a service-role-only function, talks SOAP to RezLynx and writes counts only. No guest names, contacts, booking references or XML are stored or logged. A practice mode makes up labelled figures so the demo and owners can try it without credentials; live mode is unproven until a hotel provides credentials (§7b) | Implemented |
| 06/12/2026 | RezLynx password stored like NI numbers: `pgp_sym_encrypt` under one Vault key (`pms_credential_key`) in `private.pms_credentials`, write-only, set or replaced only by `pms.manage` holders in a two-step (`aal2`) session; endpoints come from a migration allow-list, never free text | Implemented |
| 06/12/2026 | Public `/integrations` page (owner request) instead of a Hotel PMS card on the landing page: honest statuses ("In development" for RezLynx, Mews, Cloudbeds and Little Hotelier; "Planned" otherwise) with official vendor logos and their sources recorded (owner accepted the trademark risk) | Implemented |
| 06/12/2026 | The demo gets Hotel PMS in practice mode: `private.demo_pms` is step 24 of the Oakmere builder (shown after the owner's next rebuild) and runs for every new /demo sandbox through `private.seed_demo`, using the normal module switch-on (trial grant for demo businesses); a failure skips the step with a warning | Implemented |
| 06/12/2026 | Landing page redesign: `src/components/marketing/landing.module.css` is the app's first CSS Module; the Turbopack rule in `next.config.ts` now excludes `*.module.css` from the Tailwind loader. The landing route pins the light palette by re-declaring every light token value on `.page` (guarded by a Vitest test against `globals.css`) plus `html:has(.page)` / `body:has(.page)` for overscroll, so a saved dark theme cannot darken it. Motion on the landing page is finite (switches run once, the pulse twice) so nothing auto-plays indefinitely (WCAG 2.2.2); reduced motion shows the end state | Implemented |
| 06/12/2026 | **Grouped sidebar (plan 3):** one nav model in `src/components/app-shell/nav-model.ts` builds the pinned items, six groups and the foot for the desktop menu, with each item's module and permission condition unchanged. Which groups are open is remembered in `localStorage` under `fbhub-nav-groups`, written only when someone opens or closes a group; the server renders only the current page's group open so there is no hydration mismatch | Implemented |
| 06/12/2026 | **"All properties" is a separate cookie** `fbhub-scope-<organisationId>` (value `all`, httpOnly, 365 days), set only when "All properties" is chosen and removed when one property is chosen. Only the overview reads it; `getCurrentProperty()` and every single-property page are unchanged. Offered only with two or more properties; `setCurrentProperty` accepts a property the person can use or the literal `all` | Implemented |
| 06/12/2026 | **Dashboard cards and loaders** live in `src/app/app/[orgSlug]/_dashboard/` (the page layer may import modules; Core does not). Each figure has one gate in `gates.ts` (module + permission) used by both the registry and its loader, and each loader returns data, "hidden" or "failed" so a failed read shows a warning, never 0. The layout is fixed until plan 4. `dashboard_widgets` still maps only the cards in `LISTED_WIDGETS` (Action Centre fixed, Getting started, Shift handovers, Allergen changes) in the "More for today" section; settings saves merge with keys it does not list | Implemented |
| 06/12/2026 | **Charts are server-rendered SVG** (`src/components/charts/`) with `role="img"`, an `aria-label` summary and a "Show as a table" `<details>` with a real table; no chart library, no client JavaScript for the charts. Series use `fill-foreground`, `fill-accent` and `fill-sea-glass` (dark-mode contrast tested in `src/lib/contrast.test.ts`) | Implemented |
| 06/12/2026 | **Forward-looking windows:** covers and rooms charts show today to +6 days (both are forecasts, and the demo's hotel figures exist only from today); checks look back over the last 7 days. Labels say "forecast" and "today" exactly where that is the source | Implemented |
| 07/12/2026 | **Large per-person read functions are PL/pgSQL, not `LANGUAGE sql`.** A `LANGUAGE sql` function with a `SET` clause is never inlined and is planned again on every call, which for the 37-part Action Centre (each part under RLS) cost seconds on the small database. PL/pgSQL keeps the plan for the session, and checks that depend only on the business (permissions, modules, today, membership) are worked out once into variables so whole parts are skipped. Callers that need only some kinds (the escalation sweep) pass a kinds list to `private.action_items_for` / `private.action_centre_for`. Result sets and ORDER BY are unchanged; callers must not rely on the order of rows that tie on every ORDER BY key | Implemented |
| 07/12/2026 | **Mint identity in the token layer, navy kept for the public site by scope.** Token names stay; values change in `globals.css`. Radii and fonts are in a non-inline `@theme` so `.brand-navy` (help, legal, integrations, demo) and the landing `.page` can restore the navy colours, Inter and radii without editing those pages. Buttons and cards read `--radius-button` / `--radius-card-phone` for the same reason. Chart marks use `--chart-line` / `--chart-highlight` (checked at 3:1) instead of the bright turquoise, which is 1.8:1 on white | Implemented |
| 07/12/2026 | **Desktop navigation is top tabs, not a sidebar (mint Stage 2b, owner chose it after comparing with a reference design).** The tabs read the same `NavModel` (`shapeNav`) as the phone More page and the jump box, so entries, permissions and badges have one source. Groups are disclosures (button + list of links) rather than ARIA menus. Which tabs fold into "More" below 1280px is fixed in classes (`VISIBLE_AT_LG`), not measured in script, so the server markup is final. The business picker renders twice (phone header, desktop context row) with per-instance ids | Implemented |
| 07/12/2026 | **One turquoise hero card per page, from data the page already loads (mint Stage 3, owner chose the pages and the extras).** `HeroCard` is presentation only; its figures come from pure helpers in `src/core/hero-figures.ts` (checks left, largest approvals kind, equipment without a reading, readings out of range, the row badges' overdue rule, the rota publish state), so a hero always equals what the page shows below it and no query, action or permission changed. The Overview key-figures row is always shown because the hero leads it; it reuses the per-request cached Action Centre items. The Ask Manager Assistant pill uses the same gate as the Assistant nav item (`gates.assistant`) | Implemented |
| 07/12/2026 | **A link may pre-fill the assistant's question (`?q=`), never send it (mint Stage 4, approved in the redesign spec §2).** The Ask and Copilot pages read `q` with `linkedQuestion()` (a single string, trimmed, cut to `MAX_QUESTION`) and pass it to the question box as its starting text; asking stays a deliberate click or Enter, so a link can never spend a request, create a task or log a question on someone's behalf. Briefings link to it only for people who pass `gates.copilot`, the same rule as the Copilot tab; the Copilot page still checks its own permission. | Accepted |
| 08/12/2026 | **Navy and turquoise design is the master look for the signed-in app (owner approved four boards).** It replaces the mint values in the token layer (same token names) and brings back a navy desktop sidebar (262 px, icon rail at 768–1279 px), replacing the Stage 2b top tabs. The menu is regrouped into Briefing, Operations, People, F&B, Rooms and Safety & Compliance, plus Tasks, Approvals and Reports, still from one `NavModel`. Rules: no invented figures ("Not connected", "Unavailable" or "No data"), the original logo file only, the landscape illustration only on the Overview, and daily covers only. The public site keeps its navy look. The Operational Health calculation and Assistant voice need separate approval. Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`. | Approved (design); plan awaiting approval |
| 08/12/2026 | **Menu groups as data (N2.1).** `NavModel` is `{ pinned, entries, singles, footer }`: Overview pinned; the groups Briefing (Today, Briefings, Manager Assistant), Operations (Checklists, Handovers, Issues, Action Centre, SOPs), People (Rota, Clock in, Timesheets, Team), F&B (Allergens, Stock, Events), Rooms (Maintenance) and Safety & Compliance (Food safety, Audits); then the singles Tasks, Approvals and Reports; then the unchanged foot. The old combined "Checklists & tasks" and "Handovers & issues" entries are split into one entry per page, and the Action Centre is always listed. Every module and permission condition is unchanged; empty groups are hidden and one-page groups are plain links. `flattenNav` (jump box, More and Me pages) includes the singles. Tested over six module and permission mixes against the old page lists. | Implemented |
| 08/12/2026 | **Manager Assistant has its own button style (owner, N2.0).** `Button` variant `assistant`: soft mint (navy in dark) with navy text, a subtle edge, a turquoise icon and a decorative "AI" chip (`AiLabel`). It never uses the turquoise fill, which stays for main operational actions. Applied to the Overview "Ask Manager Assistant" link and the briefing page link; accessible names are unchanged. | Approved |
| 08/12/2026 | **Phone tabs are the same five for everyone (N2.3, supersedes the 02/12/2026 rows giving frontline staff a separate phone tab bar and managers their own).** Below 768 px the bottom bar is derived from `NavModel` by `phoneTabs()` (`src/components/app-shell/phone-tabs.ts`): Overview; Briefing (first page of the Briefing group, left out when it is empty); Tasks, or the Action Centre without the Tasks module; Approvals for approvers, with its count; More. Visibility still comes only from modules and permissions in `navItemsFor`, never role names. Frontline staff keep their staff home on Overview; Rota is reached from More, alerts from the header bell, and Me from the phone account menu. | Approved |
| 08/12/2026 | **Phone bar follows the menu; wide pages; Briefings first (N2.5, owner refinements, supersedes the N2.3 row above where it differs).** `phoneTabs()` gives approvers (Approvals in their menu) Overview, Briefing, Tasks, Approvals, More, and everyone else Overview, Briefing, Tasks, Rota, More (Rota only when it is in their menu, using its own href and match rules). The Briefing tab opens the first page of the Briefing group, now Briefings; it is labelled "Briefing" only for that page, otherwise it takes its page's label. Data-dense pages listed in `src/components/app-shell/wide-routes.ts` (`isWideRoute`, read in the `MainColumn` client wrapper) drop the 1280 px cap; all other pages keep it. No new permissions and no role names in code. | Approved |
| 08/12/2026 | **Business event spine in Postgres.** `public.business_events` is one append-only shape of "what happened" across modules, written by AFTER ROW triggers in the same transaction as the change through `private.emit_business_event()` (no grants), partitioned by month with the partitions in `private` and a default partition, so no insert fails for want of a partition. Payloads carry identifiers, codes, times and counts only. Read rule, per kind: an event is readable under the source record's rules as the record was (the source table's module, permission and property, department or person scope, applied set-based to the event's own columns); `restricted` and unknown kinds are unreadable directly. Superseding kinds (`shift.unpublished`, `leave.cancelled`) mean consumers treat an entity's latest event as current. When a membership is deleted, personal and restricted events about the person go and the rest lose the link (20261209100250). Known behaviours, accepted: (N2) an event outlives its source row, so a deleted published shift's events stay readable to its old assignee and `rota.view` holders in scope; (N3) `metrics_nightly` runs in one transaction and holds each business's refresh lock until it ends, so event-driven refreshes for those businesses wait (a deadlock with an overlapping job run is caught and retried or skipped); (N5) editing a published shift writes no event, so its planned minutes catch up only at the nightly recompute | Implemented; not applied to the live database |
| 08/12/2026 | **Daily metrics rollups** `public.metrics_daily`: one number per business, property, local day and metric (ten metrics), so reports, the health score, AI context and group views can read a few hundred rows instead of aggregating live. Kept fresh by business-event jobs (every 10 minutes) and a nightly recompute of the last two days; refreshes take a per-business advisory lock and the nightly run isolates each business. Reading needs Reports, `reports.view`, access to the property and whole-property department scope (a department-only manager does not see property totals). Nothing reads it yet; switching readers and the one-off backfill come later, with owner approval | Implemented; not applied to the live database |
| 08/12/2026 | **Job queue is a plain table** (`private.jobs`), not Supabase Queues for now: idempotency keys, leases, `FOR UPDATE SKIP LOCKED` claims in two index-shaped passes, exponential back-off (30 s doubling to 1 hour), dead letters kept 90 days, finished jobs purged after 14 days, fan-out from business events through `private.event_handlers`. No grants yet; an Edge Function worker would get service-role-only wrappers, as the PMS sync does. JIT is off on report-style functions and the Action Centre, approvals count and sweep use generic plans, to be verified on live | Implemented; not applied to the live database |
| 08/12/2026 | **Integrations framework in Core, off by default and mocks only.** Connections, sync runs, external references and webhook deliveries in Postgres with RLS; secrets in Vault, set only at `aal2`; a provider registry with mock providers and the RezLynx client behind an adapter; no service-role client in the app (a worker is still to come). The real gate is the database kill switch `private.app_settings` `integrations_enabled` (absent = off), checked first by the anonymous intake; the app flags (`INTEGRATIONS_ENABLED`, `INTEGRATIONS_PROVIDERS`, `INTEGRATIONS_ALLOW_MOCKS`) are a second layer, and every provider is seeded `enabled = false`. Mock providers are refused unless `integrations_allow_mocks` is on, which must never be set on a database holding real businesses. Webhook signing is Taventra's own scheme v2: HMAC-SHA256 with the connection's Vault secret over `timestamp LF delivery id LF event type LF body`, digest comparison, ±300 s window; each real vendor's scheme will need its own verifier. The kill switch covers intake only; claims and sync requests are gated by the provider switch and connection status. Retries: a failed run gets at most one retry (`integration_sync_runs.retry_of`, unique) and each run makes one provider call, so a failure makes at most 5 provider attempts (20261209400600). Migrations 20261209400000–400600 are applied together, in one go. See `docs/ACTIVATION.md` and SECURITY.md §1ae | Implemented, disabled; awaiting credentials and partnerships; not applied to the live database |
| 08/12/2026 | **Local database harness and CI database job.** `scripts/db-local/` builds a throwaway PostgreSQL 16 with stand-ins for Supabase's auth, storage, Vault, pg_cron and pg_net, applies every migration as a non-superuser `postgres` with BYPASSRLS and runs the SQL suites; agents test there instead of on the live or Ireland projects. CI job `database` runs the same on Ubuntu 24.04 (pull requests and pushes to `main` and the default branch). Results are recorded as "local PG16": live is Postgres 17, Vault is plain text, cron and pg_net never run, so it does not replace checks and advisors on real Supabase | Implemented |
| 08/12/2026 | **Structured server logging with redaction, no external provider.** `src/lib/log/` writes one JSON line per event (debug and info to stdout, warn and error to stderr, level from `LOG_LEVEL`). Redaction is mandatory: sensitive keys at any depth (passwords, tokens, secrets, cookies, NI numbers, dates of birth, health, bank details and similar), bearer and basic tokens, JWTs and email addresses inside strings; FormData reduced to field names; errors reduced to name, message, code and a short scrubbed stack. `runAction` and `throwDbError` log with a request id and never log input values or user ids. Key matching over-redacts (for example `tokens`); name such fields differently or add an allow-list | Implemented |
| 08/12/2026 | **AI Core in Core, Level 1 only, off by default.** `src/core/ai/` holds a provider interface (practice, mock, live), one model-routing file, a gateway (timeouts, retries, 20p cap per run, monthly budget per business), a tool registry whose eight read-only tools run as the signed-in person under RLS, and a figures guard over labelled, cited answers. Data classes `hr_pay` and `health` are refused in code and in the database; personal-labelled tools mask names. Authority: Level 1 (inform) only; `ai_proposals` exists for Level 2 but `ai_run_begin` refuses it. One live gate (`decideLive`) covers every model call including SOP answers; a live run needs the server-held `AI_CORE_RUN_SECRET`, whose SHA-256 the database must hold in `private.ai_server_secret` (fails closed while empty; a refusal raises `AIP01` and the app answers in practice mode). Audit rows are written only by the server through run keys, are immutable once closed and are deleted after 90 days. Practice runs need no proof because they cost nothing. See `docs/AI_CORE.md` and SECURITY.md §1af | Implemented, disabled; migrations 20261209200000–201100 not applied to the live database; activation needs owner approval (spend, DPA, DPIA, key, secret hash) |
| 09/12/2026 | **Integration sync worker as an Edge Function on the job queue.** Each queued sync run adds one `integration.sync.<provider>` job to `private.jobs`; a worker (stub `supabase/functions/integrations-sync`, not deployed) claims them through service-role-only wrappers over `private.claim_jobs`, and must run every minute because a run can only be claimed within 5 minutes of falling due. Not a Next.js route (the web app has no service-role client) and not pure SQL (runners and providers are TypeScript). Mock providers only; the worker touches nothing while the kill switch, the mock rule or the provider switch is off, and jobs whose run can no longer run are retired by the sweep and the claim | Implemented, disabled; migrations 20261209410000–410300 not applied to the live database |
| 10/12/2026 | **Role workspaces UI.** The home page is chosen by `workspaceLevel` (staff get a card home; `isFrontline()` still decides the Today page). Phone tabs: staff get Home, My shifts, Tasks, Requests, More, by level. Department pages: one route per department, cards chosen by `departments.kind` with a generic fallback (no list of departments in code); who may open one is decided in TypeScript from `workspace_context()` fields, mirroring `private.person_can_access_department()` (tested), and every card reads under RLS; anyone else gets 404. Customise: buttons rather than drag and drop (WCAG 2.2 2.5.7), one save per change set; preference surfaces `dashboard` (overview and staff home share one) and `page:department/<kind>`. On the manager overview a saved order applies below 768 px only; the approved board keeps its layout on larger screens, and the greeting band cannot be moved or hidden; a department page's manage card is mandatory. The Me page shows the person's own record from their own rows (no `staff.view`); HR and pay stay behind hr_* functions and aal2. AI: staff-level people are offered exactly the four staff tools; `ai_core_tools` records each tool's permission and level, and the audit refuses an `ok` record without the permission, with a module off or below the tool's level (20261210400100); department pages only carry cards for department-tagged records (no checks or maintenance totals), and tasks and issues cards are labelled as the person's own unless they hold the manage key; the Copilot gate (`assistant.copilot`) is unchanged pending an owner decision | Implemented; migrations 20261210400000 and 20261210400100 not applied to the live database |
| 10/12/2026 | **Role workspaces foundation: positions, preferences, templates and a workspace level.** Job positions are per-business and separate from roles (writes through functions, `people.manage`). `workspace_context()` returns a `workspace_level` (management, department, staff) worked out from permission keys and assignments only: management = `locations.access_all` or `departments.access_all` plus a lead key; department = a lead key and at least one department run (`managed_department_ids`, which follows `private.can_manage_department` at the department's own property); staff = everyone else. The 14 lead keys live in `private.workspace_lead_permissions()` and `WORKSPACE_LEAD_PERMISSIONS`, kept equal by a test. Personal preferences (own rows only, at most 16 KB and 50 per person, enforced by a trigger on every insert path) and business templates (`org.manage`, per business, role, department kind or position) are presentation only: `applyPreference` only reorders or hides items a person is already allowed, and nothing reads them for access. A non-empty preference replaces the template layout; mandatory keys always come from the templates. `isFrontline()` is unchanged | Implemented (not applied to live) |
| 10/12/2026 | **Leave by contract type, sickness and absence (owner decisions 09/12/2026, stream C).** Holiday balances are in hours, worked out in TypeScript (`src/modules/rota/entitlement.ts`) from facts one definer function returns (`leave_entitlement_facts`); fixed hours 5.6 weeks pro rata (max 28 days) on normal working days, irregular hours 12.07% of approved hours per pay period from 01/04/2024, agency and rolled-up holiday pay have no balance. Statutory rates (SSP) are dated data, never code. Staff report sickness without a reason; managers confirm. Absence report per person without a score. Everything is labelled as calculated by Taventra, to be checked with the payroll provider. | Implemented |
| 10/12/2026 | **Leave requests v3 (owner decisions 09/12/2026).** Managers' internal notes are included in a subject access response: `people.manage` holders download one person's request history as CSV through `leave_request_history_export`, which audit-logs every call. Leave a manager records runs the staff overlap check (blocked over the person's own leave, as for staff). Unavailability and department cover are warnings the manager confirms explicitly (`leave_record_warnings`); they never block. | Implemented |
| 09/12/2026 | **Personal header backgrounds and the new sign-in page (owner approval 09/12/2026).** Header backgrounds are drawn SVG files we generate ourselves (`scripts/backgrounds/generate.py`), not photos, so there are no image licences and no third-party hosts. For now the choice is a first-party cookie per device (`fbhub-header-bg`, one year, read on the server so the page draws the right background first time). Part 2 will move the choice to the person's account and add uploading your own photo (private storage, paths prefixed with the organisation ID, signed URLs); that needs a written plan and owner approval first. The sign-in page drops stock photos for a drawn navy panel with example cards. | Accepted |
| 09/12/2026 | **One workspace level rule (stream S review I2, M1, M4).** The level comes from one SQL function, `private.workspace_level(org)` (invoker, `auth.uid()`, permissions and assignments only): management = `reports.view` + a management-grade key + not limited to departments (`locations.access_all` or a whole-property assignment; `departments.access_all` alone does not count, decision I1); department = `reports.view` + a management- or supervisor-grade key + runs at least one department (`private.workspace_managed_departments`, the `can_manage_department` set); staff = everyone else. `people.view` and the Settings keys are not lead keys. `workspace_context()` returns it, the app and the AI read `ws.workspaceLevel` only (no TypeScript derivation, no min()), and `ai_run_tool_call()` uses it (`private.ai_caller_level` dropped). `reports.view` is required above staff so one slipped key never lifts a team member and the hr_payroll template is staff level with its HR and pay pages. Department-level people see an "At this property" note on the overview. Owner decision M5: leave is shown to those who can see it under RLS as its actual type (sickness and maternity included), on every rota view | Implemented; migrations 20261210600000–600200 not applied to the live database |
