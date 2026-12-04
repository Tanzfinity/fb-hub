-- Taventra Hub · Phase 7D · Events and banqueting: module, permissions, tables, RLS.
--
--  * ev_spaces: function rooms and areas at each property, with seated and standing capacity.
--  * ev_events: a booking for a date, a room and a number of guests. Status moves
--    enquiry → provisional → confirmed → completed; any open event can be cancelled
--    (with a reason). Two provisional or confirmed events cannot overlap in one room.
--  * ev_event_details: the organiser's contact details and the money (quote, deposit).
--    Commercial and personal information, so only events managers can read it.
--  * ev_sheet_lines / ev_dietary: the working function sheet (running order, food,
--    drinks, room set-up, equipment) and dietary needs. Drafts, for managers only.
--  * ev_sheet_versions: a function sheet issued to the team. A frozen copy of the event,
--    the lines (without prices) and dietary needs; never changed. The team works from
--    the latest issued version, so a draft change reaches nobody until it is issued.
--  * ev_tasks: things to do before an event, each with an owner and a due date.
-- The team (events.view) sees confirmed and completed events, their issued sheets and
-- their tasks; events managers (events.manage) see everything at their properties.
-- Signed-in users have SELECT only: every write goes through the SECURITY DEFINER
-- functions in the next migration. RLS uses the set-based private.rls_* helpers.

-- Module and permissions -----------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'Function rooms, event enquiries to confirmed bookings, function sheets issued to the team, dietary needs, final numbers and event tasks.'
  where key = 'events';

insert into public.permissions (key, module_key, description) values
  ('events.view', 'events', 'See confirmed events, their issued function sheets and their own event tasks at their properties'),
  ('events.manage', 'events', 'Take enquiries and bookings, see organiser details and prices, write and issue function sheets and set event tasks')
on conflict (key) do nothing;

-- Everyone who records food safety checks sees events; the people who set up checks manage them.
insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'events.view' from public.role_template_permissions where permission_key = 'food_safety.record'
union
select role_key, 'events.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('events.view', 'events.manage')
on conflict do nothing;

-- Spaces ----------------------------------------------------------------------------------
create table public.ev_spaces (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  capacity_seated integer check (capacity_seated is null or capacity_seated between 1 and 5000),
  capacity_standing integer check (capacity_standing is null or capacity_standing between 1 and 10000),
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index ev_spaces_name_key on public.ev_spaces (location_id, lower(btrim(name))) where archived_at is null;
create index ev_spaces_org_idx on public.ev_spaces (organisation_id, location_id);
create index ev_spaces_created_by_idx on public.ev_spaces (created_by);

-- Events ----------------------------------------------------------------------------------
create table public.ev_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  space_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  event_type text not null check (event_type in
    ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other')),
  status text not null default 'enquiry' check (status in ('enquiry', 'provisional', 'confirmed', 'completed', 'cancelled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  guests integer not null check (guests between 1 and 10000),
  final_guests integer check (final_guests is null or final_guests between 0 and 10000),
  final_numbers_due date,
  layout text check (layout is null or layout in
    ('banquet', 'cabaret', 'theatre', 'classroom', 'boardroom', 'u_shape', 'reception', 'other')),
  team_notes text check (team_notes is null or char_length(team_notes) <= 2000),
  coordinator_id uuid references public.profiles (id) on delete set null,
  sheet_version integer not null default 0,
  sheet_issued_at timestamptz,
  sheet_changed_at timestamptz,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_reason text check (cancelled_reason is null or char_length(cancelled_reason) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  check (ends_at > starts_at and ends_at <= starts_at + interval '7 days'),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (space_id, organisation_id) references public.ev_spaces (id, organisation_id)
);
create index ev_events_org_idx on public.ev_events (organisation_id, location_id, starts_at);
create index ev_events_space_idx on public.ev_events (space_id, starts_at);
create index ev_events_coordinator_idx on public.ev_events (coordinator_id);
create index ev_events_created_by_idx on public.ev_events (created_by);

-- Organiser details and money (events managers only) -------------------------------------
create table public.ev_event_details (
  event_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  company text check (company is null or char_length(company) <= 120),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  quoted_total_pence integer check (quoted_total_pence is null or quoted_total_pence between 0 and 100000000),
  deposit_pence integer check (deposit_pence is null or deposit_pence between 0 and 100000000),
  deposit_due_on date,
  deposit_paid_on date,
  sales_notes text check (sales_notes is null or char_length(sales_notes) <= 2000),
  updated_at timestamptz not null default now(),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);

-- Working function sheet and dietary needs (drafts, events managers only) -----------------
create table public.ev_sheet_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  position integer not null check (position between 0 and 199),
  section text not null check (section in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')),
  at_time time,
  description text not null check (char_length(btrim(description)) between 1 and 300),
  quantity integer check (quantity is null or quantity between 0 and 100000),
  unit_price_pence integer check (unit_price_pence is null or unit_price_pence between 0 and 10000000),
  notes text check (notes is null or char_length(notes) <= 500),
  unique (event_id, position),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_sheet_lines_org_idx on public.ev_sheet_lines (organisation_id);

create table public.ev_dietary (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  position integer not null check (position between 0 and 199),
  guest_label text not null check (char_length(btrim(guest_label)) between 1 and 80),
  guests integer not null default 1 check (guests between 1 and 1000),
  requirement text not null check (char_length(btrim(requirement)) between 2 and 300),
  allergens text[] not null default '{}',
  unique (event_id, position),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_dietary_org_idx on public.ev_dietary (organisation_id);

-- Issued function sheets (immutable) -------------------------------------------------------
create table public.ev_sheet_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  version integer not null check (version >= 1),
  snapshot jsonb not null,
  change_note text check (change_note is null or char_length(change_note) <= 500),
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz not null default now(),
  unique (event_id, version),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_sheet_versions_org_idx on public.ev_sheet_versions (organisation_id);
create index ev_sheet_versions_issued_by_idx on public.ev_sheet_versions (issued_by);

-- Event tasks ------------------------------------------------------------------------------
create table public.ev_tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  due_on date not null,
  assignee_id uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_tasks_event_idx on public.ev_tasks (event_id, due_on);
create index ev_tasks_org_idx on public.ev_tasks (organisation_id);
create index ev_tasks_assignee_idx on public.ev_tasks (assignee_id) where done_at is null;
create index ev_tasks_done_by_idx on public.ev_tasks (done_by);
create index ev_tasks_created_by_idx on public.ev_tasks (created_by);

-- Audit log --------------------------------------------------------------------------------
create trigger ev_spaces_audit after insert or update on public.ev_spaces
  for each row execute function private.audit_row_change('organisation_id');
create trigger ev_events_audit after insert or update of location_id, space_id, title, event_type, status,
  starts_at, ends_at, guests, final_guests, final_numbers_due, coordinator_id, sheet_version, cancelled_reason
  on public.ev_events
  for each row execute function private.audit_row_change('organisation_id');
create trigger ev_sheet_versions_audit after insert on public.ev_sheet_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger ev_tasks_audit after insert or update on public.ev_tasks
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS: read only; writes go through the functions -------------------------------
alter table public.ev_spaces enable row level security;
alter table public.ev_events enable row level security;
alter table public.ev_event_details enable row level security;
alter table public.ev_sheet_lines enable row level security;
alter table public.ev_dietary enable row level security;
alter table public.ev_sheet_versions enable row level security;
alter table public.ev_tasks enable row level security;
revoke all on public.ev_spaces, public.ev_events, public.ev_event_details, public.ev_sheet_lines,
  public.ev_dietary, public.ev_sheet_versions, public.ev_tasks from anon, authenticated;
grant select on public.ev_spaces, public.ev_events, public.ev_event_details, public.ev_sheet_lines,
  public.ev_dietary, public.ev_sheet_versions, public.ev_tasks to authenticated;

-- Spaces: anyone with events access at the property.
create policy "Events users can view spaces at their properties"
  on public.ev_spaces for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Events: managers see every event at their properties; the team sees confirmed and
-- completed ones (enquiries and provisional bookings are sales information).
create policy "Events users can view events at their properties"
  on public.ev_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or (status in ('confirmed', 'completed')
             and coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)))
  );

-- Details, draft lines and draft dietary needs: events managers who can see the event.
create policy "Events managers can view organiser details"
  on public.ev_event_details for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and event_id in (select e.id from public.ev_events e)
  );
create policy "Events managers can view draft function sheets"
  on public.ev_sheet_lines for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and event_id in (select e.id from public.ev_events e)
  );
create policy "Events managers can view draft dietary needs"
  on public.ev_dietary for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and event_id in (select e.id from public.ev_events e)
  );

-- Issued sheets: anyone who can see the event.
create policy "People who can see an event can view its issued sheets"
  on public.ev_sheet_versions for select to authenticated
  using (event_id in (select e.id from public.ev_events e));

-- Tasks: managers who can see the event, and the person the task is given to.
create policy "Event tasks are visible to managers and their owner"
  on public.ev_tasks for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (assignee_id = (select auth.uid())
         or (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
             and event_id in (select e.id from public.ev_events e)))
  );

comment on table public.ev_events is
  'Events and banqueting bookings. Function sheets are planning aids; they do not certify dishes as safe for guests with allergies.';
comment on table public.ev_dietary is
  'Dietary needs for an event (may be health information): keep labels to a table or seat, not a guest''s name, where possible.';
