-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 1.
--
-- Taventra Hub · Rollback of 20261223240010 (food-safety set-up belongs to the kitchen),
-- 20261223240020 (another team's audits) and 20261223240030 (who approves the demo's audits).
-- Restores the previous functions and policies exactly.
-- WARNING: this reopens both gaps: every department manager can again change the kitchen's food-safety
-- set-up and close, cancel, approve or rewrite another team's audits. No data is changed.
-- The app works with or without it; its screens go on hiding what the database would then allow.
-- To apply the migrations again, also remove versions 20261223240010 to 20261223240030 from
-- supabase_migrations.schema_migrations.
-- Tested on the local harness: apply, roll back, compare every function and policy, apply again.
begin;

-- 1. Audits: the guards of 20261204174620 and 20261223220000 (the empty-owner fix stays).
do $p$
declare
  g record;
  v_def text;
begin
  for g in select * from (values
    ('public.au_set_action_status(uuid, text, text, text)',
     'v_manager := private.au_can(a.organisation_id, a.location_id, ''audits.manage'');',
     E'v_manager := private.au_can_change(a.organisation_id, a.location_id,\n    (select r.started_by from public.au_runs r where r.id = a.run_id));'),
    ('public.au_manage_action(uuid, uuid, date)',
     'not private.au_can(a.organisation_id, a.location_id, ''audits.manage'') then',
     E'not private.au_can_change(a.organisation_id, a.location_id,\n       (select r.started_by from public.au_runs r where r.id = a.run_id)) then'),
    ('public.au_cancel_run(uuid)',
     'private.au_can(r.organisation_id, r.location_id, ''audits.manage'')',
     'private.au_can_change(r.organisation_id, r.location_id, r.started_by)'),
    ('public.au_approve_run(uuid, text)',
     'private.au_can(r.organisation_id, r.location_id, ''audits.manage'')',
     'private.au_can_change(r.organisation_id, r.location_id, r.started_by)'),
    ('public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb)',
     'private.au_can(p_organisation_id, t.location_id, ''audits.manage'')',
     'private.au_can_change(p_organisation_id, t.location_id, t.created_by)'),
    ('public.au_set_template_archived(uuid, boolean)',
     'private.au_can(t.organisation_id, t.location_id, ''audits.manage'')',
     'private.au_can_change(t.organisation_id, t.location_id, t.created_by)')) x(fn, old, new) loop
    v_def := pg_get_functiondef(g.fn::regprocedure);
    if length(v_def) - length(replace(v_def, g.new, '')) <> length(g.new) then
      raise exception '% has changed since: its guard was not found once', g.fn;
    end if;
    execute replace(v_def, g.new, g.old);
  end loop;
end;
$p$;
drop function private.au_can_change(uuid, uuid, uuid);

-- 2. Food-safety set-up.
create or replace function private.fs_can_at(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'food_safety')
     and (private.has_permission(p_org, p_perm)
          or (p_perm = 'food_safety.record' and private.has_permission(p_org, 'food_safety.manage')))
     and private.can_access_location(p_org, p_location);
$$;

create or replace function private.fs_can_manage(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'food_safety') and private.has_permission(p_org, 'food_safety.manage');
$$;

create or replace function private.can_manage_suppliers(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.st_can(p_org, null, 'stock.manage')
      or (private.module_member(p_org, 'food_safety') and private.has_permission(p_org, 'food_safety.manage'));
$$;

alter policy "Food safety managers can add equipment" on public.fs_equipment
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)));
alter policy "Food safety managers can change equipment" on public.fs_equipment
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)))
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false));
alter policy "Food safety managers can add cleaning tasks" on public.fs_cleaning_tasks
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)));
alter policy "Food safety managers can change cleaning tasks" on public.fs_cleaning_tasks
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)))
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false));

-- 3. The demo's audits at the Brasserie are approved by its manager again.
do $do$
declare
  v_def text := pg_get_functiondef('private.demo_audits(uuid,uuid,uuid,jsonb,date)'::regprocedure);
  c_new constant text := ', v_bsup, v_gm, ';
begin
  if (length(v_def) - length(replace(v_def, c_new, ''))) / length(c_new) <> 5 then
    raise exception 'demo_audits has changed since: its five approvals were not found';
  end if;
  execute replace(v_def, c_new, ', v_bsup, v_bmgr, ');
end;
$do$;

commit;
