-- Taventra Hub · Repairs are managed by maintenance, and their cost is read only by them (22/12/2026).
-- Before: anyone with maintenance.manage at a property managed every job and all equipment, and
-- everybody at the property could read what a repair cost.
-- Now maintenance.manage counts for whole-property and all-access people and the property's
-- maintenance department; at a property without one, for everyone assigned there who holds it
-- (private.rls_maintenance_locations). Everyone else still reports faults, follows the jobs at their
-- property, adds notes and finishes jobs given to them.
--
-- Cost: a policy cannot hide one column, and taking the column away would break the app in use, which
-- names it in its queries. So the money moves to its own table, public.mt_job_costs, and
-- mt_jobs.cost_pence stays, always empty. Nothing in the app in use fails; until the new app is out,
-- owners and managers see no repair cost on its screens (nothing is lost: costs entered meanwhile go
-- to the new table too). Drop mt_jobs.cost_pence in a later release, when no deployed app reads it.
-- A cost was also kept in the job's timeline (mt_job_notes.meta): moved in the same way, one row per
-- timeline entry, so the history of a job that was reopened and fixed again is kept.
--
-- Previous definitions: 20261204155658_p7a_maintenance_tables (policies, mt_job_before_insert),
-- 20261204155807_p7a_maintenance_job_functions (mt_is_manager, mt_set_job_status).
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql (puts the costs back).

create or replace function private.mt_is_manager(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_member(p_org, 'maintenance')
    and private.has_permission(p_org, 'maintenance.manage')
    and private.can_access_location(p_org, p_location)
    and exists (select 1 from private.rls_maintenance_locations() k
                where k.organisation_id = p_org and k.location_id = p_location);
$$;

alter policy "Maintenance managers can add equipment" on public.mt_assets with check (
  coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select k.organisation_id, k.location_id from private.rls_maintenance_locations() k), false));
alter policy "Maintenance managers can change equipment" on public.mt_assets using (
  coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select k.organisation_id, k.location_id from private.rls_maintenance_locations() k), false))
  with check (
  coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select k.organisation_id, k.location_id from private.rls_maintenance_locations() k), false));

create table public.mt_job_costs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  job_id uuid not null,
  -- Empty: what the job cost, as it stands. Set: the cost recorded with that timeline entry.
  note_id uuid unique references public.mt_job_notes (id) on delete cascade,
  cost_pence integer not null check (cost_pence between 0 and 100000000),
  recorded_at timestamptz not null default now(),
  foreign key (job_id, organisation_id) references public.mt_jobs (id, organisation_id) on delete cascade
);
comment on table public.mt_job_costs is
  'What repairs cost, apart from the job so that only the people who manage repairs at the property read it. Written by mt_set_job_status().';
create unique index mt_job_costs_current_key on public.mt_job_costs (job_id) where note_id is null;
create index mt_job_costs_job_idx on public.mt_job_costs (job_id, organisation_id);
create index mt_job_costs_org_idx on public.mt_job_costs (organisation_id);
create index mt_job_costs_location_idx on public.mt_job_costs (location_id);
alter table public.mt_job_costs enable row level security;
revoke all on public.mt_job_costs from public, anon, authenticated;
grant select on public.mt_job_costs to authenticated;
create policy "Maintenance managers can view repair costs" on public.mt_job_costs for select to authenticated using (
  coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select k.organisation_id, k.location_id from private.rls_maintenance_locations() k), false));

insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence, recorded_at)
select j.organisation_id, j.location_id, j.id, j.cost_pence, coalesce(j.fixed_at, j.updated_at)
from public.mt_jobs j where j.cost_pence is not null;
insert into public.mt_job_costs (organisation_id, location_id, job_id, note_id, cost_pence, recorded_at)
select j.organisation_id, j.location_id, j.id, n.id, (n.meta ->> 'cost_pence')::integer, n.created_at
from public.mt_job_notes n join public.mt_jobs j on j.id = n.job_id
where jsonb_typeof(n.meta -> 'cost_pence') = 'number';
-- A move, not a change to the jobs: no audit rows, events or notifications for it.
alter table public.mt_jobs disable trigger user;
update public.mt_jobs set cost_pence = null where cost_pence is not null;
alter table public.mt_jobs enable trigger user;
update public.mt_job_notes set meta = meta - 'cost_pence' where meta ? 'cost_pence';
alter table public.mt_jobs add constraint mt_jobs_cost_moved check (cost_pence is null);
comment on column public.mt_jobs.cost_pence is
  'Always empty since 22/12/2026: costs are in mt_job_costs. Drop once no deployed app reads it.';
-- Costs were in the audit log with the job; they still are.
create trigger mt_job_costs_audit after insert or update or delete on public.mt_job_costs
  for each row execute function private.audit_row_change('organisation_id');

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('private.mt_job_before_insert()',
     'private.has_permission(new.organisation_id, ''maintenance.manage'')',
     'private.mt_is_manager(new.organisation_id, new.location_id)'),
    ('public.mt_set_job_status(uuid, text, text, integer)',
     '  v_day date;
begin', '  v_day date;
  v_note uuid;
begin'),
    ('public.mt_set_job_status(uuid, text, text, integer)',
     '    cost_pence = case when p_status = ''fixed'' then p_cost_pence else cost_pence end,
', ''),
    ('public.mt_set_job_status(uuid, text, text, integer)',
     'jsonb_build_object(''from'', j.status, ''to'', p_status, ''cost_pence'',
                             case when p_status = ''fixed'' then p_cost_pence end),
          v_text);',
     'jsonb_build_object(''from'', j.status, ''to'', p_status),
          v_text)
  returning id into v_note;
  -- What it cost is kept apart from the job: only the people who manage repairs here read it.
  if p_status = ''fixed'' then
    delete from public.mt_job_costs where job_id = j.id and note_id is null and p_cost_pence is null;
    if p_cost_pence is not null then
      insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence)
      values (j.organisation_id, j.location_id, j.id, p_cost_pence)
      on conflict (job_id) where note_id is null
      do update set cost_pence = excluded.cost_pence, recorded_at = now();
      insert into public.mt_job_costs (organisation_id, location_id, job_id, note_id, cost_pence)
      values (j.organisation_id, j.location_id, j.id, v_note, p_cost_pence);
    end if;
  end if;')
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
