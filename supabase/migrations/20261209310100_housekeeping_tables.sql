-- Taventra Hub · Housekeeping & Rooms v0 (2/4): tables, RLS and grants.
--
--  * hk_room_types: per property ("Double", "Twin"), with the checklist that is the cleaning
--    standard and the one used to inspect (both optional), and a standard cleaning time.
--  * hk_rooms: one row per room. Room numbers are unique per property among rooms in use.
--    department_id (optional) limits the room to people who can see that department, using
--    the same department rule as the rest of the product. external_ref is kept for a later
--    PMS room list (not used in v0).
--  * hk_room_status: the room's state now, one row per room: occupancy (set by hand in v0),
--    cleanliness, service, priority, who it is assigned to and the checklist run open for it.
--  * hk_room_events: append-only history of every change (who, what, from → to, when).
--  * hk_settings: per-property settings; no row means the defaults (inspection required,
--    check-in 15:00, occupancy set by housekeeping managers only).
-- Signed-in users have SELECT only: every write goes through the SECURITY DEFINER functions
-- in the next migrations. No guest identity is stored anywhere here.
-- RLS uses the set-based private.rls_* helpers and the department form of
-- private.rls_rewrite('private.can_access_department(organisation_id, location_id, department_id)').
-- Tests: supabase/tests/housekeeping_test.sql.

create table public.hk_room_types (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  clean_template_id uuid,
  inspect_template_id uuid,
  standard_minutes integer check (standard_minutes is null or standard_minutes between 1 and 480),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (clean_template_id, organisation_id) references public.checklist_templates (id, organisation_id)
    on delete set null (clean_template_id),
  foreign key (inspect_template_id, organisation_id) references public.checklist_templates (id, organisation_id)
    on delete set null (inspect_template_id)
);
create unique index hk_room_types_name_key on public.hk_room_types (location_id, lower(btrim(name)))
  where archived_at is null;
create index hk_room_types_org_idx on public.hk_room_types (organisation_id, location_id);
create index hk_room_types_location_idx on public.hk_room_types (location_id, organisation_id);
create index hk_room_types_clean_template_idx on public.hk_room_types (clean_template_id, organisation_id);
create index hk_room_types_inspect_template_idx on public.hk_room_types (inspect_template_id, organisation_id);
create index hk_room_types_created_by_idx on public.hk_room_types (created_by);

create table public.hk_rooms (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  room_type_id uuid not null,
  number text not null check (char_length(btrim(number)) between 1 and 20),
  floor text check (floor is null or char_length(floor) <= 40),
  zone text check (zone is null or char_length(zone) <= 40),
  department_id uuid,
  external_ref text check (external_ref is null or char_length(external_ref) <= 80),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  -- the room type is at the same property
  foreign key (room_type_id, location_id) references public.hk_room_types (id, location_id),
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
comment on table public.hk_rooms is
  'Rooms of a property for housekeeping. No guest details are kept on the housekeeping side.';
create unique index hk_rooms_number_key on public.hk_rooms (location_id, lower(btrim(number)))
  where archived_at is null;
create unique index hk_rooms_external_ref_key on public.hk_rooms (organisation_id, external_ref)
  where external_ref is not null;
create index hk_rooms_org_idx on public.hk_rooms (organisation_id, location_id);
create index hk_rooms_location_idx on public.hk_rooms (location_id, organisation_id);
create index hk_rooms_room_type_idx on public.hk_rooms (room_type_id, location_id);
create index hk_rooms_department_idx on public.hk_rooms (department_id, organisation_id);
create index hk_rooms_created_by_idx on public.hk_rooms (created_by);

create table public.hk_room_status (
  room_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  occupancy text not null default 'vacant'
    check (occupancy in ('vacant', 'occupied', 'due_out', 'departed', 'arriving')),
  cleanliness text not null default 'dirty'
    check (cleanliness in ('dirty', 'in_progress', 'clean', 'inspected')),
  service text not null default 'in_service'
    check (service in ('in_service', 'out_of_order', 'out_of_service')),
  priority smallint not null default 0 check (priority between 0 and 3),
  assigned_to uuid,
  note text check (note is null or char_length(note) <= 500),
  current_run_id uuid,
  current_run_kind text check (current_run_kind is null or current_run_kind in ('clean', 'inspect')),
  last_cleaned_at timestamptz,
  last_inspected_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (room_id, organisation_id) references public.hk_rooms (id, organisation_id) on delete cascade,
  foreign key (assigned_to, organisation_id) references public.memberships (id, organisation_id)
    on delete set null (assigned_to),
  foreign key (current_run_id, organisation_id) references public.checklist_runs (id, organisation_id)
    on delete set null (current_run_id)
);
comment on table public.hk_room_status is
  'Each room''s state now. Changed only by the hk_* functions; every change is also in hk_room_events.';
create index hk_room_status_room_org_idx on public.hk_room_status (room_id, organisation_id);
create index hk_room_status_org_idx on public.hk_room_status (organisation_id);
create index hk_room_status_assigned_idx on public.hk_room_status (assigned_to, organisation_id);
create index hk_room_status_run_idx on public.hk_room_status (current_run_id, organisation_id);
create index hk_room_status_updated_by_idx on public.hk_room_status (updated_by);

create table public.hk_room_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  room_id uuid not null,
  kind text not null check (kind in ('created', 'occupancy', 'clean_started', 'clean_finished',
    'inspection_started', 'inspected', 'sent_back', 'service', 'assigned', 'priority')),
  from_value text check (from_value is null or char_length(from_value) <= 60),
  to_value text check (to_value is null or char_length(to_value) <= 60),
  note text check (note is null or char_length(note) <= 500),
  checklist_run_id uuid,
  mt_job_id uuid,
  client_id uuid,  -- generated on the device; a retry is ignored
  actor_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  unique (organisation_id, client_id),
  foreign key (room_id, organisation_id) references public.hk_rooms (id, organisation_id) on delete cascade,
  foreign key (checklist_run_id, organisation_id) references public.checklist_runs (id, organisation_id)
    on delete set null (checklist_run_id),
  foreign key (mt_job_id, organisation_id) references public.mt_jobs (id, organisation_id)
    on delete set null (mt_job_id)
);
comment on table public.hk_room_events is
  'Append-only history of every room status change. Never updated or deleted by the product.';
create index hk_room_events_room_idx on public.hk_room_events (room_id, organisation_id, at desc);
create index hk_room_events_org_idx on public.hk_room_events (organisation_id, at desc);
create index hk_room_events_run_idx on public.hk_room_events (checklist_run_id, organisation_id);
create index hk_room_events_job_idx on public.hk_room_events (mt_job_id, organisation_id);
create index hk_room_events_actor_idx on public.hk_room_events (actor_id);

create table public.hk_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  -- Owner question 1 (open): default "required"; a clean room is ready only once inspected.
  inspection_required boolean not null default true,
  -- Owner question 4 (open): default false; occupancy is set by housekeeping.manage only.
  -- When true, everyone who can see the room on the board may set it (front office).
  occupancy_by_view boolean not null default false,
  -- Owner question 2 (open): kept for the later "room not ready" Action Centre kind; unused in v0.
  check_in_time time not null default '15:00',
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index hk_settings_location_org_idx on public.hk_settings (location_id, organisation_id);
create index hk_settings_org_idx on public.hk_settings (organisation_id);
create index hk_settings_updated_by_idx on public.hk_settings (updated_by);

-- Audit log ---------------------------------------------------------------------------
create trigger hk_room_types_audit after insert or update on public.hk_room_types
  for each row execute function private.audit_row_change('organisation_id');
create trigger hk_rooms_audit after insert or update on public.hk_rooms
  for each row execute function private.audit_row_change('organisation_id');
create trigger hk_settings_audit after insert or update on public.hk_settings
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS: read only; writes go through the functions ---------------------------
alter table public.hk_room_types enable row level security;
alter table public.hk_rooms enable row level security;
alter table public.hk_room_status enable row level security;
alter table public.hk_room_events enable row level security;
alter table public.hk_settings enable row level security;
revoke all on public.hk_room_types, public.hk_rooms, public.hk_room_status, public.hk_room_events,
  public.hk_settings from anon, authenticated;
grant select on public.hk_room_types, public.hk_rooms, public.hk_room_status, public.hk_room_events,
  public.hk_settings to authenticated;

create policy "Housekeeping users can view room types at their properties"
  on public.hk_room_types for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('housekeeping')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.clean')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.inspect')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

create policy "Housekeeping users can view rooms at their properties and departments"
  on public.hk_rooms for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('housekeeping')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.clean')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.inspect')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id IS NULL
         OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
         OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
         OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false)
         OR (location_id IS NULL AND (COALESCE((organisation_id IN (SELECT a.organisation_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
             OR COALESCE(((organisation_id, department_id) IN (SELECT a.organisation_id, a.department_id FROM private.rls_department_assignments() a)), false))))
  );

-- Status and history: whoever can see the room.
create policy "People who can see a room can view its status"
  on public.hk_room_status for select to authenticated
  using (room_id in (select r.id from public.hk_rooms r));
create policy "People who can see a room can view its history"
  on public.hk_room_events for select to authenticated
  using (room_id in (select r.id from public.hk_rooms r));

create policy "Housekeeping users can view settings at their properties"
  on public.hk_settings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('housekeeping')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.clean')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.inspect')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('housekeeping.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
