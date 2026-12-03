-- Taventra Hub · Rota R6 · Regular schedules (a person's usual shifts, every
-- week or every other week) used to build a week as unsaved changes on the
-- board, and timesheets created from published shifts (preview first; never
-- overwrites time already recorded).
--
-- Regular schedules are planning data about the people a manager plans for:
-- rota managers see and change them for the people they manage; each person
-- can see their own. Nothing here publishes or notifies.

create table public.rota_regular_shifts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  membership_id uuid not null,
  department_id uuid,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  break_minutes integer not null default 0 check (break_minutes between 0 and 600),
  role_label text check (role_label is null or char_length(role_label) <= 60),
  -- 1 = every week; 2 = every other week, counted from anchor_week (a Monday).
  every_weeks smallint not null default 1 check (every_weeks in (1, 2)),
  anchor_week date not null check (extract(isodow from anchor_week) = 1),
  starts_on date not null default current_date,
  ends_on date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade,
  check (start_time <> end_time),
  check (ends_on is null or ends_on >= starts_on)
);
create index rota_regular_shifts_loc_idx on public.rota_regular_shifts (organisation_id, location_id);
create index rota_regular_shifts_member_idx on public.rota_regular_shifts (membership_id);
create index rota_regular_shifts_dept_idx on public.rota_regular_shifts (department_id);
create index rota_regular_shifts_created_by_idx on public.rota_regular_shifts (created_by);

alter table public.rota_regular_shifts enable row level security;
revoke all on public.rota_regular_shifts from anon, authenticated;
grant select, insert, delete on public.rota_regular_shifts to authenticated;

create policy "Rota planners and the person see regular shifts"
  on public.rota_regular_shifts for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (
      coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
      or coalesce((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false)
    )
  );
create policy "Rota planners add regular shifts for people they manage"
  on public.rota_regular_shifts for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
    and coalesce((organisation_id, location_id) in (select m.organisation_id, m.location_id from private.rota_managed_locations() m), false)
  );
create policy "Rota planners remove regular shifts for people they manage"
  on public.rota_regular_shifts for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
  );

-- Timesheets from published shifts -----------------------------------------------

-- Published, finished shifts in a week at a property, for the people the caller
-- manages time for, with whether a timesheet would be created:
--   'create'    no time recorded for the shift or overlapping it
--   'has_entry' time is already linked to this shift
--   'overlap'   the person already has time that overlaps the shift
create or replace function public.rota_timesheet_candidates(p_location uuid, p_week date)
returns table (shift_id uuid, membership_id uuid, starts_at timestamptz, ends_at timestamptz,
               break_minutes integer, state text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
  v_from timestamptz := (p_week::timestamp) at time zone 'Europe/London';
  v_to timestamptz := ((p_week + 7)::timestamp) at time zone 'Europe/London';
begin
  if extract(isodow from p_week) <> 1 then
    raise exception 'Choose a week starting on a Monday.' using errcode = 'P0001';
  end if;
  return query
    select s.id, s.membership_id, s.starts_at, s.ends_at, s.break_minutes,
      case
        when exists (select 1 from public.time_entries t where t.shift_id = s.id) then 'has_entry'
        when exists (select 1 from public.time_entries t where t.membership_id = s.membership_id
                     and tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now())) && tstzrange(s.starts_at, s.ends_at)) then 'overlap'
        else 'create'
      end
    from public.shifts s
    where s.organisation_id = v_org
      and s.location_id = p_location
      and s.status = 'published'
      and s.membership_id is not null
      and s.starts_at >= v_from and s.starts_at < v_to
      and s.ends_at <= now()
      and private.can_manage_member(s.membership_id, 'time.manage')
    order by s.starts_at;
end;
$$;

-- Creates timesheets (completed, waiting for approval) for the chosen shifts that
-- still qualify. Time already recorded is never changed.
create or replace function public.create_timesheets_from_shifts(p_location uuid, p_week date, p_shift_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
  v_count integer := 0;
  r record;
begin
  if coalesce(array_length(p_shift_ids, 1), 0) > 500 then
    raise exception 'Choose up to 500 shifts at a time.' using errcode = 'P0001';
  end if;
  for r in
    select c.* from public.rota_timesheet_candidates(p_location, p_week) c
    where c.state = 'create' and c.shift_id = any (p_shift_ids)
  loop
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at,
      clock_out_at, method, status, break_minutes_override, manager_note, edited_by, edited_at)
    values (v_org, p_location, r.membership_id, r.shift_id, r.starts_at, r.ends_at, 'manager', 'completed',
      r.break_minutes, 'From the published rota', (select auth.uid()), now());
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.rota_timesheet_candidates(uuid, date) from public, anon;
revoke all on function public.create_timesheets_from_shifts(uuid, date, uuid[]) from public, anon;
grant execute on function public.rota_timesheet_candidates(uuid, date) to authenticated;
grant execute on function public.create_timesheets_from_shifts(uuid, date, uuid[]) to authenticated;
