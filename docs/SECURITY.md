# Security

_Last updated: 01/12/2026_

## 1. Environment assessment (Phase 0 inspection, 01/12/2026)

| Check | Result |
|---|---|
| GitHub repository `Tanzfinity/fb-hub` | Private ✔. Empty (no commits on any branch). |
| Secrets in repository | None (repository empty). `.gitignore` now excludes `.env*` except `.env.example`. |
| Supabase project "Taventra Hub app" | Healthy, Postgres 17, region **eu-west-1 (Ireland)**. Empty `public` schema, no migrations, no storage buckets. |
| Supabase security advisors | No findings (nothing to lint yet). |
| Supabase plan | **Free** — no paid features (e.g. automated daily backups, point-in-time recovery, no-pause guarantee) **[verify current terms]**. |
| Supabase credentials in dev environment | None present. Phase 1 local development uses a local Supabase stack or, with approval, the remote project's **publishable/anon key only**. |
| Supabase ↔ GitHub integration | Reported as connected by the owner. **Not inspectable from here.** If "deploy migrations on push to production branch" is enabled, merging `supabase/migrations` into `main` will change the live database. Confirm settings before the first merge. |
| Second Supabase project "ai-act-ready" in same organisation | Unrelated to Taventra Hub; occupies the second free-tier project slot. |

## 1a. Phase 1 verification (01/12/2026)

| Check | Result |
|---|---|
| RLS test suite (`supabase/tests/rls_core_test.sql`) | 17/17 passed: cross-tenant reads and writes blocked; self-promotion blocked; managers cannot assign roles more powerful than their own or touch the owner; audit log append-only; `coming_soon` modules cannot be enabled; last owner protected; `anon` has no access; direct organisation inserts blocked |
| Supabase security advisor | 1 expected warning: `create_organisation` is a SECURITY DEFINER RPC callable by signed-in users. **Intentional**: it is the only way to bootstrap an organisation and validates all input itself |
| Browser end-to-end test (Playwright, production build) | Sign-in error, sign-in, onboarding, workspace, settings, duplicate slug, sign-out, and an outsider receiving 404 on another organisation's workspace — all passed; no console errors. Test users and data deleted afterwards |
| Security headers | CSP, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, `X-Powered-By` removed |
| Secrets | Only the publishable key is used (in git-ignored `.env.local`). No service-role key anywhere |

## 1b. Phase 2 verification (01/12/2026)

| Check | Result |
|---|---|
| Phase 2 RLS suite (`supabase/tests/rls_phase2_test.sql`) | 14/14 passed: managers can only invite into roles they fully hold and sites they can access; token hashes unreadable; other organisations can't see or withdraw invitations; wrong-email and unconfirmed-email acceptance refused; links are single use; expired and withdrawn links refused; archived roles unassignable; module availability and dependencies enforced; members without `modules.manage` can't switch modules |
| Core RLS suite re-run | 17/17 passed |
| Browser end-to-end test (`e2e/phase2.spec.ts`) | Passed twice on a production build: organisation setup, locations/departments/outlets, dashboard customisation, custom role with copied permissions, invitation link, invitee sign-in and acceptance, team member sees no Settings, used link refused, role change, suspension → immediate 404. No console errors. Test data deleted afterwards |
| Supabase security advisor | Warnings only for the three deliberate RPCs (`create_organisation`, `get_invitation` — callable without signing in by design, returns data only for a matching secret token —, `accept_invitation`) |

**Invitation design:** tokens are 256-bit random values; only their SHA-256 hash is stored, so a database leak does not reveal usable links. Links are bound to the invited email and need a confirmed account with that address, so a forwarded link is useless to anyone else.

**Live project auth settings to review in the Supabase dashboard (not changed by us):**
- Minimum password length is enforced at 10 characters in the app; set the same in Supabase Auth settings so the API enforces it too.
- Add `http://localhost:3000/**` (and later the production URL) to Auth → URL Configuration → Redirect URLs.
- Supabase's built-in email sender is for testing only and may only deliver to the project's team members; production needs custom SMTP (see BUDGET.md).

## 1c. Phase 3 verification (01/12/2026)

| Check | Result |
|---|---|
| Phase 3 RLS suite (`supabase/tests/rls_phase3_test.sql`) | 15/15 passed: recommended modules on for new organisations; staff can't create or change checklist templates; out-of-range temperature opens a corrective action; offline retries are idempotent and implausible device times refused; staff can't record checks at sites they're not assigned to; completion uses device time and locks the run; published template versions immutable; Action Centre shows corrective actions and resolving needs a note and permission; switching a module off hides (but keeps) its data; task module gating, assignee rules, recurrence and notifications; staff can only create tasks for themselves; handover written by staff, acknowledged once by someone else; SOP drafts hidden from staff, approval publishes, acknowledgement, published text immutable; another organisation sees none of it. Evidence-photo storage policies were reviewed but have no automated test yet |
| Core and Phase 2 suites re-run | 17/17 and 14/14 passed |
| Browser end-to-end tests (`e2e/phase2.spec.ts`, `e2e/phase3.spec.ts`) | Both passed on a production build, including completing a checklist offline and syncing, the out-of-range → corrective action → resolution loop, SOP approval and acknowledgement, handover → task, and 404 for staff on management pages. No console errors. Test data deleted afterwards |
| Supabase security advisor | Warnings only for deliberate RPCs (`create_organisation`, `get_invitation`, `accept_invitation`, `sop_transition`) |

**Evidence photos:** private bucket, images only, 5 MB limit; object paths must start with the organisation ID and the uploader must be a member with Daily Operations switched on; photos are shown through signed URLs that expire.

**Offline data on devices:** unsent checklist answers are stored in the browser's local storage, keyed by user, and removed once sent. They contain only answers (no passwords or tokens). Shared devices should sign out at the end of a shift; this will be covered in pilot guidance.


## 1d. Phase 4 verification (01/12/2026)

| Check | Result |
|---|---|
| Phase 4 RLS suite (`supabase/tests/rls_phase4_test.sql`) | 14/14 passed: modules can be switched on; sign-offs record who signed; team members see only their own records and cannot add certificates; supervisors see their own site's team only and cannot edit; only training managers write courses and drafts stay hidden; assigners can only assign at their sites; learners never read answer keys and wrong answers don't complete training; nobody can mark training completed directly or submit for someone else; a pass completes training and creates an expiring training record; training records can't be edited or deleted, even by the owner; approving a linked procedure assigns the course to its audience; Action Centre shows training due and expiring certificates; switching Staff off hides (keeps) its data; another organisation sees nothing and cannot assign or edit |
| Phase 3 suite re-run (Action Centre and SOP publishing changed) | 15/15 passed (one Q15 sub-check — another organisation starting a checklist run — was not re-run; it touches no Phase 4 code) |
| Browser end-to-end tests (`e2e/phase2–4.spec.ts`) | All three passed on a production build. No console errors. Test data deleted afterwards |
| Supabase security advisor | Warnings only for deliberate RPCs (now also `save_course_draft`, `publish_course`, `submit_training_attempt`, each checking module and permission inside) |

**Personal data (UK GDPR data minimisation):** staff profiles hold only work details. We do not store date of birth, National Insurance numbers, right-to-work documents, bank details or health information; the notes field warns managers not to record sensitive information. Onboarding steps such as "Right to work checked" are reminders only — Taventra Hub does not verify legal compliance. Training records are "in-house training" completions, not accredited qualifications.

## 1e. Access by approval and the public demo (02/12/2026)

- **Creating workspaces:** a trigger on `organisations` checks every new workspace. A workspace can only be created by a platform admin (`private.platform_admins`, managed with SQL only), by someone whose email has an access grant, or through the demo starter. Anonymous sessions can never create ordinary workspaces.
- **Request access form:** the one deliberately public write, through `request_access()`. It accepts at most 3 requests per email and 100 overall per day, and has a hidden spam-trap field. Only platform admins can read the requests (RLS).
- **Demo:** uses Supabase anonymous sign-in. Each visitor gets their own workspace, with the same row-level security as any other. Demo workspaces cannot invite anyone, and expire after 24 hours; the `demo-cleanup` job deletes them within about 15 minutes of that (`private.cleanup_demos()`, 20 demos a run; migration `20270106100060`). Two starts at once by one visitor open the same demo. Anonymous users can convert to a normal account, but still need an access grant to create a workspace.
- **Supabase settings for the owner to switch on:** Authentication, then Sign In / Providers, then "Allow anonymous sign-ins". Adding CAPTCHA (Turnstile) is recommended before wider promotion.
- **Tests:** `supabase/tests/access_demo_test.sql` passed. It covers ungated creation refused, a granted user allowed, anonymous creation refused, demo seeded and reused, demo invitations blocked, and other workspaces invisible to the demo.

## 1f. Redesign Stage C: issues and briefings (02/12/2026)

- **Issue reports:** the reporter is always the signed-in person (forced by trigger; the column is not writable). Staff see only their own reports and those assigned to them; managers with `incidents.manage` see every report at the properties they work at. Only managers can change priority or owner, and an owner must work at that property. Resolution is stamped by the database.
- **Photos:** private bucket `incident-photos`. Uploads only into `{organisation}/{your user id}/`; the report must reference a photo in the reporter's own folder; a photo can be read (signed URL, 10 minutes) only by someone who can see its report.
- **Briefings:** only `briefings.publish` holders can publish, only for properties they work at (every property needs `locations.access_all`). Published text is immutable; only archiving is allowed. Staff acknowledge as themselves, once.
- **Sensitive content:** accident or injury reports may contain health information. Managers should record facts, not diagnoses. The register does not replace RIDDOR or other legal reporting duties, and the interface says so.
- **Tests:** `supabase/tests/rls_stage_c_test.sql` — 14/14, including cross-organisation isolation, spoofed reporters, other-site reporting, photo folder rules, edits to published briefings and duplicate acknowledgements.
- **Staff home:** chosen by permissions only (`isFrontline()`); it is presentation, not a security control.

## 1g. Push notifications (02/12/2026)

- The private VAPID key exists only as a Supabase Edge Function secret entered by the owner; it is not in GitHub, Vercel or the app. The public key is in `src/lib/push.ts`.
- The Edge Function uses the service key Supabase provides to functions; it never reaches the browser or Next.js. It accepts only a notification ID, ignores old or already-sent notifications, and sends only the title and an in-app link.
- `push_subscriptions`: owner-only select/delete; inserts only through `save_push_subscription()` (no anonymous/demo users, https endpoints, max 10 devices per person).
- `notifications.pushed_at` cannot be changed by signed-in users.
- Tests: `supabase/tests/push_test.sql` — 5/5.

## 1h. Department-level access (Stage D, 02/12/2026)

- One rule in SQL (`private.person_can_access_department`) decides department visibility for tasks, handovers, issues, staff records and notification recipients; the app never filters by department as a security control.
- Narrowing only: existing assignments have no department, so no one gained or lost access when this shipped. Reporters, authors, assignees and issue owners always keep access to their own records.
- `departments.access_all` is a permission key like any other; roles are never checked by name.
- A person can work in several departments (22/12/2026): one `employee_assignments` row per property and department, and every department rule (`person_can_access_department`, the set-based `rls_department_assignments` / `rls_manageable_members`, `can_change_assignment`) looks at all of them. A department manager sees someone who works in their department even when that person's main department is another; `set_member_departments()` runs as the caller, so the assignment guard checks each row it adds or removes (no one changes their own departments, a department-limited people manager only adds or removes their own departments). Tests: `supabase/tests/multi_department_test.sql` — 12/12.
- Tests: `supabase/tests/rls_stage_d_test.sql` — 10/10 (department manager sees own department only, cannot create or move work into another department, is not notified about it; duty manager and whole-property supervisor unaffected; department must belong to the task's property; cross-organisation isolation).

## 1i. Reports (Stage E, 02/12/2026)

- `report_operations()` is SECURITY INVOKER: it reads through the caller's RLS, so property and department scoping and module switches apply to every figure. It also refuses callers without `reports.view` or with the Reports module off (42501).
- The CSV route (`/app/[org]/reports/export`) repeats the workspace, module and permission checks, sends `Cache-Control: private, no-store`, and neutralises spreadsheet formulas in cells.
- No new tables; no personal data beyond names already visible to the manager (the CSV holds counts only).
- Tests: `supabase/tests/reports_test.sql` — 7/7.

## 1j. Session checks and the workspace lookup (performance, 02/12/2026)

- Server code and the request proxy verify the session with `supabase.auth.getClaims()`: the access token's ES256 signature and expiry are checked locally against the project's public keys (JWKS, cached). This is the same token PostgREST and RLS trust. A signed-out or deleted user's existing token stays valid until it expires (at most the token lifetime, 1 hour by default); sensitive actions are still enforced by RLS and membership checks on every query.
- `workspace_context()` is SECURITY INVOKER and returns null unless the caller is an active member; it exposes nothing the separate RLS-filtered queries did not. Tests: `supabase/tests/workspace_context_test.sql` — 4/4.

## 1k. Rota (Stage H1, 02/12/2026)

- New tables `shifts`, `shift_claims`, `leave_requests`, `availability`, `rota_people`: RLS on, explicit policies and grants, nothing to `anon`, composite foreign keys keep every row inside its organisation.
- Staff see only **published** shifts at properties they work at, plus their own; managers (`rota.manage`) see drafts for people they can manage (`private.can_manage_member`). Publishing is `publish_rota()` (SECURITY DEFINER, `search_path = ''`, checks `rota.manage` and the property).
- Claims, leave and availability always belong to the caller: `membership_id` is set by trigger from `private.my_membership()`, never from the form. Only the requester can cancel; only a manager of that person (never themselves) can approve or decline.
- Triggers refuse overlapping shifts for one person and shifts at a property the person isn't assigned to. Notifications go through `private.notify()` only.
- Working Time checks are advisory and computed on the server from data the manager can already see; the page says they are not legal advice. No date of birth, pay or other HR data is stored in H1.
- Tests: `supabase/tests/rota_test.sql` — 8/8.

## 1l. Rota planning and swaps (Stage H1b, 02/12/2026)

- New tables `rota_settings`, `rota_templates`, `rota_template_shifts`, `staffing_requirements`, `shift_swaps`: RLS on, explicit policies and column grants, nothing to `anon`, composite foreign keys keep rows in their organisation; department-tagged tables use `private.can_access_department()`.
- Templates and staffing levels are visible to rota managers for properties (and departments) they can access only. Rota settings apply to the whole business, so only managers with `locations.access_all` change them.
- Swaps: the offerer is always the caller (set by trigger), and only for their own published, future shift. Only the named colleague, or someone working at that property, can see and take an open offer. A shift given back must be the taker's own. Only a manager of both people, who is neither of them, approves. Approval re-checks that both still hold the shifts, then moves them under the same overlap and property checks as any shift.
- Moving shifts during a swap uses a transaction-local setting to stop duplicate "shift changed" notifications; it cannot widen access.
- Tests: `supabase/tests/rota_h1b_test.sql` — 7/7.

## 1m. Time and attendance (Stage H2, 02/12/2026)

- New tables `clock_settings`, `clock_pins`, `time_entries`, `time_breaks`: RLS on, explicit grants, composite foreign keys.
  - `clock_pins` has **no policies and no grants**: PINs (bcrypt via pgcrypto) are only reached inside SECURITY DEFINER functions. The Supabase advisor reports this as "RLS enabled, no policy"; that is intentional.
  - The QR code and tablet link are readable only by time managers. The tablet link is stored as a SHA-256 hash and shown once.
- Every clock event goes through `private.clock_do()`, which checks that the module is on, the person is active, works at that property, has `time.clock`, and that the property uses that method. Clocking from a phone also requires the property's current QR code (`clock_action`).
- **Deliberately public:** `kiosk_info` and `kiosk_clock` are executable by `anon`, because nobody is signed in on the tablet.
  - Both need the secret tablet link.
  - `kiosk_info` shows only first names with an initial, and who is in.
  - `kiosk_clock` also needs the person's PIN; five wrong PINs in a row, or ten in 15 minutes whatever is entered in between, pause that tablet, and failed attempts are kept because the function returns instead of raising. Pauses last 2 minutes, then 5, then 15 when they follow one another within an hour (§1au). Attempts lock the tablet's row and are checked one at a time, so a burst cannot get past the pause.
- Staff see only their own time; time managers see their team at properties they can access. Staff cannot insert or change entries. Managers correct with column grants; originals are kept by trigger. Approved entries are immutable, and approving your own entry is refused.
- **Location data (UK GDPR):** recorded only at clock events, never in the background. The person is told on screen each time, on the tablet and on the poster. It is visible only to the person and their time managers; external map services are not used. Customers should cover this in their staff privacy notice, and a DPIA is recommended before a pilot (see §3).
- `Permissions-Policy` changed from `geolocation=()` to `geolocation=(self)` so Taventra Hub's own pages can ask for location (third-party frames still cannot).
- Tests: `supabase/tests/time_attendance_test.sql` — 9/9.

## 1n. Platform admin and suspension (02/12/2026)

- `/admin` is guarded on the server by `requireAdmin()` (signed in + `am_platform_admin()`); non-admins get 404. The UI is not the control: every `admin_*` RPC is SECURITY DEFINER, revoked from `anon`, and calls `private.require_platform_admin()` first.
- Admin RPCs return **metadata only** (names, dates, counts, module switches); there is no route for an admin to read a customer's operational or personal records.
- **Suspension** sets `organisations.suspended_at`; `private.is_org_member`, `private.has_permission`, `private.my_membership` and `private.kiosk_settings` exclude suspended businesses, so RLS locks members out everywhere. `my_suspended_workspace()` only tells a member that their own workspace is suspended.
- `private.platform_audit_log` (not exposed, no grants) records every admin action with the admin's ID, business, action and details.
- Platform admins are listed only in `private.platform_admins` (owner account only). The e2e account is granted admin temporarily while its test runs, then removed.
- Tests: `supabase/tests/platform_admin_test.sql` — 6/6.

## 1o. HR & Pay and two-step sign-in (Stage I, 02/12/2026)

- **Storage:** `private.staff_personal`, `private.pay_rates` and `private.hr_access_log` are in the unexposed `private` schema with RLS on, no policies and no grants. Clients reach them only through SECURITY DEFINER functions (`hr_get_personal`, `hr_reveal_ni`, `hr_save_personal`, `pay_history`, `pay_current`, `pay_set_rate`, `payroll_export`, `labour_cost`, `hr_access_log_list`), executable by `authenticated` only.
- **Who:** the person themselves (own details and own pay, without MFA); others need `hr.view` (details) or `pay.manage` (pay, export, labour cost), the module switched on, **and an `aal2` session** (`private.hr_can()`). Nobody can set their own pay. The HR access log needs `audit.view` plus `aal2`.
- **Properties (29/12/2026):** someone without `locations.access_all` reaches HR details, documents, pay and payroll only for people who work at one of their own properties. Sharing one property is enough, whatever the department. A person lent from another property stays with their own. Somebody with no property is reached only by people with every property. A person's own record is never affected. Every `hr_*` and `pay_*` function about a person must use `private.hr_can_person(membership, permission)`, or `private.rls_hr_people(permission)` for lists and policies, not `private.hr_can()` alone. `payroll_export()`, `payroll_checks()` and the storage policies for staff documents follow the same rule. `hr_property_limits_test.sql` (16/16) lists every such function: a new one fails the suite until it is tried there.
- **Approved time (29/12/2026):** `reopen_timesheet_entry()` is the only way to change it: `pay.manage` with an `aal2` session, a property in reach, never the caller's own time, and a reason. The approved times and break are kept in `time_entry_reopenings` (read by time managers in reach and by the person, written by the function only) and the person is told. `time_corrections_test.sql` 31/31.
- **Encryption:** NI numbers are encrypted with pgcrypto `pgp_sym_encrypt` using a random key stored in Supabase Vault (`hr_field_key`, created by the migration, never in the repository). `private.hr_key()` is not executable by any client role. The database is also encrypted at rest by Supabase.
- **Logging:** every view or change of someone else's record, every full NI reveal, pay view, pay change and payroll export is written to `private.hr_access_log`. The log stores the action and field-change flags, never values.
- **MFA:** Supabase Auth TOTP (free). Enrolment at `/account/security`; challenge at `/verify`; sign-in redirects to `/verify` when the person has a verified factor. The server reads `aal` from the verified session token; the database checks the same claim. Removing a factor requires an `aal2` session (Supabase rule). A person can have up to three named devices, and an owner with only one is asked to add a second (29/12/2026; live 30/12/2026). There are no recovery codes in Supabase TOTP, so losing every device is a support process.
- **Not stored:** bank details, health/sickness data, other special category data, documents (documents are deferred).
- Tests: `supabase/tests/hr_pay_test.sql` — 12/12; `e2e/stage-i.spec.ts`.

## 1p. Leave types, payroll checks and automatic approval (Stage H3a–b, 03/12/2026)
- `leave_types` and `bank_holidays`: rota members read; only managers with `rota.manage` **and** `locations.access_all` change them (organisation-wide). `record_leave()` checks `can_manage_member` and refuses your own leave; leave a manager recorded can only be withdrawn by a manager of that person.
- No sickness type and no reason field for absences: health information is special category data and is not collected (owner decision "collect less").
- `payroll_checks()`, `labour_cost_actual()` and the new `payroll_export()` need `pay.manage` with an `aal2` session (`private.hr_can()`); `labour_cost()` and `labour_cost_actual()` also need access to the property (`can_access_location`, from 26/12/2026); figures are totals or per person for the payroll provider only. The CSV route refuses (409) while any blocking check remains.
- `time_entries.auto_approved` has no client grant; only the clock-out path of the timesheet trigger sets it, and only when the property has switched automatic approval on. `add_time_for_shift()` needs `time.manage` for the property and `can_manage_member`, refuses your own shift and shifts already timed.

## 1q. Availability approval, workforce reports and birthdays (Stage H3c, 03/12/2026)
- `availability.status` and the decision columns have no client grant: the insert trigger sets `pending` or `approved` from the organisation's setting, and only `decide_availability()` changes them. It needs `rota.manage` and `can_manage_member` for each entry and refuses your own. The rota, suggestions and Working Time checks use approved entries only.
- Report functions are `SECURITY DEFINER` with `search_path = ''`: `attendance_summary()` and `overtime_summary()` need `time.manage` at the property (`require_time_manager`) and only include people the caller can see (`can_view_member`); `labour_cost_breakdown()` and `pay_rate_changes()` need `pay.manage` with an `aal2` session, and viewing pay changes is written to the HR access log (no values); `team_leavers()` needs `staff.view` and `locations.access_all`, because a removed person no longer has a property or department to check.
- Attendance figures carry fair-use wording and are never used for automatic decisions about anyone.
- `birthdays`: opt-in, day and month only (no year), set and removed only by the person (`membership_id` comes from the trigger); colleagues in the same organisation can read them. `workforce_h3c_test.sql` covers all of the above, including cross-organisation isolation.

## 1r. Department rotas and training shifts (Stage H4, 03/12/2026)
- Planning rule `private.can_manage_department(org, loc, dept)` (`SECURITY DEFINER`, `search_path = ''`): true with `locations.access_all` or `departments.access_all`, or an assignment at that property with no department or that department. Unlike `can_access_department`, a property-wide record (no department) needs whole-property access. It gates manager reads of drafts and all writes on `shifts`, `rota_template_shifts` and `staffing_requirements`, and which drafts `publish_rota()` publishes. Staff read access to the published rota is unchanged.
- `shift_before_write()`: when a department-limited rota manager (no access-all permission, no whole-property assignment) names someone on a department's shift, the person must be able to access that department (`person_can_access_department`). Claims and swaps keep their own checks.
- `shifts.is_training` is writable only through the manager shift policies. Pay functions stay behind `hr_can('pay.manage')` (aal2). `training_report()` needs `rota.manage` and returns only departments the caller plans; the pay column is filled only with `hr_can('pay.manage')`, and then the view is written to the HR access log (no values). `rota_h4_test.sql` covers the rule, a second assignment, publishing, staffing levels, the person check, the training split in all cost functions and cross-organisation isolation.

## 1s. Allergens (Phase 5a, 03/12/2026)
- All allergen tables have `organisation_id`, RLS, explicit policies and column-level `GRANT`s; nothing for `anon`. Reading needs `private.module_member(org, 'allergens')`; writing needs `allergens.manage`.
- **Head Chef only (owner decision 03/12/2026, migration `p5a_head_chef`):** `allergens.manage` and `allergens.approve` belong only to the system role **Head Chef**. No other role holds them, and nobody can grant them to a custom role (the `role_permissions` insert policy requires the granter to hold the permission, and the owner does not). Everyone else — owners and managers included — reads the approved information, confirms reading it and prints the chart. Owners and admins hold `allergens.assign`, which `private.holds_all_role_permissions()` treats as enough to invite someone as Head Chef or change a member's role to Head Chef; it gives no write access to allergen data. The UI's `assignable` role check (`src/core/tenancy.ts`) mirrors this rule.
- Approval runs only in `allergen_approve()` (`SECURITY DEFINER`, `search_path = ''`): `private.can_approve_allergens()`, which is `allergens.approve` (Head Chef). It refuses sub-recipes, empty dishes and any dish with an ingredient allergen still "Not checked". A person must tick a confirmation in the form; nothing is approved automatically.
- `allergen_dish_versions` has no `UPDATE`/`DELETE` grants (immutable). Approval columns and `checked_by`/`checked_at` cannot be written by clients (trigger). Any change to an ingredient, recipe line, sub-recipe, cross-contact or dish details marks affected approved dishes "Needs review"; staff keep seeing the last approved version.
- Read confirmations: insert only as yourself, only for a dish's current approved version. Managers with `allergens.manage` can see who confirmed.
- Spec sheets: private bucket `allergen-specs` (10 MB; PDF, JPEG, PNG, WebP), path `org/ingredient/uuid.ext`; upload needs `allergens.manage` and an existing ingredient in that organisation; viewing uses 10-minute signed URLs. The server action only accepts a path in that ingredient's own folder. Removing or replacing a sheet deletes the old file (`20261223270000`, live): the delete policy needs `allergens.manage` and refuses a file any ingredient still refers to.
- Wording follows docs/ALLERGEN_SOURCES.md §8: "Contains / May contain", approver and date, and "Always check with the kitchen or a manager… Do not guess." No "safe" or free-from wording anywhere.
- Tests: `allergens_test.sql` 11/11 (seeding and validation, staff and cross-organisation isolation, suggestion through a sub-recipe and cross-contact, Head-Chef-only approval — owner, department manager and staff refused — immutability, change control and re-approval notice, read confirmations, loops and archive blocks, storage, and A11: no other role holds the allergen permissions, the owner cannot write allergen data or grant the permissions to a custom role but can appoint and invite a Head Chef). `rls_phase3_test.sql`, `rls_phase4_test.sql`, `rls_stage_c_test.sql` and `access_demo_test.sql` re-run after `action_items()` changed; `rls_core_test.sql` 17/17 and `rls_phase2_test.sql` 14/14 re-run after the role guard changed (P13 now uses Rota → Time & Attendance, because Allergens no longer depends on Menu Knowledge). `e2e/phase5a-allergens.spec.ts` (the owner appoints Sam as Head Chef; Sam does all allergen work; the owner is read-only), with `phase2` and `stage-d` re-run.

## 1t. Showcase demo account (03/12/2026)
- One shared sign-in (`demo@fbhub.test`) for prospective customers, created directly in the database. Its password is never committed; the owner holds it. It has no access grant, so it cannot create other businesses, and invitations are blocked in demo organisations (existing rule).
- The demo organisation is `is_demo = true` with no expiry, so `private.cleanup_demos()` never deletes it. Every page shows a "Demo account" banner.
- **Demo-only exception:** the demo's Owner role also holds `allergens.manage` and `allergens.approve`, so visitors can try the Head Chef's work. Real organisations keep the Head Chef-only rule (§1s).
- HR, pay and finance are open in demos without two-step sign-in, with made-up records (owner, 30/12/2026). **One rule:** `private.two_step_ok(organisation)` in the database and `twoStepOk(ws)` in the app: an `aal2` session, or `organisations.is_demo`, which nobody who signs in can set. Wherever this document says that something needs an `aal2` session for a business, it means this rule. People who only use demos are never asked for the code (`private.two_step_owed()`).
- **The shared example is read-only** for staff records, pay, finance and bills (`private.shared_demo_read_only()`, trigger `aa_shared_demo`; tests fail when a new table lacks it), its one case stays closed and the public can't open its job page. No demo can hold a key or a live connection (`private.demo_stays_inside()`).
- **Demos given by the owner** (30/12/2026, live the same day): only a platform administrator with a two-step code creates one, checked in the database. The personal link holds 256 random bits; only its SHA-256 is kept. It stands after `#` in the address, so it reaches no server log or referrer (it can stay in the browser's own history), then in an httpOnly cookie for `/demo` for a day. There is no limit on tries; the length is what protects it. Whoever holds the link sets the password, so the owner sends it to the right person; an address that already has an account can't be taken over. After a new link, somebody already inside a copy can stay until the access token runs out (usually up to an hour). A given demo has nothing public. At the end every read and write closes for all of its people.
- The 69 sample people have no password and use the reserved `.test` domain, so nobody can sign in as them and no email is ever sent to them. All names and data are fictional.
- Food safety records in the demo (added 03/12/2026, builder only) are created through the normal triggers as each fictional person, then back-dated by the platform; `private.demo_food_safety()` and `private.demo_resolve_action()` have no grants. Real organisations cannot back-date records (§1v).
- **Never a real business** (`20270113100150`, live 29/12/2026; before it, a rebuild deleted every business the demo sign-in was a member of). The builder deletes only organisations with `is_demo`. If the demo's address belongs to a real business, or the sign-in is a member of one, it stops before it deletes anything and says what to do. A trigger on `memberships` refuses that sign-in in any real business, on every way in: an invitation, a second workplace, a new business, or a membership that is switched on again. Tests: `showcase_demo_test.sql` S9 to S12.
- Visitors share one workspace: what one changes, the next sees, and they can delete things (the Owner role can even delete the organisation). `private.build_showcase_demo()` rebuilds it from scratch; it has no grants and is run by the platform team only.

## 1u. Set-based RLS checks (03/12/2026, performance)
- Policies used to call helpers such as `private.can_view_member(membership_id, …)` with the row's own columns, which Postgres cannot cache: 10–20 nested `SECURITY DEFINER` calls per row. They now test the row against a list worked out once per statement (`private.rls_*` set-returning helpers). Each replacement is the same condition written as a set and wrapped in `COALESCE(…, false)`, so NULLs and `NOT` behave as before.
- `private.rls_rewrite()` makes the change mechanically, and only where every argument is a plain column. Policies with computed arguments (storage paths, `role_permissions.permission_key`, `shift_swaps`) are unchanged.
- Evidence [V]: (1) about 13,400 comparisons of each old helper against its rewritten form, for all 73 users plus a signed-out session, across every organisation, location, department, membership and policy permission or module key: 0 differences. (2) The rows each user can see in all 71 RLS tables, hashed before and after inside a rolled-back transaction, for owner, general manager, duty manager, Head Chef, department manager, supervisor, team member and other businesses' users: 0 differences. (3) `rls_core_test` 17/17, `rls_stage_d_test` 10/10.
- **Rule for new policies:** write checks as `organisation_id IN (SELECT private.rls_permission_orgs('…'))` (or the other `rls_*` helpers), not `private.has_permission(organisation_id, …)` on row columns, or run the new policy through `private.rls_rewrite()`.

## 1v. Food safety records (Phase 5b, 03/12/2026)
- Five new tables (`fs_*`), each with `organisation_id`, RLS, explicit policies written with the set-based helpers (§1u) and column-level `GRANT`s; nothing for `anon`. Reading needs the `food_safety` module and access to the property; recording needs `food_safety.record` (or `manage`) and access to the property; setting up equipment and cleaning tasks needs `food_safety.manage`.
- Records are evidence: temperature logs, deliveries and cleaning sign-offs have no `UPDATE` or `DELETE` grants for anyone, owners included. `recorded_by` / `signed_by` and the times are set by triggers, so they cannot be back-dated or attributed to someone else. Limits are copied onto each reading.
- Out-of-range readings and anything other than an accepted delivery open a corrective action inside the same insert (trigger), so a record cannot be saved without its action. A late cleaning sign-off needs a note and is marked late; future periods and periods more than 7 days past are refused.
- `fs_cleaning_schedule()` is not `SECURITY DEFINER`: it reads through RLS as the caller.
- Food safety issues: the category is required, and the form tells staff not to record a guest's health or contact details ("collect less").
- The records page only gathers what was recorded and says it is not a certificate. No wording says the business is compliant or food is safe.
- Tests: `food_safety_test.sql` 12/12 — module off (F1), only managers set up equipment (F2), server-set who/when and copied limits (F3), out of range opens an action and notifies (F4), immutability for owners too (F5), property isolation (F6), deliveries (F7), cleaning periods (F8), missed and late (F9), archived items and fixed frequency (F10), issue categories (F11), cross-organisation isolation (F12). `rls_stage_c_test.sql` 14/14 and `rls_phase3_test.sql` 15/15 re-run (incident reports and `action_items()` changed). Security advisor: nothing new. `e2e/phase5b-food-safety.spec.ts` passes.

## 1w. Food safety hardening (Phase 5c, 03/12/2026)
- **Device times:** offline records keep the time they were made. The database accepts a client time only through `private.fs_device_time()`: not more than 5 minutes ahead (refused, so a wrong clock cannot post-date records) and not more than 72 hours old (refused, so old records cannot be slipped in), and never later than the server's time. Who made the record is still set by the server. The same window was already used for checklist answers (Phase 3).
- **Device outbox:** records waiting on a device are kept in `localStorage` per user (`fbhub.fs-outbox.v1.{user}`) and contain readings, notes and ids, no personal data about others. Each has a client id, so a replay is saved once (unique index; the action treats a duplicate as success). Photos are never queued.
- **Photos:** private bucket `food-safety-photos` (5 MB, JPEG/PNG/WebP). Uploads only into `{org}/{own user id}/` with the module and a record permission; a record's `photo_path` must be in the caller's own folder (trigger), so nobody can attach someone else's file. A photo can be viewed only if a record the viewer can see refers to it; links are signed for 10 minutes. Owners can see and delete photos no record refers to (left after a deletion).
- **Countersigning:** a separate append-only table, one countersignature per checklist, never by the person who completed it, only on completed runs; who, when and property set by trigger; audited.
- **Retention:** `fs_purge_expired()` is the only way to delete food safety records. It is `SECURITY DEFINER` with `search_path = ''`, checks `org.manage` and the module itself, refuses when no period is set, and writes an audit entry with the counts (not the records). The page asks for an explicit confirmation. No scheduled job runs it (owner decision 03/12/2026: no automatic deletion).
- Tests: `food_safety_5c_test.sql` 9/9 — device times (G1), offline sign-off on time and late rules (G2), photo path rules (G3), storage upload and viewing (G4), countersign rules (G5), Action Centre item, single countersign and immutability (G6), retention permissions and bounds (G7), dry run, deletion, photo clean-up and audit (G8), cross-organisation isolation (G9). `food_safety_test.sql` 12/12 re-run. Security advisor: nothing new apart from the expected notice that signed-in users can execute `fs_purge_expired` (it checks the owner permission itself, like the other `SECURITY DEFINER` functions).

## 1x. Rota versions, overrides and the board (R1–R3, 03/12/2026)
- **Unannounced changes stay with managers.** A change to a published shift is saved with `changed_since_publish` and the last published version kept in `published_version`. Staff pages (My shifts, staff home, the staff rota) show the published version (`asAnnounced()` in `src/modules/rota/announced.ts`); the staff RLS policy on `shift_history` only returns entries that were announced and not withdrawn (`withdrawn_at is null`).
- **Saving the board** goes through `reviewRotaChanges()`: authenticate → workspace → module → `rota.manage` → Zod → reload the rota and check every change on the server (the browser's checks are only a preview) → one transaction (`apply_rota_changes`, `SECURITY INVOKER`, so RLS applies). The client cannot skip a blocked check or an override reason; overrides need `rota.override` and are append-only (`rota_overrides`, no update or delete grants).
- **Privacy on the board:** staff never receive other people's job titles, contracted hours, employment type or labour cost; labour cost needs `pay.manage` plus an `aal2` session as before.
- Nothing is published or notified automatically; publishing and reverting each need an explicit confirmation.
- Tests: `rota_versions_test.sql` 11/11.
- **Staff tags** (R4) are visible only to people with `rota.manage`; tagging is limited to the people a manager plans for (`rls_manageable_members`). The board passes tags to managers only. Tests: `rota_tags_test.sql` 5/5.
- **Build week and import** (R6): the proposal actions only read (under RLS) and return shifts to the browser; everything is saved through the same reviewed `apply_rota_changes` path, so the checks and override rules apply. Imported files are limited to 1 MB / 500 rows, parsed in memory (CSV or the first .xlsx sheet with `exceljs`) and never stored; people are matched only among those at the property the manager can see. The Excel export writes plain values, never formulas. **Regular shifts** are visible to the person and the managers who plan them. **Timesheets from the rota** are created by a `SECURITY DEFINER` function that re-checks `time.manage`, the property and each person, and skips any shift with time already linked or overlapping. Tests: `rota_regular_test.sql` 8/8.
- **Planning calendar** (R5): opening hours, time bands and events/blackouts are readable by everyone at the property; budgets, forecasts (including sales figures) and manager comments only by rota managers at that property (set-based `private.rota_managed_locations()`). Only a comment's author can remove it. **Week locks** are enforced by a trigger on `shifts`, so no route (board, quick actions, functions running as the user) can change a locked week; locking and unlocking need `rota.lock`. Tests: `rota_calendar_test.sql` 9/9.

## 1y. Action Centre owners, snooze and escalation (Phase 6A, 04/12/2026)
- **What people see is unchanged:** `action_centre()` is `SECURITY INVOKER` and reads `action_items()`, so every item still passes the caller's own permissions, module, property and department rules. Owner and snooze come from `action_item_states` under RLS (`actions.manage`, or the item's owner).
- **Changing an item** goes through `set_action_item()` (invoker): `actions.manage` is required and the item must be visible to the caller right now, otherwise it is refused. A trigger only allows owners who hold `actions.manage` in that organisation and snoozes of up to 7 days. Server actions follow authenticate → workspace → permission → Zod → RPC.
- **Escalation sweep** (`private.action_escalation_sweep()`, run by pg_cron as the database owner): for each person with `actions.escalations` it switches to the `authenticated` role with that person's claims and reads `action_centre()`, so alerts never include items that person could not see; it resets the role afterwards. Alerts are deduplicated in `private.action_alerts` (no grants) and pruned after 30 days. Demo workspaces are skipped.
- Notifications are still created only through `private.notify()`.
- Tests: `action_centre_test.sql` 9/9 (escalation, settings RLS, team members refused, take/assign/notify once, snooze, cross-tenant, rota items for managers only, sweep alerts once and resets the role, grants).

## 1z. Management reports (Phase 6C, 04/12/2026)
- `report_labour()` and `report_food_safety()` are `SECURITY INVOKER` with `search_path = ''`: every figure is aggregated from rows the caller can already read under RLS (budgets and forecasts only where they manage the rota, clocked time only where they manage time, food safety records only at their properties). Both require the Reports module and `reports.view`, refuse periods over ten years and are not granted to `anon`. Aggregating in SQL avoids the 1,000-row API limit.
- Labour **cost** is not in these functions. The page reads it from the existing `labour_cost_breakdown()` (pay functions: `pay.manage` and a two-step sign-in), and only for periods of up to 93 days. Without the two-step sign-in the card says cost is hidden.
- The property comparison calls `report_operations()` once per property the person works at (at most 12), each applying the same access rules.
- The food safety summary is labelled as a summary of records, not a hygiene rating or proof of compliance.
- Tests: `reports_p6c_test.sql` 8/8 (figures, pro-rata budgets, a single-property manager sees nothing for another property, today not counted against equipment checks, team members refused, period limit, module gating, cross-tenant and anon).

## 1aa. Assistant (Phase 8A, 04/12/2026)
- Tables `ai_settings` and `ai_requests`: RLS on, select only for signed-in users (settings: module enabled; requests: your own, or all with `assistant.manage`); every write goes through SECURITY DEFINER functions with `search_path = ''` that check the module, the permission for the kind of question and property access (`assistant_test.sql` 12/12, including cross-business isolation).
- SOP search is SECURITY INVOKER and returns only published current versions, so it never widens access.
- The AI key (`ANTHROPIC_API_KEY`) is server-only (`live.ts` imports `server-only`), not set anywhere today, never committed; the browser never calls the AI service. Without it the server refuses live mode.
- Live use is capped per business by a monthly limit enforced in SQL; questions are capped at 500 characters; prompts tell the model to use only the given records and never make allergen-safety or compliance claims, and allergy-safety questions never reach it.

## 1ac. Module plans and department allocation (05/12/2026)
- Access to a module needs an active grant, the module switched on and, for department-scoped modules, the person rule; this is evaluated in SQL (`module_enabled`, `module_member`, `rls_module_orgs`), so the ~155 existing policies and the server guards follow it without edits. The grant check runs once per statement (set-based), not per row.
- Switching on an ungranted module is refused by the `organisation_modules` trigger ("This module is not in your plan."); the Settings action checks first too. UI visibility is not the control.
- Grants, plans and grant endings are written only by `admin_*` SECURITY DEFINER functions (`search_path = ''`) that check `private.platform_admins` and log to the platform audit log. Members with `modules.manage` can read their own business's grants; `anon` has nothing.
- `department_modules` is read by members of the business and written only by `set_department_modules()` (needs `modules.manage`, refuses another business's department and people modules, writes an audit log row).
- Notifications about a module are not created for people who cannot open it (`private.notification_kind_modules`).
- Ending a grant hides the module's data but keeps it; granting again brings it back.
- Tests: `module_plans_test.sql` 15/15 (grants, dates and the clock change, plan plus extra, archived departments, dependency refusals, person rule, cross-business and anon isolation); e2e `module-plans.spec.ts`.

## 1ad. Hotel PMS: Guestline RezLynx (06/12/2026)
- **Only counts are kept.** RezLynx replies contain guest names, contact details, booking references and costs. The `pms-sync` Edge Function counts in memory and writes only daily counts; nothing else reaches a table, a log, an error field or the browser, and raw XML is never stored or logged. Errors are fixed codes (`auth`, `timeout`, `fault`) shown with fixed wording.
- **Credentials:** the password is encrypted with `extensions.pgp_sym_encrypt` under one Vault secret (`pms_credential_key`, the HR `hr_field_key` pattern) in `private.pms_credentials`, which no API role can read. It is write-only: setting or replacing it needs `pms.manage` **and** an `aal2` session (`private.session_is_aal2()`); the form never shows it back ("Password saved", "Replace password"). Disconnecting deletes it. No signed-in `pms_*` function returns data (`pms_test.sql` T06–T07).
- **Endpoint allow-list:** the RezLynx address is chosen from `private.pms_endpoints` (a migration; one entry, `developers.azure-api.net` `/rezlynx-web-service/`), never typed in, so a manager cannot point the function at another host (T08).
- **Job claim:** `pg_net` calls `pms-sync` with a job ID only, and the function runs without JWT verification (pg_net sends no token), like `send-push`. It trusts nothing in the request: `public.pms_claim_job` (service role only; execute revoked from public, anon and authenticated) hands out the connection and decrypted password once, for a queued, unclaimed job under 5 minutes old whose connection is still enabled and live with a password. A caller who knows an ID but has no claimable job gets `{skipped: true}`. `pms_write_figures` and `pms_fail_job` accept only a claimed, unfinished job, within 15 minutes (`pms_sync_test.sql` T03–T07). The function logs job IDs, outcomes and counts only.
- **Remote input:** fast-xml-parser 4.5.7 with entities off; replies with a DOCTYPE or over 5 MB are refused (4.5.7 fixes the parser's critical and high advisories; the 5 MB cap bounds the remaining moderate validator advisory).
- **Access:** tables have RLS with set-based helpers (`rls_module_orgs('pms')`, `rls_permission_orgs`, assigned locations), select-only grants, nothing for `anon`; Sync now is limited to once a minute per property. Practice mode never contacts Guestline. The demo and /demo sandboxes use practice mode only.
- **Unfinished syncs:** a job never claimed within 5 minutes (lost call, function address unset, function error before the claim) or claimed and not finished within 15 minutes (worker killed) is closed by `private.pms_expire_jobs()` at the start of each hourly queue and alert run, and the connection is marked as failed (`fault` or `timeout`) unless a good sync has happened since; the 3-hour alert then follows (`pms_sync_test.sql` T11–T12).
- **Known gaps (deferred minors):** anyone can call the function URL (it does nothing without a claimable job; body size not yet capped); live mode is unproven until a hotel provides credentials.

## 1ae. Integration webhook intake (08/12/2026; not applied to the live database)
`public.integration_webhook_intake(provider, connection, delivery_id, timestamp, signature, event_type, body)` is SECURITY DEFINER (`search_path = ''`) and executable by `anon` and `authenticated`, so a vendor can post to `POST /api/integrations/webhooks/[provider]/[connectionId]` without a session. It is on the deliberate anon list in `catalogue_test.sql`. Final definition: migration `20261209400300`; suite `integrations_framework_test.sql` (18/18, local PostgreSQL 16).
- **Database kill switch first.** Unless `private.app_settings` `integrations_enabled` is exactly `on` (absent means off), the function stores nothing and answers `disabled`. The same answer comes when the provider is not enabled, does not take webhooks, or is a mock while `integrations_allow_mocks` is not `on`. Neither `anon` nor `authenticated` can read or write `private.app_settings`. This switch, not the app's `INTEGRATIONS_ENABLED` flag, is the real gate, because the function can be called through the API directly. It covers intake only.
- **Format and time before any lookup.** The delivery id must match `^[A-Za-z0-9_-]{1,128}$` (also a table constraint), the event type `^[A-Za-z0-9._:-]{1,80}$`, the body at most 256 KB, the signature 64 hex characters (an optional `sha256=` prefix is ignored); otherwise `bad_request`. A timestamp more than 300 seconds either side of the database clock gives `stale`.
- **Signature.** HMAC-SHA256 with the connection's webhook secret (Vault) over `timestamp LF delivery id LF event type (or empty) LF body`. None of the first three fields can contain a newline, so the field boundaries are fixed and the event type is signed. The expected and given values are compared through their SHA-256 digests, so the comparison time says nothing about the secret.
- **One answer for every connection or signature failure.** Unknown connection, wrong provider, inactive connection, no webhook secret and a bad signature all return `rejected`; the reason goes only to the database log (`RAISE LOG` with provider, connection id and reason, never a secret, signature or body). A valid delivery is stored once (`stored`; a repeated delivery id gives `duplicate`), and its payload is never granted to API roles and is dropped once processed.
- **Known gaps, pre-activation (ACTIVATION.md §1):** there is **no rate limit yet** on the route or the function. Each call does a little work, a rejected call stores nothing but writes a log line, and only an active connection with a secret reaches the Vault read and HMAC, so timing still tells that case apart. An edge rate limit (with any cost approved by the owner) is required before any real provider is switched on. Other pre-activation items: no grace period on webhook-secret rotation; Vault update and delete unproven on real Supabase (the local harness stores Vault secrets in plain text).

## 1af. AI Core (08/12/2026; not applied to the live database)
Full detail in `docs/AI_CORE.md`; suite `ai_core_test.sql` (21/21, local PostgreSQL).
- **Reads as the person.** The eight Level 1 tools call existing RLS-protected reads with the signed-in person's client; there is no service-role client. A refused tool returns an explicit `not_permitted` result. Data classes `hr_pay` and `health` cannot be registered in code and are refused by `private.ai_core_tools`.
- **Only the server writes the audit.** `ai_runs`, `ai_tool_calls` and `ai_proposals` are select-only to API roles; writes go through definer functions (`search_path = ''`) that require the run key `ai_run_begin` returned, and check tool names, order, provider, model and cost. Rows are immutable once closed; stale runs close after 15 minutes; everything is purged after 90 days.
- **Live needs a server-held proof.** `ai_run_begin` refuses a live run unless the SHA-256 of `AI_CORE_RUN_SECRET` matches `private.ai_server_secret` (no grants, no policies; empty today, so live fails closed). Live SOP answers check the same proof with `ai_live_proof_ok`. A refusal raises `AIP01` and the app answers in practice mode. The logger redacts run keys and proofs.
- **Role-aware tools (09/12/2026; one level rule since the stream S review, see §1ai).** Every tool declares a minimum workspace level (management, department, staff), checked on top of its permission. The level comes from ONE SQL rule, `private.workspace_level(org)` (20261210600200), which `workspace_context()` returns as `ws.workspaceLevel`; the AI reads that value as it is (`resolveDepartmentScope`, `scope.test.ts`) and `ai_run_tool_call()` checks the same function before it records an `ok` tool call. The code no longer works out its own level or takes the lower of two (`private.ai_caller_level` was dropped). Management needs `reports.view`, a management-grade key and no department limit; department needs `reports.view`, a management- or supervisor-grade key and a department the person runs. So one slipped permission never lifts a team member above staff, and labour and certificates are never offered below management even to someone holding their permission. Two or more slipped keys can raise the level: it is an extra layer on top of permissions, the property boundary and RLS, not a replacement for them. Known limit: in the AI filter, a no-department assignment counts as every department at all the person's properties; RLS still checks per property. Department-scoped tools (`incidents_open`) filter to the person's departments and the policy refuses a result holding another department's row. The four staff tools (`my_shifts`, `my_tasks`, `my_requests`, `procedures_for_me`) narrow every query to the person and filter again in code. Tests: `src/core/ai/eval/role-aware.test.ts` (which also checks no AI or assistant source names the service role), `src/core/ai/eval/role-level.test.ts` and `staff-wiring.test.ts` (levels from the rule's test mirror `eval/level-rule.ts`, never set by hand), and `supabase/tests/workspace_level_test.sql`.
- **Model output is untrusted.** Tool results are fenced against prompt injection; a figures guard removes numbers that cannot be traced to a tool result and downgrades uncited statements to "unknown". The guard is a heuristic (it can be evaded by figure-free wording or a real value attached to the wrong subject), so answers stay labelled and cited and the Copilot only informs (Level 1).
- **Known gaps:** a Copilot user can start practice runs directly (cost 0, attributed to them, rate-limited); unmasked personal-labelled titles reach the model once live (DPIA, COMPLIANCE_CHECKLIST 14.6).

## 1ag. Leave and unavailability requests v2 (10/12/2026; not applied to the live database)
Suite `leave_requests_v2_test.sql` (32/32, local PostgreSQL 16).
- **Requests change only through functions.** `request_leave`, `request_unavailability`, `withdraw_request`, `decide_request`, `request_clarification`, `respond_clarification` and `cancel_leave` are definer functions (`search_path = ''`) that check the caller themselves; unknown, foreign and out-of-scope ids get the same refusal. Signed-in users have no UPDATE on `leave_requests` and no UPDATE or DELETE on `availability`. The before-write triggers enforce the same rules for any writer: an update must come from a request function, may change only the status, the notes and the decision fields; the person may withdraw an open request or cancel approved leave they asked for before it starts; only a manager who can manage the person (never their own) decides, asks, cancels or writes a note; `decided_by` / `decided_at` are set by the trigger. Foreign-key actions may still clear references. Direct INSERT of a staff request stays granted and goes through the same trigger checks as `request_leave` (type, dates not in the past, at most 61 days, overlap under a per-person advisory lock). Paid hours (`hours_per_day`, read by `private.paid_leave_days`) are always set by the trigger on that path: the part day's length, or null for the normal day; any value the requester sends is overwritten (V24–V27).
- **Internal notes stay with managers.** `internal_note` has no column SELECT grant on either table; managers read it from internal `leave_request_events`, which RLS hides from the person and from a manager's own requests. It never goes into notifications, business events or AI tools, and the generic audit trigger leaves it out (`private.audit_row_change` takes redacted column names; existing audit rows were scrubbed), because `audit_logs` is readable by every `audit.view` holder, who may be the requester.
- **Subject access export (v3, owner decision 09/12/2026).** Internal notes are disclosed to the person on a subject access request. `public.leave_request_history_export` returns them only to `people.manage` holders who can manage that person (never for their own membership), and writes an `audit_logs` export row (kind `leave_history`, person, row count, no contents) in the same transaction (V31, V32). The CSV route only formats what the function returns.
- **Manager-recorded leave (v3).** `record_leave` and `record_leave_with_shifts` run the staff overlap check under the same advisory lock (V28). `leave_record_warnings` (rota managers in scope, never themselves) reports unavailability and department cover. The server actions refuse to record while a warning is unconfirmed; the database blocks only the overlap (V29, V30).
- **Notifications** go only to `private.leave_request_managers` (rota managers in the person's departments or locations); their titles say "leave", not the type.

## 1ah. Holiday by contract, sickness and absence (10/12/2026; not applied to the live database)
Suite `leave_contracts_test.sql` (15/15, local PostgreSQL 16).
- **Contract fields** (`rota_people.holiday_basis`, `working_days`, `leave_hours`; `rota_settings.rolled_up_holiday_pay`, `holiday_pay_period`) are column-granted and written under the existing rota-manager policies; staff cannot change them (LC1).
- **Entitlement facts** come from one definer function, `leave_entitlement_facts` (`search_path = ''`): the caller themselves, or rota managers over people in `private.rls_manageable_members('rota.manage')`; other departments, other businesses and anon get nothing (LC3). It returns hours and dates, never pay.
- **Sick reports.** `report_sick` writes through the normal staff insert, so the `leave_before_write` checks and notifications apply; the trigger allows the manager-only sick type only when the function's transaction flag is set, and always makes it pending. `set_sick_return` (the person, or a manager who can manage them, never their own) may change only `ends_on` of an open or approved sick record, under the per-person lock and overlap check (LC9–LC10). No reason, note or health field is accepted.
- **Pay figures** (`payroll_export` holiday basis, rolled-up holiday pay, sick days and SSP estimate) stay behind `pay.manage` and an `aal2` session in the business itself (LC14). `private.statutory_pay_rates` has RLS on and no grants (LC13).
- **Absence report.** `absence_report` needs `rota.manage`, returns only people in the departments the caller manages (set-based helper), never the caller, approved records only, at most 366 days, and no score (LC15).

## 1ai. Workspace levels: one rule (stream S review, 09/12/2026; not applied to the live database)
Suite `workspace_level_test.sql` (7/7, local PostgreSQL 16).
- **One rule, one place.** `private.workspace_level(org)` (SECURITY INVOKER, `search_path = ''`, `auth.uid()` only, permissions and assignments, never role names) decides the level. `workspace_context()` returns it, the app reads `ws.workspaceLevel` only, and `ai_run_tool_call()` uses it (review I2, M1). It only ever describes the caller; signed-in people can execute it (workspace_context is invoker), anon cannot (WL7).
  - **management:** `reports.view` AND a management-grade key (`org.manage`, `people.manage`, `staff.manage`, `rota.manage`, `checklists.manage`, `food_safety.manage`, `maintenance.manage`, `housekeeping.manage`) AND not limited to departments (`locations.access_all`, or an assignment with no department). `departments.access_all` alone does not count (owner decision I1).
  - **department:** `reports.view` AND a management- or supervisor-grade key (`tasks.manage`, `incidents.manage`, `actions.manage`, `actions.resolve`, `briefings.publish`, `handovers.acknowledge`) AND the person runs at least one department (`private.workspace_managed_departments`, the `can_manage_department` set under the caller's RLS).
  - **staff:** everyone else. `people.view` and the Settings keys open Settings but never set the level (review M4). `managed_department_ids` is empty at staff level. The hr_payroll template (no `reports.view`) is staff level and keeps its HR and pay pages through `hr.view` / `pay.manage` and aal2.
- **Level matrix** (review-s fixture; WL1/WL2): owner → management; department manager (Kitchen) → department; department manager or GM with a whole-property assignment → management; general manager assigned to one department → department; general manager with no assignment (no property visible) → staff; supervisor (department or whole property) → department; hr_payroll → staff; `departments.access_all` + `briefings.publish` only → staff; `reports.view` + `people.view` → staff; `departments.access_all` + `reports.view` + `tasks.manage` → department; `reports.view` + `rota.manage` (Kitchen) → department; duty manager (whole property) → management; team members → staff; a person in two businesses gets each business's level only.
- **Notifications match reviewers.** Everyone `private.leave_request_managers` tells about a request holds `rota.manage` and can manage the person, which is the same rule `decide_request` uses. With the stock roles all of them are above staff level (WL4). A custom role with `rota.manage` but no `reports.view` would still be told and could still decide (permission-based), while getting the staff home; nothing was widened for that case.
- **Cover counts (review I1).** `leave_record_warnings().team_off` counts only colleagues in `private.rls_manageable_members('rota.manage')`, so a Kitchen manager recording for a Kitchen + Bar person no longer learns how many Bar-only people are off (WL5; migration 20261210600000).
- **Recorded leave re-checks the caller (review M2).** When `fbhub.leave_for` is set, `private.leave_before_write` now also requires an active membership in the same business, `private.can_manage_member(..., 'rota.manage')` and not the caller's own membership, so the setting alone can never write approved leave (WL6; migration 20261210600100, rebuilt from stream C's 20261210500300).
- **Overview (review M3).** The overview's figures are property-wide (no card is department-scoped; their tables are read by property). A department-level person sees an "At this property" note under the greeting.
- **Leave types are shown as they are (owner decision M5, 09/12/2026).** Every leave, including Statutory sick leave and Maternity leave, is shown to the people who can see it under RLS (the person, and rota managers who can manage them, department managers included) with its leave type's name: the rota grid (a request reads "<type> (asked)"), day view, range view, print view (no longer behind "Show reasons") and the leave window. Who can see leave rows is unchanged. Notification titles still say "leave", not the type. This is health data under UK GDPR (Article 9); the DPIA must cover it (COMPLIANCE_CHECKLIST §17). Test: `src/modules/rota/leave-label.test.ts`.

## 1ak. Operational Health score (09/12/2026; applied to the live database)
Suite `operational_health_test.sql` (12/12, local harness and live).
- `public.operational_health(org, location)` is SECURITY INVOKER (`search_path = ''`): every row is read under the caller's RLS, so a manager limited to one property only counts that property even with "All properties" (OH9). It raises 42501 for anyone who is not a member of the business (OH11); anon has no execute (OH12). It stores nothing.
- Areas are returned only to people who could see the same records elsewhere: food safety and cleaning need Food Safety and Reporting on and `reports.view` (as the Overview's food safety card); staffing needs the rota and `rota.view`; maintenance needs the module. A team member without `reports.view` gets no food safety or cleaning rows (OH10). The clock-in condition is applied only when the caller holds `time.manage`, so no one learns about colleagues' clocking they cannot see.

## 1aj. Header backgrounds and own photos (09/12/2026; applied to the live database)
Suite `header_backgrounds_test.sql` (12/12, local harness and live).
- **Table `public.header_backgrounds`:** RLS on; one policy lets a person read only their own row in a business they belong to (`user_id = auth.uid()` and `organisation_id IN (SELECT private.rls_member_orgs())`). Only `select` is granted to `authenticated`; nothing to `anon`. Writes go only through `public.set_header_background()` (SECURITY DEFINER, `search_path = ''`), which checks sign-in, membership, the value, that a photo path is in the caller's own folder and exists, and refuses photos for anonymous (demo) sessions. An owner in the same business cannot see another person's choice (H7).
- **Bucket `header-photos`:** private, 5 MB, `image/jpeg`, `image/png`, `image/webp` only. Insert only into `{org}/{auth.uid()}/` in a business you belong to, never as an anonymous user. Read and delete: your own folder, or (for clean-up only) a `people.manage` holder in that business when the folder's owner has been removed (`private.header_photo_owner_deleted`). That manager check runs per file; acceptable because the bucket holds at most a few files per person.
- **Clean-up:** the save action deletes the replaced photo; `delete_member` clears the row (trigger on `memberships.deleted_at`) and the app removes the folder (`src/core/header-photos.ts`). Signed URLs last one hour.

## 1al. Regulatory Intelligence, R1 (11/12/2026; applied to the live database 11/12/2026)
Suite `regulatory_test.sql` (29/29, local harness).
- **Shared tables carry public information only.** The ten `reg_*` platform tables have no `organisation_id`; signed-in people read them only with `regulatory.view` in a business with the module on (`private.reg_reader()`, set-based in policies) or as platform admins; anon has nothing; nobody can write them through the API (G5–G10). Business notes and obligations never go into them and the Console never shows tenant data.
- **Console writes need a platform admin with aal2** (`private.check_reg_admin()`); every change writes a `reg_events` row with the admin as actor (G11, G12). `reg_admin_sources` / `reg_admin_queue` (reads) need a platform admin (G27). Facts are metadata only: `title` and `text` keys are stripped before they reach the table.
- **Tenant tables** (`reg_assessments`, `reg_obligations`, `reg_licences`, conditions, control links, prefs) have `organisation_id`, RLS with set-based helpers and no direct write grants; `reg_*` definer functions (`search_path = ''`) check `private.can_reg()` (module + permission) and that every referenced row belongs to the same business (G13–G21). History tables are immutable by trigger. A personal licence holder can read their own licence.
- **Licence copies** live in the private `regulatory-licences` bucket (10 MB; PDF, JPEG, PNG; SVG refused) under `<org>/<licence>/`; storage policies follow the licence's readers and `regulatory.licences` writers; another business can neither read nor upload (G22); the app uses 60-second signed URLs and re-checks the path.
- **Rendering:** retrieved text is stored and shown as plain text (React text nodes, ids built from a sanitised anchor); links go only to the item's own https official host (`officialLink`), never to a link found in the text (reader tests, including script and `javascript:` cases).
- **Action Centre and reminders:** `reg_assessment` needs `regulatory.assess`, `reg_licence_due` needs `regulatory.licences` and the licence's property (or a business-wide licence), both with the module on for the person (G23, G24). Reminders go only to `regulatory.licences` holders at the property through `private.notify()`, which also checks the module grant (G25).

## 1am. Regulatory Intelligence, R2: monitoring (11/12/2026; not yet on the live database)
Suite `regulatory_monitor_test.sql` (13/13, local harness).
- **Service role only.** `reg_claim_job`, `reg_record_entries`, `reg_record_version` and `reg_finish_job` are executable by `service_role` alone; the jobs table has no grants. All are `security definer` with `search_path = ''`.
- **Edge Function without JWT checks** (as `pms-sync`): it takes only a job id, which must be a queued job under 10 minutes old and is claimed once; a document job may write only its own item and a source job only items its source has seen.
- **Fetching:** https only, exact allow-listed official hosts (enabled sources and Library items), no IP addresses, redirects followed by hand and refused off the list, size and time limits, no cookies, an identifying user agent; one job per host per run and five seconds between legislation.gov.uk requests.
- **Stored text is data:** sections are stored and shown as plain text (anchors sanitised, bodies capped); classification is keyword rules only, so fetched text never reaches a model.
- **"Test now"** (`reg_admin_test_source`) needs a platform admin at `aal2`. Kill switch: `private.app_settings.reg_monitor_enabled` (anything but `on` stops all scheduled checks).

## 1an. Department limits (22/12/2026; live since 22/12/2026)

- **Rule:** hiding a link is not a control. For people whose home is a department, the database decides which records they can read or change; screens, server actions, exports, search, reports and the assistant read through the same rules.
- **Recognised by data, never by name:** a department's `kind`, or `spa_settings.department_id` for the spa.
- **Helpers (set-based, `security definer`, `search_path = ''`):** `private.rls_spa_locations()`, `rls_department_kind_locations(kind)`, `rls_whole_property_locations()`, `rls_whole_business_orgs()`, `rls_licence_locations()`, `rls_refusal_locations()`, `rls_stock_locations()`, `rls_maintenance_locations()`, `rota_property_locations()`, `rota_team_members()`. They say nothing about modules or permissions: combine them with `rls_module_orgs()` and `rls_permission_orgs()`.
- **New kinds of Action Centre item:** add each to `private.action_kind_departments()`. A kind that is not listed is hidden from department people (it fails closed).
- **Spa:** closed to department people when no spa department is chosen, except its named therapists. `spa.block` is checked by `private.spa_can()` on every call.
- **No department of that kind at a property:** permission holders assigned there keep the work. Lost-property owner details never use that exception.
- **Food-safety set-up** (equipment, cleaning schedule, HACCP plans, supplier approval; 20261223240010): `food_safety.manage` counts for the property's kitchen and whole-property people, or for any holder where the property has no kitchen department. Suppliers are shared by the business, so covering the kitchen at one property is enough; `stock.manage` keeps its own right to the supplier list. Recording and reading are unchanged. The rule sits in `private.fs_can_at()` (only for `food_safety.manage`), `private.fs_can_manage()`, `private.can_manage_suppliers()` and four table policies.
- **Audits** have no department (20261223240020): `private.au_can_change(org, location, owner)` lets `audits.manage` act on somebody's audit, its actions or a template only for whole-property people, or for whoever started that audit or made that template. The person given an action may still mark it done; nobody approves their own audit.
- **Block reasons** are kept out of the audit log and deleted with old blocks.
- **Empty owners:** `assigned_to = auth.uid()` is null when nobody is assigned, and `if not (…)` does not stop on null. Always write `coalesce(<owner column> = (select auth.uid()), false)` in a guard (20261222160000, 20261222160010, 20261223220000).
- **Release rule:** 20261222235040 patches `mt_set_job_status`; put the whole batch up to 20261223220060 live together. 20261223240020 and 20261223240030 also go together, or the demo stops building.
- **Upload policies fixed (22/12/2026, `20261223260020`, live):** the insert policies for allergen spec sheets and supplier documents compared the ingredient's or supplier's own `name` instead of the file's path, so every upload was refused. Not a leak. In a storage policy with a sub-query, always write `storage.objects.name`.
- **Known gap:** `profiles.email` is readable by colleagues (`docs/superpowers/plans/2026-12-22-staff-emails-privacy.md`), until release 2. Release 1 (`20261224010000`) is live since 23/12/2026.

## 1ao. Small fixes (23/12/2026; live 23/12/2026)

- **Email addresses:** read colleagues' addresses only through `staff_emails()` (`private.can_see_staff_emails`: a management- or supervisor-grade key). Never use an address as a name; use `private.person_name()`. The column's SELECT grant is gone in release 2 (`20270115100010`, live 30/12/2026); any new `profiles` column needs its own column grant.
- **Equipment departments:** `fs_equipment_departments()` is a signed-in definer function limited to equipment the caller may already read. A department changes who is told, not who can read.
- **Spa blocks:** `spa_edit_block` needs `spa.block` where the block is, runs under the spa diary lock and requires `p_seen` (SP409 when stale). Refusals do not say whether a block exists.
- Suites: `spa_department_access_test`, `department_rota_privacy_test`, `department_events_hk_test`, `department_action_centre_test`, `department_other_limits_test`, `checklist_departments_test`, `spa_diary_board_test`, `department_alerts_match_test`, `department_security_fixes_test`, `department_audits_food_safety_test`, `records_without_owner_test`.

## 1ap. Spa online booking (live 23/12/2026)

- **Seven anonymous functions** (`spa_public_menu`, `_times`, `_frame`, `_challenge`, `_request`, `_view`, `_cancel`). Visitors read no table. A spa that is off, unknown, archived, suspended or without the module gives the same answer. Staff names, room names and refusal reasons never reach a visitor.
- **Framing exception.** Every page is sent with `frame-ancestors 'none'` and `X-Frame-Options: DENY`, except `/embed/spa/<name>` (and, since 25/12/2026, `/embed/events/<name>`; see 1aq), which lists the websites that spa saved (exact `https` addresses, no wildcards). `src/proxy.ts` runs on every path under `/embed/spa/`; `proxy.test.ts` checks names such as `js-spa` and `x.png`. That page sets no cookie, and `/book/<name>` can never be framed.
- **Abuse limits, all in the database** because anyone can call it directly: a proof-of-work check for each attempt (18 bits, 3 seconds to 2 hours old, used once even when the booking is refused); 3 bookings a day for an email; 20 unanswered requests; the spa's daily limit, with a ceiling of four times that for bookings made and cancelled; 60 fresh time calculations a minute.
- **The email limit answers last,** so a wrong price or time cannot be used to ask whether an address has bookings. A complete, bookable request can still meet the limit.
- **Private link:** 256 random bits after `#`, so it is not sent to servers or in referrers; only its SHA-256 hash is stored, unreadable to members and left out of the audit log.
- **Page names** stay with the first business that opened them, so an old link cannot lead guests to someone else.
- **Accepted for now:** somebody willing to solve many checks can still fill a spa's limits; guests are then told to call. A limit for each visitor belongs in the hosting firewall (LAUNCH_REMINDERS §7).
- **Independent review 23/12/2026:** four important and four minor findings, all fixed on the branch except the accepted point above. Each important fix has a test that failed first.

## 1aq. Events online enquiries (25/12/2026; live)

- **Four anonymous functions** (`ev_public_form`, `_frame`, `_challenge`, `_enquire`). Visitors read no table. A form that is off, unknown, archived, suspended or without the module gives the same answer. Rooms, prices, bookings and staff names never reach a visitor.
- **Same defences as the spa form** (1ap): the proof-of-work check for each attempt, used once; 3 enquiries a day for an email; the property's daily limit; framing only by the websites listed. `src/proxy.ts` keeps the two forms' lists apart, even when a spa and an events page share a name.
- **Contact details** are readable only with `events.manage` at the property and the events team rule. They stay out of the audit log, reports, notifications, Action Centre text (reference and property only) and the Manager Assistant. A new booking's title is the event type, never the person, because the whole team sees titles.
- **One enquiry, one booking:** `ev_book_enquiry` locks the enquiry, so two managers cannot both book it. The booking is always at the enquiry's own property.
- **Alert to managers** (`20261231100000`, live 25/12/2026): each stored enquiry notifies the people who may answer it, and nobody else (`private.ev_enquiry_recipients`, compared with `ev_can` person by person in Q18). It holds the event type, date, guests and property, never who asked, because a push shows on a locked phone and a notification outlives the enquiry. A refused enquiry alerts nobody, so the property's daily limit also limits alerts. If the alert fails, the enquiry is kept and only the error code is logged.
- Suite `events_enquiries_test.sql` (20/20); browser check `scripts/local-app/enquiry-check.mjs`.

## 1ar. Events proposals and contracts (25/12/2026; live 25/12/2026)

- **Who:** everything needs `events.manage` at the booking's property, in the events team (`private.ev_can`). Prices, drafts, documents and terms are read-only tables; only functions write.
- **The link** holds 32 random bytes after `#`, which browsers do not send, so the code is in no page address or referrer. Only its hash is kept, in `private`. A new link ends the old one.
- **Two anonymous functions** (`ev_public_document`, `ev_public_accept`). An unknown code always gets the same answer. A document that can no longer be accepted gives only the state, the venue and its phone number. Accepting needs the same proof-of-work check as the website forms.
- **What was sent cannot change:** content, totals and fingerprint are frozen. Accepting, sending a new version, withdrawing and moving the booking lock the same rows, so one wins; the first acceptance stays.
- **What is sent is what was read:** the check page gets a code of the whole document, and sending is refused if the draft, business details, terms or booking differ by then. A replaced link is looked up again after the locks, so it cannot win a race.
- **Pages left open:** a colleague's draft, the money an accepted contract filled in, and lines added to a function sheet are never overwritten by an older page (`20270102100025`).
- **Personal data:** names, prices agreed and wording are not in the audit log, notifications, reports or the Manager Assistant. Price list changes are audited with their values.
- Anyone who has the link can read and accept, as with a posted contract. The page says who is accepting only by the name typed; it is not an identity check.
- Suite `events_contracts_test.sql` (24/24); browser check `scripts/local-app/contract-check.mjs`.
- **Accepted for now:** as for the spa, a limit for each visitor belongs in the hosting firewall (LAUNCH_REMINDERS §7).

## 1as. Events invoices and payment records (25/12/2026)

- **Who:** everything needs `events.invoices` at the property, in the events team (`private.ev_can`). Other events managers get only the state of an invoice from `ev_invoice_states`, with the amounts empty. A holder without `events.manage` may read bookings, enquiries and documents; they cannot write them, and cannot read the organiser's details on the booking.
- **No direct writes.** The four tables are read-only; only functions write. An issued invoice has no way to be changed or deleted.
- **What is issued is what was read:** the check page gets a code of the whole invoice, and issuing is refused if the draft, details, earlier invoices or booking differ by then. Numbers are given one at a time for each property; 24 issues at the same moment gave 8 invoices, no gap and no double number (local test, 25/12/2026).
- **A payment is refused when what is owed changed** since the page was opened, so a double press records it once.
- **Bank details** are the business's own, shown on its invoices and to people with `events.invoices`. Audit entries say that they changed, never the numbers.
- **Files** go through a route that checks the permission and is recorded by `log_export` before anything is sent; that function refuses people outside the events team.
- My work, notifications and the Manager Assistant get the invoice number and the property only.
- Suite `events_invoices_test.sql` (29/29); browser check `scripts/local-app/invoice-check.mjs`.

## 1at. App security audit fixes (25/12/2026)

- **Password sign-in goes from the browser to Supabase Auth**, not through our server. Supabase limits password sign-ins and session renewals together by address: by default 150 in 5 minutes, at most 30 at once **[S: Supabase docs, 25/12/2026; the live setting was not read]**. Sent by the server, all customers shared the server's addresses.
  - Still sent by the server, each with its own limit by address (default 30 in 5 minutes): sign-up and password reset emails. Email links (`/auth/confirm`) and session renewal in the proxy use the shared 150. Someone sending many expired cookies could still use that up. Closing this needs Supabase's IP address forwarding, which requires a secret key on the server: an owner decision, against today's "no secret key in the app" rule. A hosting firewall limit is the other option. The demo already starts in the browser.
- **Two-step sign-in must be finished.** Someone with an authenticator app and only a password session is sent to `/verify` by `getWorkspace()` (pages, actions, route handlers) and `requireUser()` (account, onboarding, suspended, Console). Only `/verify`, sign-out and public pages stay open. The level is the token's signed claim; the app comes from the database. Workspace pages make no extra call; other pages make one small one, and none after the code.
  - `/verify` goes on by itself once the code is entered, and opens the business's home instead of a download or data address (`src/core/after-code.ts`; a test fails when a new route is not on its list).
  - **Limit:** this is the app's rule, not RLS. A stolen password still gives a token that can call the database API directly with that person's ordinary access. HR, pay, consultations and credentials need `aal2` in the database, and so now does the Console. Extending it to every table policy is a separate, larger change.
- **Console:** see `20270105100010_console_two_step.sql`. An admin without an app gets in and sees a prompt. To make it compulsory, set up the Console account's app first, then run: `insert into private.app_settings (key, value) values ('console_two_step_required', 'on') on conflict (key) do update set value = excluded.value;`
- **Adding an authenticator app** asks for the password again and notifies the person.
- **Changing a password** asks for the current one unless the session came from a reset link in the last hour (`amr` is `recovery`, or `otp` for a token-hash link). It is checked in the browser, so it stops someone at an unlocked device, not someone who holds the session token. The full fix is Supabase's own setting "Require current password when changing password", which skips reset links; the app already sends what it needs.
- **Spreadsheets:** `src/lib/workbook-zip.ts` unpacks only the parts needed, at most 20 MB whatever the file claims, and at most 1,000 entries, counted, not believed. It reads zip64 files, files with something in front of the zip, comments and CDATA as before. Tags are read in one pass that steps over comments and CDATA, so they cannot hide a huge merged block or row number: 1.8 million random texts compared with the reader's own XML parser gave no difference that lets one through. At most 5,000 merged blocks and 100,000 merged cells in a workbook; named cells are left out before reading, and empty cells are never created.
- **Cookies** are `Secure` on https. `HttpOnly` stays off because the browser client reads them.
  - **"Keep me signed in" on Safari:** Safari keeps a cookie written by a page for 7 days at most **[A: WebKit's published tracking prevention; to be checked on the live site]**. After a sign-in, a code or a renewal in the browser, a mark (`fbhub-session-new`, 1 hour) asks the proxy to set the same cookies again from the server on the next page load, once. Never on Next.js's own reads, prefetches, frames or posts; never over a session renewed in the same request; not with under 5 minutes left on the token, when another tab may be renewing it. The response may not be cached. Small remaining gap: signing out in one tab during that one page load in another can bring the old cookies back there until the token ends (at most an hour); the session itself is ended and cannot be renewed. The proxy's ordinary renewal has the same gap.
- **The proxy skips only real files,** so an address ending in `.png` keeps its CSP. `src/proxy.test.ts` lists `public/` against it.
- **Push addresses:** only the browsers' own services (`src/lib/push-services.ts` and `private.is_push_service()`; keep them the same).
- **Invitation:** the invited email is no longer in the sign-up address; the form looks it up. The invitation path stays in `next`, because the person must come back to it after confirming their email. The link works once, for 7 days, and only for that email.
- **CSV:** a plain negative number stays a number; anything else starting with `=`, `+`, `-` or `@` is still disarmed.
- **A tab older than the release** posts to a server action that no longer exists. "Try again" on the error page then loads the page afresh. This helps from the next release on: a tab opened before this one still has the old error page.

## 1au. Fixes from the full check (25/12/2026)

Each point was first shown to fail in a test, then fixed.

- **People follow the place of work.** What holds now:
  - Somebody with `people.manage` and `locations.access_all` changes everybody, including people without a place of work.
  - Anyone else changes only people who share a place of work with them: the same property when their own assignment is for the whole property or they hold `departments.access_all`, otherwise the same department there (`private.can_manage_member`, set-based `private.rls_manageable_members`). This covers role, access, dates, reactivating, deleting and job positions. The person's role must hold no permission the caller lacks, and nobody changes themselves this way.
  - **A new place of work never brings somebody within reach** (changed 26/12/2026, migration `20270107100000`, live; before that, the guard refused). A manager may add an active person who works at another property to a place the manager runs, when the person's role holds no permission the manager lacks. The database marks the row `added_from_elsewhere`; callers cannot set or clear the mark. While the person has an unmarked place, a marked one gives nobody any reach: not role, access, dates, leave, contract, certificates, notes or PIN. What it gives is tied to that property: the rota, times worked and clock photos there, swaps of shifts there, tasks, and changing or ending that place of work. Days the person cannot work come as dates only (`rota_visitors_away`). The search (`people_at_other_properties`) returns a name, a job and property names. People who work nowhere, owners, people with access to all properties, suspended and deleted people stay out of reach. The person and their own managers are notified; `audit_log` holds the change.
  - **When the last unmarked place is gone, the marked ones become ordinary for good**, so nobody is left without a manager and a third property cannot take the person over. A deferred trigger (`private.assignment_becomes_own`) does this at the commit, so taking a place out and putting it back in one request changes nothing. Adding and removing places lock the person's membership first (`private.assignment_lock_person`); `races.sh` R8 and R9 prove it with two sessions. Archiving a property or department removes no place, so the person's own managers keep them.
  - **Approving a swap needs the return shift at the same property**, unless the caller manages both people. Declining does not.
  - **A deleted person invited by a property that was not their own** starts with that place only, unmarked: the earlier places are removed when the invitation is accepted (the audit log and `deleted_members` keep them), so the earlier property has no reach. Invited to a property that was their own, the earlier places return, all of them.
  - **Rest, weekly-hours and young-worker checks do not include hours at a property the manager does not see.** The screens say so, and give no detail about those shifts.
  - People whom somebody with access to all properties places at two properties are not marked: the managers of both reach them.
  - Joining is different: an accepted invitation or import row places the person without this check, because they accept it themselves with a confirmed email address. The app does not invite people who are already in the team, but the database lets an active person accept such an invitation; they then also work at that property. From 20270107100000 that place is marked in the same way when the inviter has no access to all properties, so its manager does not reach them. Their role does not change.
  - Removing somebody's last shared place takes them out of the manager's reach.
  - `role_reassign_members` is refused when it would move somebody out of reach.
- **Invitations follow the assignment rule** for creating, seeing and withdrawing; the main department decides. An expired invitation is withdrawn when a new one is sent, whatever its property, after the sender's permission, role and place are checked. One that is still open elsewhere blocks: a people manager can learn that an address has an open invitation to the business, but not where.
- **Tablet PINs.** A right PIN used to set the count to zero, so somebody who knew one PIN could try others without end. It now ends only the row of five; ten wrong ones in 15 minutes pause the tablet anyway. The longest pause is 15 minutes, so that staff are not locked out for long. What is left: a patient person at the tablet can still try about 40 PINs an hour of the 10,000, so the photo stays the main deterrent.
- **Two people at the same moment.** Event rooms take a lock for each room before the diary is read. Changes that take an owner away wait for one another on the organisation's row. Two starts of the demo by one visitor wait on a lock for that visitor. `scripts/db-local/races.sh` proves these with two sessions.
- **Voucher codes** come from `gen_random_bytes`; bytes that would favour some characters are thrown away.
- **Demos and live AI.** A demo cannot reach live answers today because they are off for everybody. The database now refuses them for a demo when the setting is saved and again when an answer is started.
- **Links inside a business.** Triggers check `checklist_templates.current_version_id` and `sop_versions.draft_category_id` on new writes. They are not constraints, because an older row could already be wrong and stop the migration. `checklist_verifications.run_id` was already checked on insert and cannot be updated.

## 1av. Finance: who sees wages (26/12/2026; live 27/12/2026)

- **Three levels.** Pay access (`pay.manage` with two-step sign-in): everything. "See wage totals" (`finance.wage_totals`): totals of enough people. Neither: no wages, and no figure that holds them. All three also need the module, `finance.view`, two-step sign-in and the whole property (`private.require_finance()`).
- **Only full owner access can give "See wage totals".** `private.guard_wage_totals()` is a trigger on `role_permissions`, `memberships` and `invitations`, so the role editor, new roles, invitations, imported invitations, changing one person, moving everybody and bringing somebody back are all covered, and so is any later way in. It asks `private.holds_all_role_permissions()` about the Owner role: do you hold everything it holds? Calls without a signed-in person (migrations and jobs) pass. Somebody who accepts an invitation gets the role that was given in it. If an owner adds the permission to a role, everybody who has that role gets it, and so does anybody with an open invitation to it; the warning beside the permission says so. Somebody who manages roles and holds the permission can take it off a role, but not put it back.
- **Totals are a stored release, never a live figure, and there is one for each place and month.** Without pay access a wage amount, or a figure that holds one, comes only from `private.fin_releases`: the cells of one closed month, written once by `private.fin_release()` in the transaction that closes it, and only when the person closing has pay access. If somebody else closed it, a person with pay access gives it out later (`fin_release_wages()`), and only while its hours and pay are still what it was closed with. Until then every place has the same rows without an amount (`not_released`), so they don't say where there is pay. **They come from the place and the month alone**, one for the whole and one for each part of the business, not from which records exist. So no profit, percentage or verdict that holds a wage line shows for a part, a property or the whole business until every place in it is given out: it is equal to what pay access sees, or hidden (`fin_periods_test.sql` P19).
- **What a release tells.** Every amount is of different parts of the business and needs at least `min_pay_group` people (never below 5; `finance.manage` can raise it, only pay access can lower it) whose pay is in no other told amount and nowhere else in the business that month. Agency staff are never counted beside employees, because their agency's bill tells what they cost, and those without a rate don't count. If too few people are left in a total, another part or the total is hidden too (`private.fin_choose()`). A hidden cell is stored as hidden, without its amount.
- **Reopening ends it for good.** Once a month that was given out is reopened, its wages and every figure that holds them are hidden from these readers (`reopened`), also after it is closed again, and so is any total with that place in it. `fin_release()` does nothing when a release exists for the place and month, and releases are never deleted or replaced. Settings, modules, archived properties, departments, bills, sources, accounts and hours have no effect. Reopening or closing such a month needs pay access, and the page warns before. Comparing releases in pairs was not enough: four of one month gave one person's exact change by adding and subtracting.
- **Two places of one month** can still have a release each, at different times, and somebody can be moved between them. So a release first compares the clocked wages that the places given out before were closed with, with the records now, and hides everything (`pay_changed`) if one differs. This needs no person: it compares the sums of the kept rows. A late correction at one place therefore keeps the others of that month hidden. The records are worked out again with the pension percentage that the month was closed with (`fin_months.pension_bp`), so another percentage at one place hides nothing elsewhere. Only pay access can change that percentage (`fin_save_settings()`, `fin_setup_test.sql` S2c): it is in every total, and two months at different percentages, taken from one another, gave one person's pay. It is the only Finance setting that the wage cost is worked out with; the others stay with `finance.manage`. Two settings of the Rota change it too (see "comparing months after a change" below). Sums before employer costs would notice less: two people with the same pay and different National Insurance could change places. Not noticed: an exchange that leaves every part's sum the same.
- **Said before, because it is for good.** When everything, or the total, of a release would be hidden, `fin_set_month_status()` and `fin_release_wages()` stop with `wages_hidden:` and what would be stored, and change nothing until they are called again with exactly that (`p_hidden`).
- **Known limit, accepted in review on 26/12/2026, not built against: the same wages at two places.** Condition: payroll is typed (or uploaded) at one property for people whose hours are clocked at another, so the records count their wages twice. The two places are then judged apart, because typed wages name nobody. What it reveals: both totals can be told, and one less the other is the pay of the people who are in only one of them, which can be fewer than the smallest group. The same mistake makes the whole business's profit wrong. The remedy is the right property for the payroll entry, before the month is closed.
- **Remaining risk, accepted by the owner on 27/12/2026: comparing months after a change.** Somebody with "See wage totals" who can also change what kind a department is or which part of the business it belongs to, where people work, or their shifts, can make a change between two months and compare the two releases: the difference can be one person's pay. Two pay rules in the Rota do the same with `rota.manage`: rolled-up holiday pay (`rota_settings`) and whether a leave type is paid (`leave_types.pay_type`); in the review of 27/12/2026 each gave one person's pay to within 5p. `pay_multiplier` was not tried. Only seeing such a change, or two people combining what they know, is enough. Nothing blocks it. The page where the permission is given warns to give it only to people trusted with pay, and so does the help guide on setting up Finance. Blocking those changes would stop managers' everyday work, and by default only owners see wage totals.
- **One moment.** The rows, the numbers of people and the comparison with the records are read in one statement when a month is closed. If hours or pay changed while it was worked out, it is worked out again, and after three times the person is asked to try again (`scripts/db-local/races.sh`). A closed month keeps no person, no id and no fingerprint of pay, only how many people a typed or uploaded total is for.
- **Tests of it:** `fin_pay_switches_test.sql` runs the reviews' attacks, tries every writing function of Finance and of the hotel system, and runs random actions of a reader with every other Finance permission. It then lets people with pay access act at random in between (rises, moves, reopening, closing, budgets), keeps every amount that the reader ever saw for a month, and adds and subtracts them in every combination of a set size: none may rest on fewer than five people. A new function that is not tried there fails it.
- **Pay access is still needed** to choose the source of wages and of agency staff (`fin_set_source()`), to say who pays wages, for bills and costs of wages, for accounts, their matches and their number of people, and to lower `min_pay_group`: they decide what the next release says.
- **Typed wages** are opened by the number on the entry, never by the people the clock knows: the largest number of one entry that counts that month has to reach the limit. Numbers are not added up, because two entries can be for the same people. A credit note, and an entry that the credit notes of the month could cancel, does not count.
- **The business's own pay** (its accounts, or wages typed for the whole business) and the wages of its properties are never both given out for a month, because the difference between the two is pay too. Whichever was released first counts; the other stays hidden (`property_pay_recorded`, `business_pay_shown`). Within one property, typed or uploaded wages and clocked ones of the same month are always one amount.
- **Wages from uploaded accounts** follow the same rule: the number of people kept with the import (`fin_imports.people`), never the people the clock knows. Giving it needs `finance.manage` and pay access, and it is audited without the number. It isn't carried over to a new file, and it goes when an account is taken away from the wages, because what is left could be one person's pay. A locked month keeps the number that it was locked with.
- **The screen, the reports and the downloads have one way to the figures** (`loadView()`): `fin_profit_and_loss()` read as the person who asks, then one pure view (`profit-loss.ts`). Without pay access all pay is one line, so which rows are hidden says nothing about a month or a part. A file has a word wherever the page has one. A download is recorded first (`log_export`, kind `profit_loss`), which checks module, permission, two-step sign-in and the property again, and keeps no amount.
- **Budgets** (`20270110100090`): wages, and every figure that holds them, are never shown without pay access, whatever the status of the budget and also with `finance.wage_totals` (`budget_wages`). `private.fin_budget_seen()` is the only way out for their lines: the page, the comparison, the profit and loss columns, department parts and downloads all read through it. The one exception is a wage line that the reader typed themselves, in a budget that is still a draft. Each wage row remembers who typed it; one copied from the records or from another budget has nobody, so it is hidden from its author too, in the page's data as well. A pay rise is shown to pay access only and is never added to typed amounts. The first review showed why: a budget started from the records, less the release, gave a person that the release hides. A department manager reads the lines of their own part and nothing else.
- **Budgets are approved by a person who did not make or send them.** Only when nobody else can approve there does the author confirm it, and the record says so; it also says when the approver had changed the budget or could not see its wages. Approved budgets never change. Everybody who made or changed the figures is carried into every copy and into the budget that adds up the properties (`authors`, `changed_by`), so asking somebody else to copy and send a budget does not help its author to approve it. Figures typed again from a file are the work of whoever uploads them.
- **Old pages.** Sending, returning, approving, deleting and marking a part ready carry the revision that the page showed, and are refused when it has changed. The permission and the place are checked first, with the same answer as for a budget that does not exist.
- **Wages for the Rota** can only be passed on with pay access, by accepting an offer, and only for at least `min_pay_group` people, because everybody who plans the property sees them there. The offer is refused for **every budget that started from the records**, whatever was typed over them later: one amount changed beside eleven copied ones would give a person away by subtraction. `fin_budgets.from_records` is set when a budget is started, also from another budget that has it, or from the budgets of properties of which one has it, and nothing clears it. Saving a line marks only the months that changed as typed; somebody without pay access always replaces all twelve, so they learn nothing about the ones that were there. Not covered: a budget started from a file counts as typed, so somebody with pay access who downloads copied wages and uploads them again can pass them on; the page warns beside the button to pass on planned figures only. It is also refused when people with and without pay access typed them: one of them could take their own amounts from the weekly totals.
- **Overview and key figures** (`20270110100100`) are worked out from the same view as the profit and loss, so a figure that holds pay is "Hidden", with its budget: wages as a share, prime cost, cost of a room, GOP, EBITDA, net profit, GOPPAR and break-even. The status of a property and "Wages over budget" are hidden too. Clocked hours come from `public.fin_key_counts()` only with pay access, or for a closed month whose release tells the whole wage total of that property, and then as counted when it was closed; otherwise they are null, and sales for each hour are hidden. The function checks the module, `finance.view`, two-step sign-in and the property. `fin_budget_rows()` names the parts that have wages (`placed`) only to whoever can see pay. A closed month keeps its counts in `fin_months.counts`, and the kept hours are hidden in the same way. A download is recorded first (`log_export`, kind `key_figures`), without amounts.
- **The month so far** (`20270112100005`, `fin_so_far()`): sales by day for `finance.view` at that property. Wages only with pay access, never by day; `finance.wage_totals` does not open them, because its totals come with the closed month. The expected end of the month is worked out in the app from the same rows, so it is hidden wherever pay is. `first_views` is the business's choice of a layout for a role and gives no access. Tests: `fin_views_test.sql`, `month-so-far.test.ts`, `needs-you.test.ts`, `views.test.ts`.
- **Payments of bills** (`20270112100020`) are records of what somebody paid; nothing moves money. Recording, using a credit note, undoing and marking as owed need `finance.bills`, two-step sign-in and the property of the bill, and pay access for a bill that holds wages; any other bill is "not found", whether or not it exists. Reading needs `finance.view` with the same limits, and a cost below EBITDA needs the whole business. When a credit note was used on a bill that the reader may not see (another property, wages), the list says only that, without its number, and the payment is not theirs to undo. Every write takes the business's Finance lock, and a payment or the use of a credit note carries the version of each bill that the page showed, so nothing is saved twice. A trigger keeps the amount, supplier, company and voiding of a bill with a payment as they are. Rows are undone with a reason, never deleted, and the audit log names the fields, not the amounts. Tests: `fin_payments_test.sql`, `fin_pay_switches_test.sql` (paying changes no wage total), `payments.test.ts`.
- **Big purchases and what the business owns** (`20270112100030`, `…040`, `…045`): asking needs `finance.capex`, deciding needs `finance.approve_capex`, reading needs either or `finance.view`, always with two-step sign-in and the property; something for the whole business needs access to all of it, and anything else is "not found". The database, not the page, refuses somebody's own request while another person could approve it; when nobody else can, the approval must be confirmed and is marked for good. Whoever changed a request counts as having asked. That also holds when somebody else asks for more money for it: the authors don't approve the extra. A bill on a purchase can't become wages, interest or tax while it is there, and the list of bills leaves out what the reader may not see. Every write carries the revision that the page showed. Notices and the audit log hold no amounts. The history is only added to. Downloads are recorded before they are sent. Tests: `fin_purchases_test.sql`, `fin_assets_test.sql`, `fin_export_test.sql`, `purchases.test.ts`, `assets.test.ts`, `menu-map.test.ts`.
- **Cash flow** (`20270112100050` to `…070`) shows bank balances, so it has the strictest door in Finance. `private.require_cash()` asks for `finance.cash`, access to the whole business, pay access and two-step sign-in, before any table is read, for reading and writing alike. An account has a name only: sort codes, card and account numbers are refused, also with spaces or dashes. Nothing connects to a bank and nothing moves money. The forecast is worked out for each view and never stored. Lock-screen titles say "Look at your cash flow" without an amount or a reason, and go only to people who can open the page now. The audit log names what changed, never the amounts; downloads are recorded first. Tests: `fin_cash_setup_test.sql`, `fin_cash_flow_test.sql`, `fin_cash_alerts_test.sql`, `cash-flow.test.ts`, `cash-schemas.test.ts`.
- **Fixed after an independent check of Part 2** (27/12/2026, before anything went live): VAT of an order or a purchase is at most 20% and £1; orders that are finished and not billed still count towards what was approved; whoever sends a request counts as an author; notices about a purchase go only to active people who cover its place; the company must be the property's; linking a running cost needs `finance.bills`; costs below EBITDA in the list of monthly costs need the whole business. After a second check: the approved amount covers the whole of every open or finished order, whatever bills look like theirs, and a purchase with an open order can't be closed.
- **Notifications on phones, every module** (`20270112100090`): `private.push_wanted()` now asks for an active membership of the business. Before, somebody who was suspended or had left could still get notifications on a device where they had allowed them, and read their titles. **Live until this migration is applied.** Tests: `push_test.sql`, `notification_settings_test.sql` N11.
- **Counting a till** (`20270113100020`, live 29/12/2026) needs `finance.count_till` and the property, and no two-step sign-in, because its answers hold only the person's own count: never sales, the till report, the expected cash (unless the business chose to show it) or anybody else's amounts. The page tells how many lines were already made into bills, without words or amounts. A count is never changed; a phone's unsent count is stored once. Tests: `fin_till_counts_test.sql`, `fin_day_fixes_test.sql`.
- **The daily close** (`…030` to `…050`): reading needs `finance.view`, filling in and handing in `finance.bills`, signing `finance.close_day`, opening again `finance.manage`, all with two-step sign-in and the property. Unless the property says that one person is enough, nobody who counted or ever handed that day in can sign it, and the signed copy says when one person did both. Signed copies and hand-ins are only added to. Two people signing at once make one close (`scripts/db-local/races.sh`). Notices hold no amount.
- **Gross profit** (`…070` to `…100`): the page needs `finance.view` and shows no pay. What people who only count stock may see has not changed: the exact costs are granted to nobody.
- **Money held** (`…110`, `…120`, `…140`): totals of deposits, vouchers and tips, and amounts by day. No guest, voucher code or invoice number is in the answer; for a deposit that waits for an answer it has a link to the invoice, which Events guards itself. Reading needs `finance.view` and the property, writing `finance.bills`; two-step sign-in for both. "Kept" is refused for money that a credit note owes back, and a credit note is refused while it would take a kept deposit; both under the booking's lock (races R17 to R22).
- **Who sees tips of the whole company** (`…160`): the amount typed in the cash flow set-up is given only to people who may see the cash flow (`finance.cash`, the whole business and pay access). Others get "typed for the whole company" without the amount, and a total that says it is not complete, on the page and in Excel, CSV and PDF.
- **Tips of a company, day by day** (`…180`): `private.fin_company_tips` has row-level security and no grants; it is reached only through the set-up of the cash flow (`private.require_cash()`) and the totals above. The audit has the day, never the amount. It goes with the company and the business, and the link to who typed it is emptied when that person is deleted.
- **Closed months** (`…160` to `…180`): what was written down for money held, tips typed for a company, and days marked as closed for guests are refused in a closed month. Allowed on purpose: the price of a voucher, and what went to the bank. The profit and loss of a closed month does not move for either.
- **Daily close, last review** (`…170`): a refusal gives no amount of the sales without `finance.view`; a payment from the till cannot become wages there, and what it was for is hidden without pay access if its bill is or was wages: also when that bill is voided, when the till is counted again, and by refusing another bill of it (`…180`). The audit keeps old and new for the second person, the hidden till report and the reason limit. **Accepted by the owner's choice of design:** with "Hide the till report while somebody counts?" on No, whoever counts sees the cash that the till report expects. It is Yes unless a property changes it, and the page says so.
- **The demo builder** (`…130`) works only on the example business, and nobody who signs in can run it. Since `…150` it can delete nothing but demos (§1t).
- **Costs that nobody entered** (`fin_unentered()`) are names of lines, never amounts. Those of wages are given only with pay access. "Nothing was spent" (`fin_set_nothing_spent()`) needs `finance.bills`, and pay access for wages, employer costs and agency staff. For wages it is refused while anybody has hours or a salary there, and a month closed with it tells £0 and no hours, never the agency's people. It is in the test of the switches.
- **Known limit:** the number of people is taken as it is typed.
- **Not covered, accepted by the owner:** totals of different months compared with each other, also in a budget that starts from last year's records; one person who earns most of a group; people who share what they know.
- Tests: `fin_pay_switches_test.sql`, `fin_module_test.sql` M7 and M8, `fin_wages_test.sql` W6 to W9, `fin_periods_test.sql` P5, P7 and P14, `fin_import_test.sql` I9, I16, I24 and I25, `fin_export_test.sql`, `fin_budgets_test.sql` B2 to B5, B9, B16, B17, B20, B21, B23 to B27, B31, B32 and B36, `fin_key_figures_test.sql`, `key-figures.test.ts`, `overview.test.ts`, `profit-loss.test.ts`, `budget.test.ts`, `profit-loss-file.test.ts`, `role-access.test.ts`.
- **Bills.** `finance.send_bill` is the only Finance permission besides counting a till that needs no two-step sign-in: it shows only what the person sent, without amounts. Everything else about bills needs `aal2`. Files are in the private bucket `bill-files` under business/person/random name; there is no list, change or delete policy, and a file opens only for its sender, or for somebody who may see that bill at that property (a wage bill needs pay access). A department-only person can't approve: a bill is for the whole property.
- **Approval** is decided in `private.fin_bill_approval()`, never on the page: author, limit (bills of one supplier at one property of one day together), photo, property. `fin_pay_bills` and `fin_use_credit` refuse a bill that waits, also from the cash paid out of a till. `private.fin_bill_steps` can't be changed or deleted while its business exists. Audit entries name the fields, never the amounts.
- A limit can't be set above one's own, and approval can't be turned off or put later without the right to approve any amount.
- **Two people:** switching off the second person for pay changes or the approval of vacancies takes two (`hr_ask_second_off`, `hr_answer_second_off`); `hr_save_setup` only switches them on. Somebody who may also change roles can remove the other approver first; the record then says that one person did it.

## 1aw. HR documents list, right-to-work checks and leaving reasons (29/12/2026; live 30/12/2026)

- `hr_documents_overview()` uses the rule of the profile: `private.hr_can(org, 'hr.view')` (two-step sign-in), and only people in the caller's reach. It returns kinds and dates, never titles, paths or files, and writes one `view_document_list` line to the HR access log.
- `hr_add_document()` refuses a right-to-work document without date, method and a checker of the same business. `checked_by` is a user id, set from the membership on the server.
- `private.leaving_reasons` has RLS on, no policies and no grants. `set_member_dates()` writes it after the checks it already made; `member_dates_list()` reads it with the same rule (`people.manage`, every permission of the person's role, in reach, never yourself). It is not on `memberships`, which colleagues may read, and not in the audit log.
- `staff_turnover()` gives three counts for the people the caller manages (`staff.view`). Suites: `hr_documents_overview_test.sql`, `leaving_test.sql`.

## 1ax. Letters, statements and holds (29/12/2026; live 30/12/2026)

- Letters, statements and holds are private tables reached only through functions; managing them needs `hr.view` and two-step sign-in, only for people at the caller's properties (`private.hr_can_person`, `private.rls_hr_people`); changing HR set-up also needs all properties. Nobody prepares or sends their own letter.
- A sent letter's text cannot change; it has a fingerprint, and the typed name, time and fingerprint are stored at signing. Signing needs a sign-in within the last 10 minutes, checked in the database. The password goes from the browser to Supabase on a separate session, never through our server.
- Notices and Action Centre rows say only that there is a letter.

## 1az. Cases, Speak up and accidents (29/12/2026; live 30/12/2026)

- **One gate for each case** (`private.hr_can_open_case`): listed as a handler, still has `hr.cases`, two-step sign-in and the property, and not named in the case. "No such case" and "not for you" are the same answer. Nothing goes to the audit log or the HR access log; each case keeps its own.
- **Reports without a name** store no user, device or time. Only the hash of the code is kept. The hosting company's technical logs can still show that an account used Speak up and when; the page says so.
- **Names and senders** (independent review): a typed name is matched by words and blocks anybody it could mean; `sent_it`, not a role in the case, opens a report to its sender; case tables have no shared number sequence that could give away a time.
- **Notices** say only "Something new for you to read".
- **Not prevented:** a second account under another name, a handler telling somebody, the writer's own words, direct database access (the text is not encrypted separately).
- **Never deleted early:** a shorter keeping time counts only for cases closed after the change. Nobody can destroy an older case by shortening the time.
- A new function that returns people, counts or logs must be added to `hr_cases_silence_test.sql`.

## 1ba. Goals, one-to-ones and development (29/12/2026; live 30/12/2026)

- Tables are in `private` with no grants. The person reads and adds words; a manager needs `staff.reviews`, two-step sign-in and to manage that person today, never themselves. HR reads improvement plans of people at work, and the rest only after somebody leaves.
- Words can't be edited. The writer may take them back within 24 hours, until the other side has added something.
- A manager in the same role as the person doesn't see an improvement plan unless they wrote it or hold HR access.
- **One-to-ones and reviews** are read by the person and the manager who held them, not by another manager, a general manager or a new manager. A business can share them; that counts only for talks begun after it is switched on. Other managers see that a talk took place and when, never the words. After somebody leaves, HR reads them.
- The HR log never names a plan or the person in a successor entry. Notices carry no content. Successor notes are deleted the night after somebody leaves.

## 1bb. Payroll files, bonuses, tips and benefits (29/12/2026; live 30/12/2026)

- Private tables, reached only by functions. `pay.manage` or `hr.approve` with two-step sign-in, and only people of one's own properties. Never one's own pay, nor one's own request.
- Amounts are in no notice and no HR access log entry.
- A payroll file is written, replaced and taken back under one lock for the business. Taking back a downloaded file needs a tick that nobody was paid from it.
- Somebody with `hr.approve` sees the current rate of a person when they decide a pay change.
- `pay_file_overlap` needs `pay.manage`, two-step sign-in and the property. Notice `hr.approval_off` goes to the other approvers when the second person is switched off.

## 1bc. Surveys and questions to HR (29/12/2026; live 30/12/2026)

- An answer exists only as totals; no row links it to a person. Who answered is kept until the survey ends, the list 14 days more. Results open the day after the last day, from 5 answers.
- What is not prevented is written on the survey page and in `docs/legal/hr-dpia-surveys.md`: people's own words can identify them, everybody may give the same answer, and whoever runs the database or keeps its backups could compare before and after.
- The HR access log says that a question to HR was opened, not whose.

## 1ay. Faults, out-of-date saves and refusals (29/12/2026; live 30/12/2026)

- **Two anonymous functions** (`record_app_fault`, `health`), because a page can fail before anybody signs in. The first only adds a fault, with limits, and keeps no personal details or addresses with codes; nobody but a platform admin reads them (`admin_faults`). The second answers only whether the database is there.
- **Out-of-date saves** of allergens and controlled documents are refused in the database, not only on the page.
- **Same answer:** a person or staff document of another business is "not found", in the same words as one that does not exist (`same_answer_test.sql`).

## 1be. HR connections (29/12/2026; live 30/12/2026)

- What leaves is read at the moment of sending, through `hr_partner_pick`: only fields in the layout and allowed at that moment. The outbox holds no values, so a detail taken back between queue and send doesn't leave. `pickAllowed` in TypeScript is a second lock. There is no bank field and a database check refuses one.
- `hr_partner_batch`, `hr_partner_answers` and `hr_partner_come_in` are for the service role only. Errors, logs and history hold codes and counts.
- A file with a National Insurance number, address or birth date needs `hr.view` for everybody in it, after two-step sign-in.

## 1bf. HR plan and plans for changes (29/12/2026; live 30/12/2026)

- **Plans for changes** have the bar of a case (1az). One gate, `private.hr_changes_can_open`: listed, `hr.cases`, two-step sign-in, the property, and not affected. "No such plan" and "not for you" are both P0002 in the same words. No line in the HR access log or audit log; it has its own log. Notices say only "Something new for you to read".
- Naming somebody as affected takes their access away at once. A typed name that can mean somebody who can open it is refused until the person is chosen or the whole name is written.
- **Wages in Trends:** `pay.manage` and two-step sign-in, own people only, whole £100, never under 5 people, nor a month whose people differ from a shown month by 1 to 4.
- **Not prevented:** two months with the same people still show the change of one person's pay, rounded to £100; three months put together; somebody listed telling others; direct database access. Whoever has `pay.manage` can read the pay of people at their properties anyway.
- A new function that returns people, counts or logs must stay in `hr_cases_silence_test.sql`.

## 1bg. Erasing people and closed records (29/12/2026; live 30/12/2026)

- A closed record lets one change through: the name of somebody who no longer exists becomes empty (`private.only_person_gone`). With the person still there the change is refused, so nobody can use it to take a name out.
- A new table that points to a person and whose trigger refuses changes needs the same line, and a row in `erase_everywhere_test.sql`.

## 1bd. Hiring and the job page (29/12/2026; live 30/12/2026)

- **Locked until the business records its own DPIA** in HR set-up (`private.hr_part_on`). The job page needs that, its own switch and, for a real business, Taventra's own switch (`jobs_public`). Off, unknown, suspended and locked give the same answer.
- **Three anonymous functions** (`job_public_page`, `job_public_apply`, `job_public_status`). Visitors read no table and no file. Same defences as 1ap: a solved check for each sending, used once; and the business's daily limit. No answer and nothing on a link tells a sender that the same person had applied before, so there is no limit for one email either. The page can't be shown in a frame.
- **The applicant's link** holds 32 random bytes after `#`; only the hash is kept. The first link shows the stage; a later sending with the same email or phone gets a link that says only "received", so somebody else's email reveals nothing.
- **Files:** a one-time ticket (15 minutes) goes with the application. The Edge Function `applicant-file` checks size and bytes (PDF only), then writes to a private bucket nobody can list. Files are **not scanned for viruses**, and the page says so before one is opened. Opening is a signed link with a short life and a line in the HR access log.
- **Who:** `hr.hire` or `hr.approve`, two-step sign-in and the person's own places and departments. Nobody approves their own vacancy, sees a vacancy they applied for, or checks their own papers. An interviewer without `hr.hire` sees only the applicants they interview. Scores of others show after your own.
- **No automatic decision:** nothing adds scores up, orders, filters or refuses. The wrong answer to right to work is stored like any other.
- **New starter's papers** open only with `hr.view`. Notices hold no name, date or pay.
- **Accepted for now:** somebody willing to solve many checks can fill a business's daily limit; applicants are then asked to come back or call. A limit for each visitor belongs in the hosting firewall (LAUNCH_REMINDERS §7).
- Suites: `hr_vacancies_test.sql`, `hr_apply_test.sql`, `hr_applicants_test.sql`, `hr_hired_test.sql`, `hr_property_limits_test.sql`; Vitest `handler.test.ts`.

## 1ab. Security and performance review (Phase 8B, 04–05/12/2026)
An internal review, not a penetration test: it checks the rules in §2 across the whole product, and it is no substitute for an independent test before scale.

**Database**
- New automatic test `catalogue_test.sql` (8/8) inspects the database catalogue, so new tables and functions are covered without writing a test for each:
  - K1: RLS is on for every table in `public` and `private`.
  - K2: every `public` table has a policy (`clock_pins` deliberately has none: only kiosk functions read it).
  - K3: no policy applies to `anon` or to every role. All 264 policies are for signed-in users.
  - K4: every SECURITY DEFINER function has `search_path = ''`.
  - K5: signed-out visitors can call only `get_invitation`, `request_access`, `kiosk_info` and `kiosk_clock`, and nothing in `private`.
  - K6: every SECURITY DEFINER function in `public` that signed-in users can call checks who is calling.
  - K7: every foreign key has an index.
  - K8: no storage bucket is public.
- Fixed: RLS turned on for six `private` tables that had it off: `platform_admins`, `demo_sessions`, `platform_audit_log`, `app_settings`, `showcase_demo` and `action_alerts`. They were already unreachable through the API (no grants, schema not exposed), so this is defence in depth. Migration `p8b_private_tables_rls`.
- All 43 database test suites were run on 05/12/2026 against the live development database, and all pass.
- Fixed a stale test: `food_safety_test.sql` F9 still looked up missed cleaning in the Action Centre by the task's id. Since the 04/12 bug fix (`bugfix_action_centre_items`), each missed period has its own line and its own id. The product was right; the test now checks the per-period ids (12/12 again).
- Fixed: 172 foreign keys had no index. This slowed deletes, cascades and joins, and the advisor flagged them. Migration `p8b_foreign_key_indexes` adds them.
- Public functions:
  - `request_access` checks lengths and allows 3 requests a day per email and 100 a day in total.
  - `kiosk_identify` and `kiosk_clock` pause a tablet after 5 wrong PINs in a row, or 10 in 15 minutes: 2 minutes first, up to 15 when repeated (§1au).
  - `get_invitation` looks up a hashed token only.
- Storage: all 6 buckets are private, with size and file-type limits. Paths start with the business and the person's folder. Reading a file is tied to being able to see its record, and files are served by short signed URLs.

**App**
- All 38 server action files checked: each one checks the sign-in, business, module and permission, then validates input with Zod. The public ones (sign-in, request access, invitations, kiosk) validate input too.
- Route handlers:
  - the notification link only redirects inside `/app/{business}/`;
  - `auth/confirm` uses `safeNextPath`.
- Headers, added:
  - `upgrade-insecure-requests` in the production CSP;
  - a tighter `Permissions-Policy`: camera and location for this site only; microphone, payment, USB, serial and topics off (Bluetooth removed 05/12/2026: browsers do not recognise it and logged a console warning);
  - `Cross-Origin-Opener-Policy: same-origin`.
- Secrets: a scan of the whole git history found no keys or passwords. Only `.env.example` is tracked.
- Dependencies: `pnpm audit` finds 1 moderate advisory, in `glob` (GHSA-c6wh-w8c3-cv3g), reached only through `exceljs` → `archiver`. The advisory concerns the `glob` command-line tool, which the app never runs, so the risk is accepted until `exceljs` updates.

**Performance**
- Action Centre: about 70 assignee options were drawn into each of about 69 items, so the page was 773 KB of HTML. The owner and snooze controls now load only when opened, from one shared list. The page is now 404 KB, and its median time from the sandbox went from about 10 s to 3 s.
- Every page sent the whole 262 KB message file to the browser. It now sends only the namespaces client components use (pages are 10–17% smaller). A unit test fails if a client namespace is missing from the list.
- The 1,000-row limit: these reads now page past 1,000 rows (`fetchAll`, and the new `fetchInChunks` for long id lists):
  - the Action Centre list;
  - people and memberships;
  - team assignments;
  - availability;
  - certificates and skills;
  - rota tag members;
  - allergen ingredients and dishes.
  Open handover issues are now counted for the current property in the database instead of loading 300 rows for the whole business.
- JavaScript per page is 160–246 KB compressed. Only food safety loads the Supabase browser client, for photo uploads.
- Database time for the Action Centre is 0.3–0.5 s for the demo manager. Page times measured from the cloud sandbox include about 250 ms per round trip to London, so they overstate what users see. They were also taken while the database test suites were running, so the Reports and dashboard times (5–11 s) need re-measuring on the deployed site.

**Accepted or left to the owner**
- Styles keep `'unsafe-inline'`: React `style` attributes need it, and CSS cannot run code. Scripts no longer do (see "Owner follow-up" below).
- The request-access check (below) stops scripted posts and makes each request cost work, but a determined sender running a real browser can still fill the 100-a-day cap. If that happens, add a third-party CAPTCHA such as Cloudflare Turnstile. That is a new sub-processor, so it would need a privacy notice change.

**Owner follow-up (05/12/2026: "You can do this for me")**
- **Scripts need a nonce.** `src/proxy.ts` makes a fresh random nonce for every request and sets the CSP (`src/lib/csp.ts`):
  - `script-src 'self' 'nonce-…' 'strict-dynamic'`, with no `'unsafe-inline'`;
  - Next.js adds the nonce to its own scripts, and the root layout adds it to the theme script;
  - an injected `<script>` tag or inline event handler is blocked.

  As a result, every page is now rendered per request; only the icon and manifest stay static. The CSP moved from `next.config.ts` to the proxy. The other headers are unchanged. Unit tests are in `csp.test.ts`.
- **A check on the request-access form, with no outside service** (migration `p8b_request_access_challenge`):
  - The page gets a challenge signed with a key that only the database can read.
  - While the person types, the browser finds a number whose SHA-256 with the challenge starts with 17 zero bits. This takes about 1–3 seconds, done in batches so the page stays responsive.
  - `request_access()` refuses the request unless:
    - the signature is right;
    - the answer is right;
    - the page was loaded at least 3 seconds and at most 2 hours earlier;
    - the challenge has not been used before (used challenges are kept 3 hours).
  - The old five-argument function without the check was dropped, so the check cannot be skipped.
  - The challenge contains no personal data. There is no puzzle to solve, which helps accessibility. The form now needs JavaScript and says so if the check cannot run.
  - Tests: `access_challenge_test.sql` 9/9 (signature, answer, too fast, expired, replay, the old function gone, private helpers closed to signed-out visitors), `proof-of-work.test.ts`, and `access_demo_test.sql` updated.
- These Supabase settings are the owner's to change (LAUNCH_REMINDERS §1):
  - leaked-password protection;
  - the `pg_net` extension in the `public` schema.
- Some reads still load one row per member and are fine until a business has 1,000 people (LAUNCH_REMINDERS §5):
  - staff profiles, rota people, leave requests and shift claims on the rota;
  - memberships on the staff reports;
  - the stock item cap in the Assistant;
  - maintenance asset lists.
- An independent penetration test needs budget approval (LAUNCH_REMINDERS §2).

### 1zz. Nothing is deleted by accident (01/01/2027, not live)

- **What:** triggers on `organisations`, `locations`, `departments` and `memberships` (20270205100010) refuse to delete a real business, a property or department of one, or a person's place in one, for every role, the service role and the table's owner included. 337 tables go with a business and 124 with a property. The four tables can't be emptied with `TRUNCATE`, and a real row can't change its business or the day it was made.
- **What may go:** a demo that was not bought; rows made in the same transaction; a deleted person whose kept-until date has passed and who isn't on hold (`private.purge_deleted_members`).
- **A real business can't become a demo**, because ended demos are deleted at night.
- **What it doesn't stop:** our own code deleting or emptying another table (time entries, job positions, events), with the service role. And somebody with the owner's database password can switch a trigger off. Only a copy elsewhere helps against that: plan `2027-01-01-data-safety-and-backups.md`, stage 2.
- **Closing a business on purpose** needs a migration written for it that switches `a_business_stays` off and on again around one named business, with the owner's written yes, until stage 4 exists.
- **Clean-ups:** each is listed in `docs/WHAT_IS_DELETED.md`. Suites: `business_stays_test.sql` 14/14, `clean_ups_listed_test.sql` 3/3.

### 1aaa. The figures of reports stay, the person doesn't (01/01/2027, not live)

- **What:** `private.purge_deleted_members` first calls `private.keep_nameless` (20270206100010). It makes a new suspended membership with a new id, on a new account without an email or a password, called "Former colleague". What reports count moves to it (of leave, only what was approved). `private.forget_person` then walks every table of that business through the catalogue, tables made later too, and replaces or empties the old user and membership id in id, list, JSON and text columns; names go by an explicit list of columns. Then the real membership, the invitations (by account or email address) and, if nobody else needs it, the account are deleted. Free text, photos and payroll details don't move.
- **The audit log** (`private.blank_person_audit`, last): `actor_id` is emptied for everything the person did, because one id on all lines would lead from a nameless clock-in to an approval with a name. Lines about the person keep only times, places and states; in all others ids and names go.
- **Names kept on purpose:** `allergen_dish_versions.approved_by_name` and `ev_sheet_versions.snapshot` (approved and issued records don't change). Their ids are emptied, so nothing nameless leads to them.
- **Somebody who works in another business too** keeps the account; this business is cleaned in the same way, the other one isn't touched.
- **One new account for each person and business.** Two businesses can't be matched, and nothing links the new id to the old one. It can still be guessed in a small team, so it is treated as personal data: the same RLS, `hr.view` / `pay.manage` with two-step sign-in, and Finance's smallest group of 5.
- **The guards that it has to pass** (every row check that can refuse a change: locked weeks, approved hours, immutable records and the like) open only while `taventra.erasing_person` is set by the clean-up (`private.erasing_person()`). For a connection of the app (`authenticator`) the answer is always no, whatever is set. No signed-in person can run the clean-up. A new guard needs the same line, and a new column with a name has to be listed; `erase_walk_test.sql` W1 and W2 fail otherwise.
- **Counts without guests:** `private.ev_enquiries_past` and `private.spa_waitlist_past` hold numbers only, with RLS on and no grants; the report functions add them after their own checks.
- **Refusals:** `organisations.refusal_text_months` (3 to 72, starts at 12) is changed with `org.manage`. Only the description and notes go.
- **Too long a period is refused, never cut:** `fetchAll` returns an error above 100,000 rows instead of a part.
- **Breaks in the hours report:** `private.break_totals` adds them up once, for callers with `reports.view`; the report joins them to the clock-ins the caller can see under RLS, so nobody sees more.
- Suites: `reports_stay_test.sql` 22/22; `erase_walk_test.sql` 12/12 (local and CI only) gives somebody a hand in every table, erases them and searches every text, JSON and id column.

### 1zzb. Work of people who left (01/01/2027, not live)

- **Giving work** to a person is checked when they are given it, in the database: a shift needs somebody who works at that property on that day (`private.member_works_on()`), a task an active member who may see it. What was given before they left doesn't stop later changes by others.
- **`publish_rota_week()`** is `SECURITY DEFINER` with an empty `search_path`; it checks `rota.manage`, the property and the caller's departments, and names only people whose shifts the caller may manage. **`assign_open_shift()`** runs as the caller, so RLS and the triggers of the rota decide; it locks the shift and its claims.
- **Names of leavers** come from `listFormerPeople()` in `src/core/people.ts`, read as the signed-in person: RLS on `memberships` and `profiles` decides, and nobody sees a name that they could not read before.
- **Lost connection:** `keepOnLoss()` (`src/components/forms/connection.ts`) never says "nothing was lost, try again" when the request may have arrived, unless sending it again is harmless. Redirects and "not found" pass through. `direct-calls.test.ts` fails when a component calls a server action without it.
- **Signed out:** the proxy answers a server action without a session with 401 `SIGNED_OUT` instead of a redirect, so the open form keeps what was typed (`src/lib/stuck.ts`). Nothing is done and nothing else is said; pages still go to sign-in.
- Suites: `leavers_test.sql` 33/33, `scripts/db-local/races.sh` R41 to R44.

## 2. Rules (mandatory)

1. **Never** commit secrets. Only `.env.example` with placeholder names is committed.
2. The Supabase **service-role / secret key never reaches the browser** and is not needed in Phase 1–3. If ever required (e.g. Stripe webhook), it lives only in server-only modules (`import 'server-only'`) and hosting env vars.
3. **RLS enabled on every table** in exposed schemas, with explicit policies. A table without policies is a failed review.
4. **Explicit grants** in migrations (`grant select, insert ... to authenticated`); `anon` gets nothing unless deliberately public.
5. **Security-definer functions** set `search_path = ''` and fully qualify objects; they check `auth.uid()` membership themselves.
6. **Server-side checks** on every mutation: authenticate → resolve organisation from URL → verify membership, permission and module → validate input with Zod → act. UI hiding is never a control.
7. **No trust in client-supplied `organisation_id`** without membership verification (RLS enforces it again).
8. **Storage**: private buckets only, org-prefixed paths, storage RLS, signed URLs with short expiry, MIME/size validation.
9. **Audit trail** for auth events, role/permission changes, module changes, publish/approve actions, and edits to regulated records.
10. **Dependencies**: lockfile committed, Dependabot/`npm audit` in CI, minimal dependencies.
11. **Headers**: CSP with a per-request script nonce (`src/proxy.ts`, no `'unsafe-inline'` for scripts), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (camera allowed for evidence capture only on app origin).
12. **Auth**: email confirmation on, password minimum 10 characters + breached-password check where available, rate limits on auth endpoints, MFA offered to Owner/Admin roles (Phase 6+), session refresh in middleware.
13. **Tests**: every tenant table gets RLS tests proving user A cannot read/write org B, and lower roles cannot perform higher-role actions.



## 3. UK GDPR / DPA 2018 considerations

| Topic | Approach |
|---|---|
| Roles | Customer (hospitality business) = **controller** of employee data; Taventra Hub = **processor**. Needs a Data Processing Agreement and privacy notice before any pilot. |
| Data location | **London (eu-west-2) since 02/12/2026** (previously eu-west-1, Ireland; that project is paused). EU→UK transfers are covered by UK adequacy regulations for the EU **[verify status at pilot time]**. Supabase sub-processors to be listed in our privacy notice. A London region (eu-west-2) would avoid the question entirely but requires a new project; decision recorded in PROJECT_PLAN outstanding decisions. |
| Minimisation | No national insurance numbers, bank details, health data or right-to-work documents in MVP. Employee documents module (later) needs a DPIA first. |
| Retention | Configurable per organisation; defaults documented before pilot (food safety records often kept for a defined period by policy). |
| Data subject rights | Export and erasure procedures; audit logs pseudonymise actor on erasure rather than deleting records needed for food safety evidence (legal basis assessment required). |
| Breach | Incident response runbook before pilot (72-hour ICO notification where required). |
| Children | Under-18 staff are common in hospitality; no special-category data processed; review in DPIA. |
| Location (clocking) | Device location stored only with each clock-in/out event (not tracked), to show the person was at work. Shown to the person and their time managers. Needs a line in the customer's staff privacy notice and a DPIA before a pilot; retention to be set with the other timesheet retention defaults. |

## 4. Product liability wording

- Taventra Hub supports record-keeping; it **does not guarantee** food safety, allergen accuracy or legal compliance.
- Allergen information is shown as **approved by [named manager] on [date]**; the system never states a dish is safe for an allergic customer.
- Starter templates are labelled as examples to be adapted and approved by the business.
- Wording to be reviewed by a qualified adviser before commercial launch (cost not yet approved).

## 5. Known risks

| Risk | Mitigation |
|---|---|
| Free-tier project pauses after ~1 week of inactivity | Acceptable in development; must move to a paid plan (approval needed) before real customer data. |
| No automated backups on Free plan [verify] | Do not store real customer data on Free tier; manual `pg_dump` exports during pilot preparation. |
| GitHub integration auto-applying migrations | Confirm settings; use branch protection and PR review on `main`. |
| Offline data on shared devices | Clear IndexedDB on sign-out; per-user outbox; short session lifetime on shared kiosks. |
