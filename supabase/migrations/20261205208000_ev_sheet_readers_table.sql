-- Taventra Hub · Events: read-only readers of an event's issued function sheet (05/12/2026).
--
-- Owner request: Events staff and Duty Managers can give departments (for example Kitchen,
-- Bar) or named people at the property a read-only view of an event's issued sheet. Readers
-- are added to today's rule, not instead of it.
--  * ev_sheet_readers: one row per reader department or named person on an event.
--    A department reader means everyone with an assignment to that department at the event's
--    property (people who join later included).
--  * private.rls_reader_events(): the events the caller reads as a named or department reader.
--    SECURITY DEFINER, so the ev_events policy can use it without reading ev_sheet_readers
--    through its own policy (which reads ev_events: no recursion).
--  * ev_events gains one branch: confirmed or completed events the caller reads, still inside
--    the module and property conditions. ev_sheet_versions follows ev_events. The working
--    sheet, dietary rows, organiser details and field answers keep their permission checks
--    (events.manage / events.sheets), so readers never see them.
-- Signed-in users have SELECT only (sheet writers and managers); writes go through
-- ev_set_sheet_readers (next migration).

create table public.ev_sheet_readers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  department_id uuid,
  user_id uuid references public.profiles (id) on delete cascade,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(department_id, user_id) = 1),
  unique (event_id, department_id),
  unique (event_id, user_id),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade
);
create index ev_sheet_readers_org_idx on public.ev_sheet_readers (organisation_id);
create index ev_sheet_readers_event_org_idx on public.ev_sheet_readers (event_id, organisation_id);
create index ev_sheet_readers_department_idx on public.ev_sheet_readers (department_id, organisation_id);
create index ev_sheet_readers_user_idx on public.ev_sheet_readers (user_id);
create index ev_sheet_readers_added_by_idx on public.ev_sheet_readers (added_by);

-- Audit log: readers are added and removed, never updated
create trigger ev_sheet_readers_audit after insert or delete on public.ev_sheet_readers
  for each row execute function private.audit_row_change('organisation_id');

alter table public.ev_sheet_readers enable row level security;
revoke all on public.ev_sheet_readers from anon, authenticated;
grant select on public.ev_sheet_readers to authenticated;

comment on table public.ev_sheet_readers is
  'Departments or named people who may read an event''s issued function sheet once it is confirmed.';

-- Events the caller reads as a named reader, or through an assignment to a reader department
-- at the event's property (active memberships and departments only).
create or replace function private.rls_reader_events()
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select r.event_id
  from public.ev_sheet_readers r
  join public.memberships m on m.organisation_id = r.organisation_id
  where r.user_id = (select auth.uid())
    and m.user_id = (select auth.uid()) and m.status = 'active'
  union
  select r.event_id
  from public.ev_sheet_readers r
  join public.departments d on d.id = r.department_id and d.archived_at is null
  join public.ev_events e on e.id = r.event_id
  join public.employee_assignments ea
    on ea.department_id = r.department_id and ea.location_id = e.location_id
   and ea.organisation_id = r.organisation_id
  join public.memberships m on m.id = ea.membership_id
  where m.user_id = (select auth.uid()) and m.status = 'active';
end;
$$;
revoke all on function private.rls_reader_events() from public, anon;
grant execute on function private.rls_reader_events() to authenticated;

-- Readers: sheet writers and managers, for events they can see
create policy "Sheet writers can view sheet readers"
  on public.ev_sheet_readers for select to authenticated
  using (
    (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
     or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
    and event_id in (select e.id from public.ev_events e)
  );

-- Events: the live policy (20261205201200) plus the reader branch
drop policy "Events users can view events at their properties" on public.ev_events;
create policy "Events users can view events at their properties"
  on public.ev_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or (status in ('confirmed', 'completed')
             and coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false))
         or (status in ('confirmed', 'completed')
             and coalesce(id in (select private.rls_reader_events()), false)))
  );
