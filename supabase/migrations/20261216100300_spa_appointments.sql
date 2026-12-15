-- Taventra Hub · Spa & Wellness v0 (1/2 of Task 2): the diary tables, RLS and grants.
-- Design: docs/superpowers/specs/2026-12-15-spa-wellness-design.md §4.
--
--  * spa_appointments: the diary. department_id is copied from spa_settings (the property's
--    Spa department) so department scope decides who sees it. treatment_id, therapist_id
--    and room_id may be null for bookings from an outside system (an unknown treatment
--    code, no therapist sent). A removed person's bookings keep the row with no therapist.
--    clash is set by private.spa_refresh_clash, never by people.
--  * spa_appointment_events: append-only history. Never holds consultation answers.
--  * spa_consents: append-only consent record against the form version in force; a
--    withdrawal is a new row with given = false.
-- Signed-in users have SELECT only; writes go through the spa_* functions.
-- Tests: supabase/tests/spa_test.sql (S5–S12).

create table public.spa_appointments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  treatment_id uuid,
  therapist_id uuid,
  room_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'booked' check (status in ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')),
  guest_name text check (guest_name is null or char_length(btrim(guest_name)) between 1 and 80),
  guest_stay_ref text check (guest_stay_ref is null or char_length(btrim(guest_stay_ref)) between 1 and 20),
  source text not null default 'manual' check (source in ('manual', 'integration')),
  connection_id uuid,
  clash boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '8 hours'),
  check (source = 'integration' or (treatment_id is not null and guest_name is not null)),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id),
  foreign key (treatment_id, location_id) references public.spa_treatments (id, location_id),
  foreign key (room_id, location_id) references public.spa_rooms (id, location_id),
  foreign key (therapist_id, organisation_id) references public.memberships (id, organisation_id)
    on delete set null (therapist_id),
  -- same business: checked by spa_import (integration_connections has no (id, organisation_id) key)
  foreign key (connection_id) references public.integration_connections (id) on delete set null
);
comment on table public.spa_appointments is
  'The spa diary. Holds the guest''s name and stay reference only; health answers are never stored here.';
create index spa_appointments_org_idx on public.spa_appointments (organisation_id, location_id, starts_at);
create index spa_appointments_location_idx on public.spa_appointments (location_id, organisation_id);
create index spa_appointments_window_idx on public.spa_appointments (location_id, starts_at, ends_at);
create index spa_appointments_department_idx on public.spa_appointments (department_id, organisation_id);
create index spa_appointments_treatment_idx on public.spa_appointments (treatment_id, location_id);
create index spa_appointments_room_idx on public.spa_appointments (room_id, location_id);
create index spa_appointments_therapist_idx on public.spa_appointments (therapist_id, organisation_id);
create index spa_appointments_connection_idx on public.spa_appointments (connection_id);
create index spa_appointments_created_by_idx on public.spa_appointments (created_by);

create table public.spa_appointment_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  appointment_id uuid not null,
  kind text not null check (kind in ('created', 'moved', 'status', 'consent', 'assigned', 'imported', 'import_update')),
  from_value text check (from_value is null or char_length(from_value) <= 60),
  to_value text check (to_value is null or char_length(to_value) <= 60),
  actor_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  foreign key (appointment_id, organisation_id) references public.spa_appointments (id, organisation_id) on delete cascade
);
comment on table public.spa_appointment_events is
  'Append-only history of each spa appointment. Never holds consultation answers or notes.';
create index spa_appointment_events_appt_idx on public.spa_appointment_events (appointment_id, organisation_id, at);
create index spa_appointment_events_org_idx on public.spa_appointment_events (organisation_id, at desc);
create index spa_appointment_events_actor_idx on public.spa_appointment_events (actor_id);

create table public.spa_consents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  appointment_id uuid not null,
  form_version_id uuid not null,
  given boolean not null,
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key (appointment_id, organisation_id) references public.spa_appointments (id, organisation_id) on delete cascade,
  foreign key (form_version_id, organisation_id) references public.spa_consent_form_versions (id, organisation_id)
);
comment on table public.spa_consents is
  'Append-only consent record. A withdrawal is a new row with given = false.';
create index spa_consents_appt_idx on public.spa_consents (appointment_id, organisation_id, recorded_at);
create index spa_consents_org_idx on public.spa_consents (organisation_id);
create index spa_consents_form_idx on public.spa_consents (form_version_id, organisation_id);
create index spa_consents_by_idx on public.spa_consents (recorded_by);

create trigger spa_appointments_audit after insert or update on public.spa_appointments
  for each row execute function private.audit_row_change('organisation_id');

alter table public.spa_appointments enable row level security;
alter table public.spa_appointment_events enable row level security;
alter table public.spa_consents enable row level security;
revoke all on public.spa_appointments, public.spa_appointment_events, public.spa_consents from anon, authenticated;
grant select on public.spa_appointments, public.spa_appointment_events, public.spa_consents to authenticated;

create policy "Spa users can view appointments at their properties and departments"
  on public.spa_appointments for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id IS NULL
         OR COALESCE((organisation_id IN (SELECT private.rls_all_department_orgs())), false)
         OR COALESCE(((organisation_id, location_id) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
         OR COALESCE(((organisation_id, location_id, department_id) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false)
         OR (location_id IS NULL AND (COALESCE((organisation_id IN (SELECT a.organisation_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)
             OR COALESCE(((organisation_id, department_id) IN (SELECT a.organisation_id, a.department_id FROM private.rls_department_assignments() a)), false))))
  );
create policy "People who can see an appointment can view its history"
  on public.spa_appointment_events for select to authenticated
  using (appointment_id in (select a.id from public.spa_appointments a));
create policy "People who can see an appointment can view its consent record"
  on public.spa_consents for select to authenticated
  using (appointment_id in (select a.id from public.spa_appointments a));
