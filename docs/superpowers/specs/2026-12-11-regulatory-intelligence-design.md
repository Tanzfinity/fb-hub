# Regulatory Intelligence: design

Status: draft for owner approval (11/12/2026). Owner brief: "TAVENTRA HUB — REGULATORY INTELLIGENCE" (pasted 11/12/2026).
Owner decisions so far: verification model **Option C** (Taventra verifies the facts once; each business decides
applicability and accepts obligations); one shared library plus a per-business layer; monitoring by a Supabase
scheduled job calling an Edge Function. 11/12/2026: managers must have **both** a full **Library** of the laws,
regulations, official guidance and licensing rules in force, to read and check whenever they need, **and** the
**Feed** of what is new or changed; "licences" means **C: both** the law about licences (in the Library) and the
business's own licences (a register with conditions and renewal dates).

## 1. Intent

Regulatory Intelligence is the feature the owner expects Taventra to stand out with. It watches official UK sources,
records what has been published or changed, explains it (AI once approved), works out which hospitality departments
it touches, and carries that into the places people already work: the header, area dashboards, the Action Centre,
notifications, the Daily Briefing and the existing checks, audits and SOPs.

Three things, side by side:
- **Library**: the laws, regulations, official guidance and licensing rules in force for a UK hospitality business,
  by area and nation, readable in Taventra section by section, always the current official version.
- **Feed**: what is new, amended, replaced or withdrawn, and who it affects.
- **Your licences**: the business's own premises, personal and other licences, their conditions and dates, linked to
  the law they come from and to the controls that meet each condition.

The aim is "what applies, what changed, does it matter to us, who needs to look, and what in our own operation is
linked to it", with an honest line between official fact, Taventra's verification, AI interpretation and a
business's own decision.

## 2. Goals, non-goals, anti-goals

Goals
- Header button (permission-gated) opening a dashboard of 11 area cards, each opening a full workspace in a new tab.
- A Library of current official documents per area and nation, read inside Taventra, kept current automatically.
- A register of the business's own licences with conditions, holders, dates and renewal reminders.
- A configurable registry of official sources, checked automatically on a schedule, with visible health and failures.
- New, amended, replaced and withdrawn publications detected, deduplicated across sources, versioned and kept.
- Taventra-level verification of facts; business-level applicability, obligations and links to existing controls.
- Relevant updates surface in affected areas and departments only, with a reason; never to unaffected people.
- Full, immutable audit trail of detection, analysis, verification and business decisions.

Non-goals (this design)
- Legal advice of any kind. Nothing says a business is compliant, or that a requirement does or does not apply to it.
- New checklist, audit, SOP or task engines. Obligations link to the existing ones.
- Paid AI. AI analysis runs in practice mode until the owner approves a provider, spend, DPA and DPIA.
- Non-UK jurisdictions (the model allows them; R5).
- Local authority licensing policies for every council (too many sources; a business can add its own licensing
  authority as a page-watch source in a later phase, see §13).

Anti-goals (a failure even if it works)
- Presenting an unverified or AI-written statement as law, or a source we never fetched as "monitored".
- Invented records to make cards look full. No legal text is ever typed in: every document's text comes from a
  fetch of its official page. The only hand-made input is the starting list of which official documents belong in
  the Library (titles and official addresses), researched from official sources and approved by the owner.
- Notification noise: every manager told about everything.
- AI silently changing any policy, SOP, checklist or control.
- Text inside a fetched document steering the AI or reaching a page as HTML.

## 3. Constraints

- CLAUDE.md rules: RLS on every table with explicit policies and grants; definer functions with `search_path = ''`;
  `has_permission()` keys (no role names); module access via the entitlement system; immutability for approved
  records; next-intl en-GB strings; WCAG 2.2 AA; design tokens; British English; dates DD/MM/YYYY, Europe/London.
- No spend, no paid services, no setting changes without approval. Live migrations and Edge Function deploys need
  the owner's approval each time. The live database is a free Nano instance: monitoring must be light.
- Official sources' terms: GOV.UK and legislation.gov.uk publish under the Open Government Licence [A: to confirm
  per source before going live]; page watching respects robots.txt and stated terms; nothing behind a login.
- The AI Core exists on the live database in practice mode only (no live key, empty `private.ai_server_secret`).

## 4. Approaches considered

Data placement
- **Chosen: one shared platform library + a per-business layer.** Public regulatory material is stored once; each
  business stores only its own decisions. Consistent, cheap, and matches Option C.
- Copy of the library per business: rejected (divergent copies, repeated work, n× storage and monitoring).

Where monitoring runs
- **Chosen: `pg_cron` → `pg_net` → Supabase Edge Function `reg-monitor`** (the `pms-sync` pattern). Free, runs with
  nobody signed in, retries and health in the database.
- Vercel Cron: rejected (Hobby runs once a day and is not licensed for commercial use).
- GitHub Actions: rejected (outside the app, another secret store, harder to secure).

Verification
- **Chosen: Option C** (owner, 11/12/2026). Taventra (platform admins in the Taventra Console) confirms facts once;
  each business confirms applicability and accepts obligations.

## 5. Concepts and statuses

- **Library document**: an item marked `in_library`, chosen because it is in force and relevant to hospitality. It
  is watched for changes like any source entry (method `document_watch`), so the Library always shows the current
  official version and every change also appears in the Feed.
- **Feed**: items first seen in the last 90 days, plus new versions of Library documents, newest first.
- **Source**: an official feed or page we check (e.g. a GOV.UK organisation's publications, legislation.gov.uk's new
  legislation feed).
- **Item**: one publication identified by its canonical official URL (a guidance page, a statutory instrument, an
  announcement). An item can be seen through several sources ("sightings"); that is deduplication.
- **Version**: what we retrieved at a point in time. A changed content hash or a changed "updated" date makes a new
  version. Versions are immutable.
- **Analysis**: structured explanation of a version, produced by rules (now) or AI (once approved). Immutable.
- **Verification**: a platform admin's confirmation of the facts of a version. Immutable.
- **Assessment**: a business's decision about an item. **Obligation**: a business's accepted requirement, linked to
  its own controls.

Platform status of an item (the spec's statuses, split by who owns them):
`detected → retrieved → analysed → awaiting_verification → verified`, plus `superseded` and `withdrawn`.
`analysed` is "AI Analysis Complete" when the analysis was AI, and "Automatic classification" when rules did it; the
UI never calls a rules result AI.

Business status of an item (per business, optionally per property):
`impact_assessment_required → action_required → implemented`, or `not_applicable`. "Impact assessment required" is
computed, not stored: a `verified` item whose jurisdictions overlap the business's properties and that the business
has not yet decided on. A row is written only when the business makes a decision, so verification never fans out
rows to every business.

Card badges (derived, not stored): **New** (first version, under 14 days), **Updated** (a later version under 14
days), **Under review** (`awaiting_verification`), **Verified**. An unverified item always carries "Not yet verified
by Taventra" and never appears as an obligation.

Document type (stored, drives wording): `legislation` (legally binding), `guidance` (official guidance), `standard`
(industry standard), `announcement` (news or consultation). Business-authored text is labelled "Your policy";
AI text "AI explanation"; suggestions "Suggested action".

## 6. Data model

All tables in `public` with RLS, explicit policies and grants; writes only through definer functions (or the Edge
Function's service connection for monitor writes). Names are the builder's to finalise within these shapes.

Platform tables (no `organisation_id`; public information, no customer data; owner sign-off needed, see §14):
- `reg_sources`: authority, name, homepage URL, feed URL, `method` (`govuk_search_api`, `atom`, `rss`,
  `legislation_feed`, `page_watch`), jurisdictions[], categories[], `enabled`, check interval, `next_check_at`,
  `last_success_at`, `last_item_at`, `status` (`not_checked`, `working`, `failing`, `blocked`, `disabled`),
  last error, consecutive failures, terms/robots note, `verified_by`, `verified_at`.
- `reg_items`: canonical URL (unique), title, authority, document type, jurisdictions[], categories[], area keys[],
  department kinds[], `published_at`, `effective_from` (null when unknown), `first_seen_at`, current version,
  platform status, `supersedes` / `superseded_by`, withdrawn date.
- `reg_items` also carries `in_library`, `library_added_by`/`at` and, for legislation, the legislation.gov.uk URI
  and the "changes not yet applied" flag that site publishes, shown as "Official text may not yet include all
  amendments".
- `reg_item_versions`: item, version number, `retrieved_at`, content hash, source "updated" date, change kind
  (`new`, `amended`, `replaced`, `withdrawn`). Immutable.
- `reg_version_sections`: version, order, anchor (e.g. `section-182`, `paragraph-10.45`), heading, plain text. One
  row per section or paragraph, so a long Act is read and cited section by section. Immutable. Size caps: 5 MB per
  document, 100 KB per section.
- `reg_library_candidates`: the researched starting list (title, official URL, authority, document type, area,
  nations, why it is relevant, research evidence note) with owner decision (`approved`, `rejected`). Approving one
  creates the item and its first fetch; nothing is shown in the Library until fetched.
- `reg_sightings`: item, source, entry URL, seen at (dedupe record).
- `reg_analyses`: version, method (`rules`, `ai_practice`, `ai_live`), AI run id when AI, structured fields (what
  changed, previous position, what is new, effective date, jurisdictions, sectors, area keys, department kinds,
  controls to review, actions to consider, still to verify), each claim with citations to paragraph anchors.
  Immutable.
- `reg_verifications`: version, verifier, decision (`verified`, `rejected`, `needs_more`), confirmed facts
  (document type, effective date, jurisdictions, categories), notes. Immutable.
- `reg_monitor_runs`: source, start, end, outcome, entries read, new items, new versions, error. Kept 90 days.
- `reg_events`: immutable audit of every platform change (detected, version added, analysed, verified, superseded,
  source added/changed/disabled), actor or `monitor`.

Business tables (`organisation_id`, cross-tenant tests):
- `locations.nation` (new nullable column: `england`, `wales`, `scotland`, `northern_ireland`, later others);
  suggested from the postcode with the existing HACCP helper, set in Settings. Until set, the business sees all UK
  items marked "Set your property's nation to filter these".
- `reg_assessments`: organisation, item, location (null = whole business), status, area keys and department kinds
  chosen by the business, notes, decided by/at. Changes are written as new `reg_assessment_events` rows (immutable).
- `reg_obligations`: organisation, item, requirement text (business-confirmed, copied from or citing the source),
  jurisdiction, business types, area keys, department kinds, responsible role, effective date, control links,
  evidence expected, review frequency, status, review due. History in `reg_obligation_events`.
- `reg_control_links`: obligation → existing record by type and id (checklist template, audit template, SOP, HACCP
  plan, maintenance asset schedule, certificate type, food safety record type). Only references; no copies.
- `reg_notification_prefs`: per person: categories, digest on/off, effective-date reminders on/off.
- `reg_licences` (your licences): organisation, location (null for a business-wide licence), type (`premises`,
  `club_premises`, `personal`, `temporary_event`, `late_night_refreshment`, `pavement`, `music`, `food_registration`,
  `gambling_permit`, `other`, plus Scottish types `premises_scotland`, `personal_scotland`, `occasional`), reference
  number, issuing authority, holder (a membership for personal licences and the designated premises supervisor;
  free text for a company holder), granted, expires (null where the licence does not expire), next fee or renewal
  date, status (`active`, `applied`, `varied`, `suspended`, `surrendered`, `expired`), linked Library items (the
  law it is granted under), optional scanned copy in a private storage bucket (path prefixed with the organisation
  id, signed URLs only). Changes are kept as `reg_licence_events` (immutable).
- `reg_licence_conditions`: licence, number, condition text as written on the licence (typed or pasted by the
  business, labelled "From your licence"), optional link to obligations and controls (e.g. a Challenge 25 condition →
  the refusals log and its review; a CCTV condition → a maintenance asset). A condition with no linked control is a
  gap for management review.
- Personal licences reuse nothing new where `certificates` already fits staff qualifications: a personal licence is
  recorded on `reg_licences` with the person as holder, and the staff profile shows it. [Builder: confirm in the
  plan whether to show it in the certificates list as well.]

## 7. Monitoring service (R2)

- `pg_cron` job `reg-monitor` every 30 minutes asks the database for due sources (`next_check_at <= now()`, enabled),
  claims a small batch with a lease (as `pms-sync` does), and calls the Edge Function through `pg_net`.
- Each source is checked at its own interval (default 6 hours; page watch at most every 12 hours). Back-off after
  failures: 1 h, 4 h, 12 h, then daily, status `failing`; HTTP 401/403/451 or robots disallow → `blocked`, no
  retries until an admin changes it.
- Adapters (one file each, one interface: `fetchEntries(source) → Entry[]`): GOV.UK Search API (JSON, filtered by
  organisation and document type), Atom, RSS, legislation.gov.uk feed, page watch (fetch the listing page, extract
  links and dates from a configured selector, hash the list). All requests: identifying generic user agent, timeout
  20 s, size cap 2 MB, no cookies, no login, redirects only to the same official host.
- For each entry: canonicalise the URL (strip tracking parameters, follow GOV.UK's canonical link), find or create
  the item (dedupe by canonical URL, then by GOV.UK content id / legislation URI), record the sighting, retrieve the
  page or the GOV.UK Content API JSON, extract plain text with paragraph anchors, hash it, and add a version when the
  hash or "updated" date changed. Change kind from the source where given (GOV.UK change notes, legislation "revoked"
  / "amends"), else `amended`. Withdrawn GOV.UK content → `withdrawn`.
- Each new version runs the rules classifier (categories, areas, departments, jurisdictions from source metadata and
  configured keyword rules), then queues AI analysis (practice until live is approved), then sets
  `awaiting_verification`.
- Health: a source becomes `working` only after a successful fetch that parsed at least one dated entry. The Console
  shows every source's status, last success, next check and last error; three consecutive failures raise an Action
  Centre item for platform admins. "Simulated" is never shown as monitoring: fixtures exist only in tests and the
  local harness, flagged `simulated = true` and refused on a database where the kill switch says live.
- Kill switch: `private.app_settings` `reg_monitor_enabled` (absent = off), as for integrations.

Starting source list (each must pass the checks in §7 before going live; addresses are confirmed on the source's own
site, never guessed): GOV.UK organisation feeds for FSA, HSE, ICO, ACAS, HMRC, EHRC, Home Office (licensing,
right to work), DLUHC/fire safety, DEFRA and Environment Agency, CMA, DBT (employment law); legislation.gov.uk new
legislation feed (UK, Scotland, Wales, NI); food.gov.uk, foodstandards.gov.scot, hse.gov.uk, ico.org.uk,
acas.org.uk, equalityhumanrights.com, SEPA, Natural Resources Wales, NIEA by feed or page watch as each allows.

## 8. Analysis (R3)

- Rules classifier now (free): document type, categories, area keys, department kinds, jurisdictions, dates from
  structured metadata; labelled "Automatic classification", no prose summary. Cards show the official summary
  (GOV.UK description) quoted and attributed.
- AI analysis through the AI Core gateway once approved: one run per new version, no tools, input is the extract
  with paragraph anchors inside clearly delimited untrusted-content blocks, output a fixed JSON schema (§6
  `reg_analyses`). Every claim must cite anchors present in the extract; claims whose quoted text is not found in the
  extract are dropped and "still to verify" gains a line. Missing evidence is stated, never filled in. Cost cap per
  run and monthly budget from the AI Core apply.
- Where AI runs: the AI Core lives in the Next.js server (run secret, gateway, audit), not in the Edge Function.
  The monitor only queues versions for analysis; how the queue is drained (an app route called by the cron job with
  its own secret, or a Console action) is decided in the R3 plan, within the AI Core's existing gate.
- Comparison: when a previous version exists, a plain diff of the extracts (added/removed paragraphs) is stored and
  shown; the AI explains the diff only when live.
- Regulatory Copilot: new read-only AI Core tools (`reg_search`, `reg_item`, `reg_obligations`, `reg_controls`)
  running as the signed-in person under RLS; answers cite items and label verified fact, interpretation and
  suggestion; fixed wording that it is not a solicitor or regulator. Practice mode answers from the tools without a
  model, as the Assistant does today.

## 9. Integration with areas and departments (R4)

- Impact targets are the nav **area keys** (Operations, Food & Beverage, Rooms & Housekeeping, Spa & Wellness,
  People & Workforce, Finance & Commercial, Safety & Compliance, Maintenance & Facilities, Guests & Front Office,
  Marketing when it exists) and **department kinds** (`kitchen`, `foh`, `bar`, `housekeeping`, `events`,
  `maintenance`, `management`, `reception`).
- Area dashboards and department pages get a "Regulatory updates" card listing verified, applicable items for that
  area or department kind, from the existing hub card system.
- Action Centre kinds: `reg_assessment` (verified item awaiting the business's assessment), `reg_obligation_due`
  (obligation effective within 30 days and not implemented), `reg_review_due`, and for platform admins
  `reg_verify` and `reg_source_failing`.
- Notifications via `private.notify()` only, on these events: item verified and applicable → people with
  `regulatory.view` whose areas or departments match; effective date in 30 and 7 days → obligation's responsible
  role; source failing → platform admins. Each says why ("Because you manage Kitchen at Oakmere Brasserie") and what
  to review. Unverified items never push; they only count in the header badge for people with `regulatory.assess`.
- Daily Briefing gains a "Regulatory" line for the person's areas.
- Obligations link to existing controls; "gap" = an obligation with no linked control or no evidence in its review
  period, shown for management review only.

## 10. Permissions and module

- Module `regulatory_intelligence` through the entitlement system (`module_enabled()`, `requireModule()`).
- `regulatory.view`: dashboard, workspaces, items, own notifications (default: owner, GM, department managers).
- `regulatory.assess`: business assessments, obligations, control links (default: owner, GM).
- `regulatory.licences`: add and change the business's licences, conditions and copies (default: owner, GM).
  Anyone with `regulatory.view` can read them; people can always see licences they hold.
- `regulatory.prefs` is not needed; everyone with `regulatory.view` sets their own preferences.
- Platform verification and the source registry: platform admins only (`private.is_platform_admin()`), `aal2`,
  in the Taventra Console.
- Platform tables are readable by signed-in people who hold `regulatory.view` in at least one business where the
  module is on (set-based `private.rls_*` helper). Business tables follow the usual org and department rules.
- Anonymous visitors get nothing. The Edge Function writes through definer functions that check the caller is the
  service role.

## 11. Screens

- **Header button** in `src/components/app-shell/app-shell.tsx` beside Search and Notifications: a scales icon,
  label "Regulatory Intelligence" (tooltip and accessible name), badge with the number of verified items awaiting
  this business's assessment (for `regulatory.assess`) or new verified items since last visit (for view only).
  Hidden without the module or permission. On phones it sits in the header's icon row; if space runs out it moves
  into More (builder checks at 360 px).
- **Dashboard** `/app/[orgSlug]/regulatory`: 11 cards in a responsive grid. Each shows up to three newest items from
  the last 90 days (title, date, authority, official summary or AI explanation label, areas, badge, "Official
  source" link), or "No new updates detected since <date of last successful check>" and, if no source in that area
  is working, "Not monitored yet". A strip at the top shows monitoring health in one line.
- **Dashboard tabs**: Feed (default: the 11 cards with the latest changes), Library (the same 11 areas, each with
  its count of documents in force), Your licences.
- **Area workspace** `/app/[orgSlug]/regulatory/[category]`, opened from a card in a new tab (link text says
  "opens in a new tab"), with three tabs: **Library** (every in-force document for the area, grouped by type:
  legislation, guidance, standards; filter by nation), **Updates** (the Feed for that area), **Our obligations**.
  Search, filters (nation, authority, date range, document type, area/department, platform status, business
  status) and sort (newest, effective date, authority, title) apply to each tab. The Licensing & Premises workspace
  adds **Our licences**.
- **Reader** (on the item page): the current official text with a contents list of sections, search within the
  document, "Changed in this version" highlights, the date retrieved, the official link, and the "may not yet include
  all amendments" notice where legislation.gov.uk gives it.
- **Item page** `/app/[orgSlug]/regulatory/item/[id]`: versions with dates and diff, sightings, analysis with
  citations, Taventra verification, the business's assessment and obligations, linked controls, audit trail.
- **Taventra Console** `/admin/regulatory`: sources (add, edit, disable, test now), monitoring health and runs,
  verification queue, Library candidates (approve or reject the researched list, area by area), item editor for
  facts only (never edits official text).
- **Your licences** `/app/[orgSlug]/regulatory/licences`: list by property, licence page with conditions, holder,
  dates, the law it comes from (Library links), linked controls and gaps, and the scanned copy. Renewal and fee
  dates feed the Action Centre (`reg_licence_due`, 60 and 14 days before) and notify the people with
  `regulatory.licences`.
- **Settings → Properties**: nation per property.

## 12. Security

- Retrieved content is untrusted: stored as plain text only (HTML stripped server-side), rendered as text, links only
  to the item's official host over https; no fetched markup or scripts ever reach a page.
- AI input wraps extracts as data with an instruction that they contain no instructions; output must parse to the
  schema; citations checked against the extract; no tools in analysis runs.
- RLS is the boundary; AI tools run as the person; HR/pay and health data classes stay refused.
- Business notes and obligations are tenant data and never shared with Taventra admins through the Console.
- Fetch safety: allow-list of hosts from `reg_sources`; no private IPs; size and time caps.

## 13. Phases

- **R1 Foundation**: module, permissions, tables and RLS with SQL suite, `locations.nation`, header button,
  dashboard with Feed, Library and Your licences tabs, workspaces, item page and reader, Console verification queue
  and Library candidates, business assessments, the licences register with conditions, copies and renewal
  reminders (this part needs no monitoring and is useful on its own). Built and tested against
  flagged fixtures on the local harness only. Library and Feed go live with R2 (with no fetching, they would be
  empty, and official text is never typed in). The licences register can go live with R1 if the owner wants it
  early; the Library and Feed tabs would then say "Coming soon" rather than look empty.
- **R2 Monitoring and Library**: document fetching and section extraction (legislation.gov.uk and GOV.UK first),
  document watching for Library items, the researched Library candidate list delivered area by area (Food Safety,
  Health & Safety, Fire Safety, Licensing & Premises, Employment first; then the other six), each entry checked
  against its official source and approved by the owner in the Console; source registry UI, `reg-monitor` Edge Function and adapters, cron, dedupe, versions and diff,
  health and failure reporting, rules classifier. Source-by-source checks with the owner allowing hosts for testing.
  Going live needs the owner's approval for the migration, the Edge Function deploy and the kill switch.
- **R3 AI**: practice analysis and Copilot tools now; live analysis only after the owner approves a provider.
- **R4 Integration**: area/department cards, Action Centre kinds, notifications, Daily Briefing line, obligations
  and control links, gaps view.
- **R5 Advanced**: other jurisdictions, business-added local sources (e.g. their licensing authority), trends.

Each phase is presented to the owner before the next starts.

## 14. Decisions needing the owner

1. Platform tables without `organisation_id` (public information only); the licences register is a normal tenant
   table. Recorded in ARCHITECTURE.md as a decision.
2. Who in Taventra verifies (platform admins; the owner today).
3. Default permission holders in §10.
4. Live AI provider and spend for R3 (separate approval later).
5. Approving the Library candidate list, area by area (R2).

## 15. Left to the builder

Exact table and function names; the section-splitting rules per source format; the list of licence types (the
ones above are the starting set, Scottish types included); adapter internals; keyword rules for the classifier; card density and empty-state
wording within the design system; the 14/90-day windows may be tuned with the owner after first real data; whether
the header button falls into More on very narrow phones.

## 16. Acceptance mapping (owner's 16 criteria)

1 header §11 · 2 cards §11 · 3 latest + sources §11 · 4 new tab §11 · 5 search §11 (plus the Library reader) · 6 automatic checks §7 ·
7 retrieve/record/analyse §7–8 · 8 compare versions §8 · 9 duplicates §7 · 10 departments §8–9 · 11 dashboards and
notifications §9 · 12 sources + status §5 · 13 unverified never confirmed §5 · 14 failures visible §7 · 15 RLS §10 ·
16 existing features unaffected: full test run and SQL suites each phase.
