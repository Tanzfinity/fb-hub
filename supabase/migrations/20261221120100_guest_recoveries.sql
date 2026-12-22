-- Guest complaint and recovery log (21/12/2026): how a guest complaint or request was put right.
-- One row per issue (guest, guest_request, or a food complaint). Managers only: the cost of
-- putting things right is not shown to staff. Holds no guest names or contact details.
-- Written only by public.guest_recovery_save(); a guest complaint cannot be resolved without one.

create table public.guest_recoveries (
  incident_id uuid primary key references public.incident_reports (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  area text not null check (area in ('restaurant', 'bar', 'rooms', 'spa', 'events', 'other')),
  cause text not null check (cause in ('food_quality', 'wait_time', 'staff', 'cleanliness', 'noise',
                                       'booking', 'price', 'other')),
  recovery text[] not null check (
    cardinality(recovery) between 1 and 7
    and recovery <@ array['apology', 'replacement', 'discount', 'free_item', 'refund', 'room_move', 'other']),
  cost_pence int not null default 0 check (cost_pence between 0 and 500000),
  outcome text not null check (outcome in ('happy', 'not_happy', 'unknown')),
  handled_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guest_recoveries_org_loc_idx on public.guest_recoveries (organisation_id, location_id);
create index guest_recoveries_location_idx on public.guest_recoveries (location_id);
create index guest_recoveries_handled_by_idx on public.guest_recoveries (handled_by);
create index guest_recoveries_department_idx on public.guest_recoveries (department_id);

alter table public.guest_recoveries enable row level security;
revoke all on public.guest_recoveries from public, anon, authenticated;
grant select on public.guest_recoveries to authenticated;

create policy "Issue managers see recoveries at their sites"
  on public.guest_recoveries for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('incidents')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('incidents.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (department_id is null
         or coalesce((organisation_id in (select private.rls_all_department_orgs())), false)
         or coalesce(((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_department_assignments() a where a.department_id is null)), false)
         or coalesce(((organisation_id, location_id, department_id) in (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a)), false))
  );

-- Saves (creates or replaces) the recovery for an issue. Errors: 42501 no access; 22023 the issue
-- is not a guest complaint, guest request or food complaint, or a value is out of range.
create function public.guest_recovery_save(
  p_incident uuid, p_area text, p_cause text, p_recovery text[], p_cost_pence int, p_outcome text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_issue public.incident_reports%rowtype;
begin
  select * into v_issue from public.incident_reports where id = p_incident;
  if not found
     or not private.module_member(v_issue.organisation_id, 'incidents')
     or not private.has_permission(v_issue.organisation_id, 'incidents.manage')
     or not private.can_access_location(v_issue.organisation_id, v_issue.location_id)
     or not private.can_access_department(v_issue.organisation_id, v_issue.location_id, v_issue.department_id) then
    raise exception 'You cannot record how this issue was put right.' using errcode = '42501';
  end if;
  if not (v_issue.kind in ('guest', 'guest_request')
          or (v_issue.kind = 'food_safety' and v_issue.food_category = 'complaint')) then
    raise exception 'Only guest complaints, guest requests and food complaints take a recovery.' using errcode = '22023';
  end if;
  if p_cost_pence is null or p_cost_pence not between 0 and 500000
     or p_recovery is null or cardinality(p_recovery) = 0 then
    raise exception 'Check the recovery and its cost.' using errcode = '22023';
  end if;

  insert into public.guest_recoveries (incident_id, organisation_id, location_id, department_id, area, cause,
                                       recovery, cost_pence, outcome, handled_by)
  values (v_issue.id, v_issue.organisation_id, v_issue.location_id, v_issue.department_id, p_area, p_cause,
          (select array_agg(distinct x order by x) from unnest(p_recovery) x), p_cost_pence, p_outcome,
          (select auth.uid()))
  on conflict (incident_id) do update
    set area = excluded.area, cause = excluded.cause, recovery = excluded.recovery,
        cost_pence = excluded.cost_pence, outcome = excluded.outcome, handled_by = excluded.handled_by,
        location_id = excluded.location_id, department_id = excluded.department_id, updated_at = now();
exception
  when check_violation then
    raise exception 'Check the recovery and its cost.' using errcode = '22023';
end;
$$;
revoke all on function public.guest_recovery_save(uuid, text, text, text[], int, text) from public, anon;
grant execute on function public.guest_recovery_save(uuid, text, text, text[], int, text) to authenticated;

-- A guest complaint needs its recovery recorded before it is resolved.
create function private.incident_guest_recovery_required()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'resolved' and old.status <> 'resolved' and new.kind = 'guest'
     and not exists (select 1 from public.guest_recoveries g where g.incident_id = new.id) then
    raise exception 'guest_recovery_required' using errcode = '23514',
      detail = 'Record how the guest complaint was put right before resolving it.';
  end if;
  return new;
end;
$$;
revoke all on function private.incident_guest_recovery_required() from public;

create trigger incident_reports_guest_recovery before update of status on public.incident_reports
  for each row execute function private.incident_guest_recovery_required();
