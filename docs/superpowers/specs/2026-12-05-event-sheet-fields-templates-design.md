# Events: extra fields, function sheet templates and sheet editors — design

Date: 05/12/2026 · Status: approved by the owner 05/12/2026 ("I choose (b) and no calls should change")

## Intent

Each function has details the fixed booking form does not cover: the cake, when the band
arrives, parking, a toastmaster. Today the team writes these into free-text notes or sheet lines,
differently each time. The owner wants:

1. **Extra fields set up once for the business** ("Cake", "Band arrives", "Parking"). Every new
   booking and every function sheet shows them, ready to fill in, laid out like the booking form
   (name on the left, answer next to it).
2. **Templates**: ready-made function sheets (for example "Wedding package") holding the extra
   field answers and pre-written sheet lines. Applying a template copies its contents into the
   event's sheet, and the team then changes what is different.
3. **The events team, not only managers, can edit the function sheet.**

Owner decisions (05/12/2026): no table plans ("I don't need tables anymore"); option B, fields
set up once ("Set up once, shown on every booking"); templates as ready-made sheets (option 2,
"go ahead").

## What exists today (Phase 7D)

- `ev_events` holds the booking (fixed fields). `ev_event_details` holds the organiser contact
  details and prices; only `events.manage` can read it.
- `ev_sheet_lines` holds the working function sheet: section, time, description, quantity, unit
  price and notes. `ev_dietary` holds dietary needs. Only `events.manage` can read or write them,
  through `ev_save_sheet()`, which replaces all lines and dietary needs in one call.
- `ev_issue_sheet()` freezes the sheet into `ev_sheet_versions.snapshot` (immutable, no prices)
  and notifies the coordinator and task owners. The team (`events.view`) reads only issued
  versions of confirmed and completed events.

## Goals

- A manager defines the business's extra fields once, in a new **Events settings** page.
- Every booking form (new and edit) and the function sheet editor show the active fields, in the
  manager's order, ready to fill in. The issued sheet shows the answered fields.
- A manager creates templates: a name, an optional event type it suits, answers for any extra
  fields, and any number of pre-written sheet lines.
- A template is picked when the booking is made (suggested from the event type) or applied later
  from the sheet editor.
- People with a new permission, **Write function sheets** (`events.sheets`), edit the working
  function sheet: lines, extra field answers, dietary needs, and applying templates.

## Non-goals

- Seating or table plans (dropped by the owner).
- Field types other than text: no dates, numbers, drop-downs or required fields in this round.
- Fields that differ by property. Fields belong to the business.
- Templates for dietary needs or event tasks.
- Changes to who can confirm, cancel or price an event.

## Anti-goals (a failure even if it works)

- An issued sheet changes when a field or template is edited later. Issued sheets stay frozen.
- Someone without `events.manage` sees organiser contact details, the quote, the deposit or line
  prices because they can now edit sheets.
- Applying a template overwrites anything someone already typed on that event.
- Archiving a field silently loses answers already given on events.

## Approaches considered

1. **Fields typed per event only** (rejected by the owner): no set-up, but the same lines are
   retyped for every event.
2. **Fields set up once, plus "Add line" for one-offs** (chosen): consistent sheets; needs a small
   settings page. One-off details still go in the existing sheet lines.
3. **Templates as field sets only** (rejected): a template would only choose which empty fields
   show. **Ready-made sheets** were chosen instead; a template with empty answers behaves the same
   way, so this covers both.

## Design

### Data (new tables, all tenant-scoped, RLS on, writes through functions only)

- `ev_fields`: `id`, `organisation_id`, `name` (2–60 characters, unique per business among
  active fields, case-insensitive), `position`, `archived_at`, audit columns. Up to 50 active
  fields per business.
- `ev_event_field_values`: `event_id`, `field_id`, `organisation_id`, `value` (1–500 characters).
  Primary key (`event_id`, `field_id`). An empty answer is no row.
- `ev_sheet_templates`: `id`, `organisation_id`, `name` (2–80 characters, unique per business
  among active ones), `event_type` (optional, one of the existing event types), `field_values`
  (jsonb object: field id → answer), `lines` (jsonb array, same shape and limits as sheet lines,
  prices included), `archived_at`, audit columns. Up to 50 active templates per business.

### Permissions

- New key `events.sheets`, "Write function sheets": "Edit the working function sheet of events at
  their properties: lines, extra field answers and dietary needs, and apply templates." It is
  added to the role templates that have `events.view` and are department or team leads (my call;
  the owner can change it in Roles). Managers keep everything they have.
- Who sees what:
  - `events.manage`: as today, plus Events settings (fields and templates).
  - `events.sheets`: every event at their properties, including enquiries and provisional
    bookings, because sheets are often written before confirmation: title, type, status, times,
    room, guests, layout, coordinator, team notes, tasks and issued versions; the working sheet;
    the extra fields and their answers; the templates list (to apply one). **Not** organiser
    details, **not** line prices, and no status, edit-booking or issue buttons (my call).
  - `events.view`: unchanged (issued sheets of confirmed and completed events).
- **Issuing the sheet to the team stays with `events.manage`** (my call). The sheet editor tells a
  sheet writer that a manager issues it, and the existing "Function sheet changed since issued"
  notice reminds the manager.

### Prices on lines edited by a sheet writer

Sheet writers do not see prices. Line ids become stable: `ev_save_sheet` updates lines it
recognises by id instead of deleting and re-inserting them. When the person saving does not hold
`events.manage`, it keeps the stored unit price of every line it recognises by id, and new lines
get no price. **Priced lines are locked for sheet writers** (owner, 05/12/2026: option b): a sheet writer
cannot delete a line that has a price or change its quantity; they can change its time,
section, wording and notes, and add, edit, move and delete lines without a price. The editor
shows priced lines with a lock note, and `ev_save_sheet` refuses a save from a sheet writer that
drops a priced line or changes its quantity. Managers keep full control of prices. Lines read by
a sheet writer come through a function that leaves the price out, so prices never reach their
browser.

### Booking form

- New and edit booking forms show a **Template** picker on new bookings only (pre-selected only
  when exactly one active template matches the chosen type; "No template" allowed), then an
  **Extra details** section listing every active field as a text box, in order.
- Saving the booking or the sheet saves only the answers the person changed (each answer on its
  own), so a form left open does not wipe someone else's newer answer to another field. Changing
  an answer marks the sheet "changed since issued", like a line change (my calls). Saving a new booking with a template also copies the
  template's lines into the sheet and fills any answer the person left empty from the template.

### Function sheet editor

- Gains an **Extra details** section above the lines (same fields, same answers as the booking).
- Gains **Apply template**: choose a template; a database function (`ev_apply_template`) adds its
  lines after the existing lines, with the template's prices (set by a manager), and fills only
  answers that are still empty, skipping archived fields. It runs on the server so prices never
  reach a sheet writer's browser, and the editor reloads. A short summary says what was added.
  Nothing is overwritten. If the sheet would pass 200 lines, nothing is applied and the person is
  told how many lines would fit (my call). The editor asks to save unsaved changes first.
- Archived fields that already have an answer on this event still show (marked "no longer used")
  so the answer can be read, changed or cleared.

### Issued sheet

- The snapshot gains `fields`: every answered field on the event, archived ones included, as
  name and answer, in order, at the moment of issue. Archiving never deletes answers, so a
  restored field shows its earlier answers again. The issued view and print layout show them under an "Extra details" heading. Older
  snapshots without `fields` show as today.

### Events settings page (`/events/settings`, `events.manage`)

- **Extra fields**: add, rename, reorder (up and down), archive and restore. Renaming changes the
  label on open bookings; issued sheets keep the name they were issued with.
- **Templates**: list, create, edit, duplicate, archive. The template editor reuses the sheet
  line editor (with prices) plus the extra fields.
- Linked from the Events page next to "Rooms".

### Sharing the issued sheet (owner, 05/12/2026)

Added by the owner after approving the plan: "Events and Duty manager should be able to send the
function sheet by email and also assign people from relevant departments to read-only function
sheet". Owner choices: email through the sender's own email app; assigned readers are added to
today's rule (not instead of it); readers are picked as departments or named people.

- **Email** (people with `events.manage` or `events.sheets`; Duty Managers get `events.sheets`):
  the issued sheet page gains **Email sheet**, which opens the sender's own email app with the
  subject ("Function sheet: title, date, version N") and a short body (title, date and times,
  room, guests, version, link to the sheet in Taventra Hub) filled in, and no recipient. The body
  carries no dietary needs or allergens; the sender attaches the PDF from **Print or save as
  PDF** if they choose. No email provider is used and nothing is sent by Taventra Hub. Pressing
  either button writes an audit entry (who, which event and version, email or PDF), never the
  contents.
- **Readers**: on an event, a sheet writer or manager picks departments (for example Kitchen,
  Bar) and/or named people who work at that property. Readers see only that event's **issued**
  sheet, read-only, once the event is confirmed, and are notified when it is issued or updated
  (and when they are added to an already-issued sheet). A department reader means everyone with
  an assignment to that department at the event's property, including people who join later.
  Readers never see the working sheet, prices, organiser details or other events. Everyone who
  can see confirmed events today still can. A reader still needs the Events module to be open to
  them (module plan and department limits); the picker shows departments where Events is closed
  as unavailable. Up to 20 departments and 50 named people per event.

### Event menu (owner, 05/12/2026)

Added by the owner: "add a function where the Head chef can attach the menu for that event and
save it in the event page with the function sheet". My calls, for the owner to correct:

- New permission `events.menu`, "Attach event menus", given to the Head Chef role template (and
  allowed for anyone with `events.manage`). Permissions are keys, so another role can be given it
  in Roles.
- One file per upload: PDF, JPEG, PNG or WebP, up to 10 MB, stored in a new private bucket
  `event-menus` under the business's folder; opened only through short-lived signed links.
- Uploading again adds a new version; earlier versions stay listed and are never changed. A
  version can be withdrawn (hidden from the team, file kept for the record) by the person who
  uploaded it or a manager. Uploading or withdrawing marks the sheet "changed since issued".
- The event page shows the current menu next to the function sheet. Everyone who can see the
  event's issued sheet (team, readers) can open the current menu once the event is confirmed;
  sheet writers and managers see all versions. The issued sheet records which menu version was
  current when it was issued and links to that exact file.
- The page states that the menu is for information and that allergen information comes from the
  kitchen's allergen records; attaching a menu never marks a dish as safe for anyone.
- Uploads go in the audit log. Up to 20 versions per event. Supabase free plan storage (1 GB) is
  used; no new cost.

### Records and audit

- Field, template and answer changes go to the existing audit log (`private.audit_row_change`).
- Issued sheets remain immutable; changes create new versions, as today.

### Tests

- New SQL suite `events_sheets_test.sql`, written first:
  - cross-business isolation for the three new tables;
  - anon has nothing;
  - no direct writes;
  - `events.view` cannot edit;
  - `events.sheets` can edit the sheet but cannot read organiser details or prices;
  - prices survive a sheet writer's save;
  - applying a template never overwrites typed answers;
  - archived fields keep their answers;
  - the issued snapshot includes the fields.
- Re-run `events_test.sql`, `catalogue_test.sql`, `table_grants_test.sql` and the module plans
  suites, then check the advisors.
- Vitest for pure helpers (merging a template into a sheet).
- The Events e2e spec gains: set up a field, make a template, book with it, a sheet writer edits
  and a manager issues.

## Left to the builder

- Exact screen layout, within DESIGN_SYSTEM.md, checked at 360 px and desktop, light and dark,
  with 0 axe violations.
- Message wording in `en-GB` message files, in plain British English.
- Function names and splitting of migrations (one concern per file).
- Help guide update for Events.

## Not changed

- Demo data: the showcase demo is rebuilt only when the owner asks.
