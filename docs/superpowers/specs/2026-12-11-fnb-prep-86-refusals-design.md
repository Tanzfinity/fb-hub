# Food & Beverage: Prep list, 86 board and Refusals log — database proposal

Status: **approved by the owner 11/12/2026** with the recommended answers (§8). Nothing is applied to the live database without separate permission. Date 11/12/2026.

## 1. Why

The owner said Restaurant and Kitchen are the most important Food & Beverage pages (10/12/2026). The new Restaurant, Kitchen and Bar & drinks hubs (branch `claude/mint-redesign`) show only records the app already keeps. Three everyday tools are missing, and each needs new tables:

- **Prep list:** what the kitchen must prepare before service, who is doing it, and what is done.
- **86 board:** dishes or drinks that have run out, so front of house stops selling them.
- **Refusals log:** a record of each time staff refuse to sell alcohol (for example no ID under Challenge 25).

Goals: quick to use on a phone during service; per property; works without the Allergens or Stock modules; real data only.
Non-goals (v1): scaling prep by forecast covers, till integration (auto-86 from the till), live push alerts, AI Core tools, photos of customers.
Anti-goals: the refusals log must never become a list of named customers; nothing claims to make the business legally compliant.

## 2. Approaches

### Where the three tools live (module)

| Option | What it means | Trade-off |
|---|---|---|
| **A. Inside Daily Operations (recommended)** | New permissions, same module. Every business that has Daily Operations gets them. | No new grants or plan changes; cannot be sold separately. |
| B. New module "Food & Beverage service" | New catalogue entry; platform admin grants it per business. | Can be priced separately; needs grants for every existing business and plan updates. |
| C. Spread over existing modules | Prep → Stock, 86 → Allergens, Refusals → Daily Operations. | Businesses without Stock or Allergens lose the tools; confusing. |

Optional links (only used when that module is on): a prep item or 86 entry may point at an Allergens dish (`allergen_recipes`) or a Stock item (`st_items`). The tools work with free-text names when those modules are off.

### How writes happen

Prep and 86 are fast-changing working data: direct inserts and updates under RLS. Refusals are records that must not change: written only through a `SECURITY DEFINER` function, no update or delete grants, corrections added as a linked note.

## 3. Tables (all in `public`, all with `organisation_id`, `location_id`, RLS, explicit grants, nothing to `anon`)

### Prep list
- `fnb_prep_items` — the property's prep library: `name` (2–120), `section` (e.g. Larder, Grill, Pastry; ≤ 40), `unit` (same set as stock units), `par_quantity` (numeric ≥ 0, optional), `department_id` (optional, kitchen), optional `recipe_id` → `allergen_recipes`, optional `stock_item_id` → `st_items`, `sort`, `archived_at`.
- `fnb_prep_lists` — one list per property, date and period: `service_date` (date, Europe/London), `period` (`all_day` | `morning` | `evening`), `status` (`open` | `closed`), `closed_by`, `closed_at`. Unique on (location, date, period).
- `fnb_prep_tasks` — lines on a list: `item_id` (optional) or `name`, `quantity` + `unit`, `assigned_to` (member, optional), `status` (`to_do` | `doing` | `done` | `not_needed`), `done_by`, `done_at`, `note` (≤ 300).
- "Build today's list" (function) copies active library items with their par quantity; the chef edits quantities and assigns people. A closed list is read-only.

### 86 board
- `fnb_eighty_six` — `name` (2–120) with optional `recipe_id` / `stock_item_id`, `area` (`kitchen` | `bar`), `reason` (`ran_out` | `quality` | `supplier` | `equipment` | `other`), `note` (≤ 200), `marked_by`, `marked_at`, `back_by`, `back_at`, `expires_at` (default: 04:00 London the next morning, so the board starts clean each day).
- Active = `back_at is null and expires_at > now()`. History is kept 12 months for the "most 86'd items" report, then deleted by the daily retention job.

### Refusals log
- `fnb_refusals` — `occurred_at`, `area` (`bar` | `restaurant` | `other`), `product` (`alcohol` | `other_age_restricted`), `reason` (`no_id` | `id_not_accepted` | `appeared_underage` | `intoxicated` | `proxy_purchase` | `behaviour` | `other`), `id_type_seen` (optional: `passport` | `driving_licence` | `pass_card` | `other`), `description` (optional, ≤ 200; the form says "No names. Describe only what helps a colleague recognise the situation, for example 'group of four, tried twice'"), `recorded_by`, `witness_id` (optional member), `reviewed_by`, `reviewed_at`.
- `fnb_refusal_notes` — corrections and manager comments, append only.
- No update or delete from the app. Retention: deleted automatically 12 months after `occurred_at` (owner may choose 6–36 months in settings).
- Downloads go through the existing export audit (`log_export`, new kind `refusals`).

## 4. Permissions (new keys, migration + `src/core/permissions.ts` + labels)

| Key | Allows | Default roles |
|---|---|---|
| `fnb.prep` | See prep lists, tick tasks | Kitchen staff and above |
| `fnb.prep_manage` | Edit the library, build and close lists, assign | Head chef, managers |
| `fnb.eighty_six` | Mark items 86 and back | Chefs, supervisors, bar staff |
| `fnb.refusals_record` | Add a refusal, see own | All front-of-house staff |
| `fnb.refusals_view` | See all refusals, review, add notes, download | Managers |

Everyone at the property with the module can **see** the 86 board. Department scoping uses the set-based `private.rls_*` helpers (CLAUDE.md §RLS performance).

## 5. Where it shows in the app

- Kitchen hub: prep progress (done / to do) and the 86 card; new page `/kitchen/prep`.
- Restaurant and Bar & drinks hubs: 86 card (read-only for most), refusals today; new pages `/fnb/86` and `/bar/refusals`.
- Action Centre: refusals waiting for a manager's review; prep tasks still open 30 minutes before the list's period ends.
- Reports: refusals by reason and month; most 86'd items.

## 6. Personal data and compliance

- Refusals hold the staff member's identity and an optional description that could identify a customer. Add to `COMPLIANCE_CHECKLIST.md`: record of processing entry, retention, privacy notice wording, DPIA screening. [A]
- Keeping a refusals register is widely recommended and is a condition on some premises licences; I will check the current Section 182 guidance and the Challenge 25 sources before writing the screen text, and tag the evidence. [A — not yet verified]
- The product never says it makes the premises compliant.

## 7. Tests and rollout

- New SQL suite `fnb_test.sql` (written first): cross-tenant isolation on every table, role limits per key, `anon` has nothing, refusals cannot be updated or deleted by any app role, notes append only, 86 entries expire, retention deletes only old rows, department scoping.
- Then `catalogue_test.sql` and `table_grants_test.sql`; all on the local harness. Applying to the live database needs the owner's permission.
- Migrations (one concern each): prep tables, 86 table, refusals tables and function, permissions and role defaults, retention job.

## 8. Owner decisions (11/12/2026: "yes do the Food & Beverage proposal", taken as the recommended answers)

1. Module: **A, inside Daily Operations** (`daily_operations`).
2. Refusals: **optional description, never names or photos; kept 12 months** (fixed in v1; a setting can come later).
3. 86 items: **clear automatically at 04:00 London** each morning.
4. Prep list v1: **par levels only**; scaling by forecast covers later.
