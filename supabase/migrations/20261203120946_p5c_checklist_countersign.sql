-- F&B Hub · Phase 5c · Countersigning completed checklists (put off from Phase 3).
--
-- A manager (checklists.manage) at the property can countersign a completed checklist
-- once, with an optional note. Nobody can countersign a checklist they completed
-- themselves. Countersignatures are immutable records of their own; the checklist is
-- unchanged. Completed checklists with an answer outside its limits wait in the Action
-- Centre for a countersignature (last 3 days).

create table public.checklist_verifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  run_id uuid not null unique references public.checklist_runs (id) on delete cascade,
  note text check (note is null or char_length(note) <= 500),
  verified_by uuid default auth.uid() references auth.users (id) on delete set null,
  verified_at timestamptz not null default now()
);
create index checklist_verifications_org_time_idx on public.checklist_verifications (organisation_id, verified_at desc);
comment on table public.checklist_verifications is
  'Countersignatures of completed checklists. Immutable; one per checklist; never by the person who completed it.';

create or replace function private.checklist_verification_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs;
begin
  select * into r from public.checklist_runs
  where id = new.run_id and organisation_id = new.organisation_id;
  if r.id is null or r.status <> 'completed' then
    raise exception 'Only a completed checklist can be countersigned.' using errcode = 'P0001';
  end if;
  if r.completed_by = (select auth.uid()) then
    raise exception 'Someone else must countersign a checklist you completed.' using errcode = 'P0001';
  end if;
  new.location_id := r.location_id;
  new.note := nullif(btrim(new.note), '');
  new.verified_by := (select auth.uid());
  new.verified_at := now();
  return new;
end;
$$;
revoke all on function private.checklist_verification_before_insert() from public;

create trigger checklist_verifications_before_insert before insert on public.checklist_verifications
  for each row execute function private.checklist_verification_before_insert();
create trigger checklist_verifications_audit after insert on public.checklist_verifications
  for each row execute function private.audit_row_change('organisation_id');

alter table public.checklist_verifications enable row level security;
revoke all on public.checklist_verifications from anon, authenticated;
grant select on public.checklist_verifications to authenticated;
grant insert (organisation_id, run_id, note) on public.checklist_verifications to authenticated;
-- No update or delete grants: a countersignature cannot be changed or withdrawn.

create policy "Members can view countersignatures at their properties"
  on public.checklist_verifications for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Checklist managers can countersign at their properties"
  on public.checklist_verifications for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('checklists.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Action Centre: completed checklists with an answer outside its limits, not yet countersigned.
do $patch$
declare
  v_def text := pg_get_functiondef('public.action_items(uuid)'::regprocedure);
  v_old text := E'  select ''checklist_overdue'',';
  v_new text := E'  select ''checklist_countersign'', 2, ct.name, l.name, cr.completed_at,\n'
             || E'         ''/checklists/runs/'' || cr.id, cr.id\n'
             || E'  from public.checklist_runs cr\n'
             || E'  join public.checklist_templates ct on ct.id = cr.template_id\n'
             || E'  join public.locations l on l.id = cr.location_id\n'
             || E'  where cr.organisation_id = p_organisation_id and cr.status = ''completed''\n'
             || E'    and cr.completed_at > now() - interval ''3 days''\n'
             || E'    and cr.completed_by is distinct from (select auth.uid())\n'
             || E'    and exists (select 1 from public.checklist_responses x where x.run_id = cr.id and x.is_out_of_range)\n'
             || E'    and not exists (select 1 from public.checklist_verifications v where v.run_id = cr.id)\n'
             || E'    and private.has_permission(p_organisation_id, ''checklists.manage'')\n\n'
             || E'  union all\n'
             || v_old;
begin
  if position('checklist_countersign' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'action_items() has changed; patch it by hand';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
