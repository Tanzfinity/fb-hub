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
-- This file is number 3.
--
-- Taventra Hub · Rollback of the department home security fixes, 20261223220010 to 20261223220060
-- (Action Centre owner notes, checklists of a department, prep lists and the 86 board, property-wide
-- rota settings, clocking set-up, the department on a task). Restores the previous policies and
-- functions exactly (as PostgreSQL printed them) and drops what those migrations added.
--
-- NOT ROLLED BACK, on purpose: 20261223220000 (guards over an empty owner). Before it, any member of
-- the business could close an audit action nobody was given, and mt_set_job_status, ev_set_task_done,
-- au_cancel_run, st_cancel_stocktake, ev_withdraw_menu and fnb_add_refusal_note had the same hole.
-- Nothing depends on the hole, so those seven functions stay as they are. The script for the other
-- limits puts back the repair function of 20261222160000 (safe) and keeps the refusal-note guard.
--
-- WARNING: this reopens the other leaks those migrations closed. Roll the app back first: its kitchen
-- screens call public.my_kitchen_board_locations(), and without it they are read-only.
-- Lost: action_item_states.location_id (written again as items are changed). Nothing else.
-- To apply the migrations again, also remove versions 20261223220010 to 20261223220060 from
-- supabase_migrations.schema_migrations.
-- Tested on the local harness: apply, roll back, compare every function and policy, apply again.
begin;
set local search_path = public;

alter policy "Owners, editors and whole-property managers see item states" on public.action_item_states rename to "Managers see item owners; people see items given to them";
alter policy "Managers see item owners; people see items given to them" on public.action_item_states using (((organisation_id IN ( SELECT private.rls_permission_orgs('actions.manage'::text) AS rls_permission_orgs)) OR (owner_id = ( SELECT auth.uid() AS uid))));

alter policy "Checklist managers can create templates" on public.checklist_templates with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))) AND ((location_id IS NOT NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_whole_business_orgs() AS rls_whole_business_orgs)), false))));

alter policy "Checklist managers can update templates" on public.checklist_templates using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND ((location_id IS NOT NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_whole_business_orgs() AS rls_whole_business_orgs)), false)))) with check ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))) AND ((location_id IS NOT NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_whole_business_orgs() AS rls_whole_business_orgs)), false))));

alter policy "Checklist managers can add template versions" on public.checklist_template_versions with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND (template_id IN ( SELECT t.id
   FROM checklist_templates t
  WHERE ((t.location_id IS NOT NULL) OR COALESCE((t.organisation_id IN ( SELECT private.rls_whole_business_orgs() AS rls_whole_business_orgs)), false))))));

alter policy "Checklist managers can add items to new versions" on public.checklist_items with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND (NOT (EXISTS ( SELECT 1
   FROM checklist_runs r
  WHERE (r.version_id = checklist_items.version_id)))) AND (version_id IN ( SELECT v.id
   FROM (checklist_template_versions v
     JOIN checklist_templates t ON ((t.id = v.template_id)))
  WHERE ((t.location_id IS NOT NULL) OR COALESCE((t.organisation_id IN ( SELECT private.rls_whole_business_orgs() AS rls_whole_business_orgs)), false))))));

alter policy "Rota managers add to rota_opening_hours" on public.rota_opening_hours with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers change rota_opening_hours" on public.rota_opening_hours using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false)) with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers remove from rota_opening_hours" on public.rota_opening_hours using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers add to rota_time_bands" on public.rota_time_bands with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers change rota_time_bands" on public.rota_time_bands using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false)) with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers remove from rota_time_bands" on public.rota_time_bands using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers add to rota_events" on public.rota_events with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers change rota_events" on public.rota_events using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false)) with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Rota managers remove from rota_events" on public.rota_events using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

alter policy "Time managers set up clocking for their properties" on public.clock_settings with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('time_attendance'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('time.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Time managers change clocking for their properties" on public.clock_settings using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('time_attendance'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('time.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))) with check (true);

alter policy "Members can create tasks" on public.tasks with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('tasks'::text) AS rls_module_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))) AND ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('tasks.manage'::text) AS rls_permission_orgs)), false) AND ((department_id IS NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_all_department_orgs() AS rls_all_department_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, location_id, department_id) IN ( SELECT a.organisation_id,
    a.location_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false) OR ((location_id IS NULL) AND (COALESCE((organisation_id IN ( SELECT a.organisation_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, department_id) IN ( SELECT a.organisation_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false))))) OR ((assignee_id = ( SELECT auth.uid() AS uid)) AND (assigned_role_id IS NULL)))));

CREATE OR REPLACE FUNCTION public.set_action_item(p_org uuid, p_kind text, p_ref uuid, p_action text, p_owner uuid DEFAULT NULL::uuid, p_until timestamp with time zone DEFAULT NULL::timestamp with time zone, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_title text;
  v_me uuid := (select auth.uid());
begin
  if p_action not in ('take', 'assign', 'release', 'snooze', 'unsnooze') then
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if not private.has_permission(p_org, 'actions.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  -- Only items the caller can see right now (their own RLS and permissions apply).
  select i.title into v_title from public.action_items(p_org) i
  where i.kind = p_kind and i.ref_id = p_ref limit 1;
  if not found then
    raise exception 'This item is no longer open.' using errcode = 'P0002';
  end if;
  if p_action = 'assign' and p_owner is null then
    raise exception 'Choose who should deal with it.' using errcode = '22023';
  end if;

  perform set_config('taventra.action_item_write', 'on', true);
  insert into public.action_item_states as st
    (organisation_id, kind, ref_id, title, owner_id, snoozed_until, snooze_note)
  values (p_org, p_kind, p_ref, left(v_title, 200),
          case p_action when 'take' then v_me when 'assign' then p_owner end,
          case when p_action = 'snooze' then p_until end,
          case when p_action = 'snooze' then nullif(btrim(coalesce(p_note, '')), '') end)
  on conflict (organisation_id, kind, ref_id) do update set
    title = excluded.title,
    owner_id = case p_action when 'take' then v_me when 'assign' then p_owner
                             when 'release' then null else st.owner_id end,
    snoozed_until = case p_action when 'snooze' then p_until when 'unsnooze' then null
                                  else st.snoozed_until end,
    snooze_note = case p_action when 'snooze' then nullif(btrim(coalesce(p_note, '')), '')
                                when 'unsnooze' then null else st.snooze_note end;
  perform set_config('taventra.action_item_write', '', true);
end;
$function$
;

CREATE OR REPLACE FUNCTION private.action_centre_for(p_org uuid, p_kinds text[])
 RETURNS TABLE(kind text, base_severity integer, severity integer, escalated boolean, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid, owner_id uuid, owner_name text, snoozed_until timestamp with time zone, snooze_note text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  return query
  with cfg as (
    select coalesce((select s.raise_after_hours from public.action_settings s where s.organisation_id = p_org), 4) as raise_h
  )
  select i.kind, i.severity,
         case when e.esc then greatest(i.severity - 1, 1) else i.severity end,
         e.esc, i.title, i.detail, i.due_at, i.link, i.ref_id, i.location_id,
         st.owner_id, coalesce(p.preferred_name, p.full_name, p.email),
         case when st.snoozed_until > now() then st.snoozed_until end,
         case when st.snoozed_until > now() then st.snooze_note end
  from private.action_items_scoped(p_org, p_kinds) i
  cross join cfg
  left join public.action_item_states st
    on st.organisation_id = p_org and st.kind = i.kind and st.ref_id = i.ref_id
  left join public.profiles p on p.id = st.owner_id
  cross join lateral (
    select i.severity > 1
       and i.kind = any (private.action_operational_kinds())
       and i.due_at is not null
       and i.due_at <= now() - make_interval(hours => cfg.raise_h)
       and not coalesce(st.snoozed_until > now(), false) as esc
  ) e
  order by 3, 4 desc, 7 nulls last;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.save_checklist_template(p_organisation_id uuid, p_template_id uuid, p_location_id uuid, p_name text, p_description text, p_category text, p_frequency text, p_weekdays smallint[], p_due_time time without time zone, p_items jsonb, p_department_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_template uuid := p_template_id;
  v_version uuid;
  v_next int;
  v_item jsonb;
  v_pos int := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one check.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'A checklist can have up to 100 checks.' using errcode = 'P0001';
  end if;

  if v_template is null then
    insert into public.checklist_templates
      (organisation_id, location_id, department_id, name, description, category, frequency, weekdays, due_time)
    values (p_organisation_id, p_location_id, p_department_id, btrim(p_name), nullif(btrim(p_description), ''), p_category,
            p_frequency, p_weekdays, p_due_time)
    returning id into v_template;
  else
    update public.checklist_templates
      set location_id = p_location_id, department_id = p_department_id, name = btrim(p_name),
          description = nullif(btrim(p_description), ''),
          category = p_category, frequency = p_frequency, weekdays = p_weekdays, due_time = p_due_time
      where id = v_template and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Checklist not found.' using errcode = 'P0001';
    end if;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_next
  from public.checklist_template_versions where template_id = v_template;

  insert into public.checklist_template_versions (organisation_id, template_id, version_no)
  values (p_organisation_id, v_template, v_next)
  returning id into v_version;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.checklist_items
      (organisation_id, version_id, position, kind, label, required, min_value, max_value, unit, guidance)
    values (
      p_organisation_id, v_version, v_pos,
      v_item ->> 'kind', btrim(v_item ->> 'label'),
      coalesce((v_item ->> 'required')::boolean, true),
      nullif(v_item ->> 'min', '')::numeric, nullif(v_item ->> 'max', '')::numeric,
      nullif(btrim(coalesce(v_item ->> 'unit', '')), ''), nullif(btrim(coalesce(v_item ->> 'guidance', '')), '')
    );
    v_pos := v_pos + 1;
  end loop;

  update public.checklist_templates set current_version_id = v_version where id = v_template;
  return v_template;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.fnb_can(p_org uuid, p_location uuid, p_perm text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'daily_operations')
     and private.has_permission(p_org, p_perm)
     and exists (select 1 from public.locations l
                 where l.id = p_location and l.organisation_id = p_org and l.archived_at is null)
     and private.can_access_location(p_org, p_location);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fnb_prep_task_set_status(p_org uuid, p_id uuid, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_task public.fnb_prep_tasks;
  v_list public.fnb_prep_lists;
begin
  select * into v_task from public.fnb_prep_tasks t where t.id = p_id and t.organisation_id = p_org;
  if v_task.id is null then
    raise exception 'Prep task not found.' using errcode = 'P0002';
  end if;
  if not (private.fnb_can(p_org, v_task.location_id, 'fnb.prep')
          or private.fnb_can(p_org, v_task.location_id, 'fnb.prep_manage')) then
    raise exception 'You cannot update prep tasks here.' using errcode = '42501';
  end if;
  if not private.can_access_department(p_org, v_task.location_id, v_task.department_id) then
    raise exception 'Prep task not found.' using errcode = 'P0002';
  end if;
  select * into v_list from public.fnb_prep_lists l where l.id = v_task.list_id;
  if v_list.status = 'closed' then
    raise exception 'list_closed' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('to_do', 'doing', 'done', 'not_needed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  update public.fnb_prep_tasks set
    status = p_status,
    done_by = case when p_status = 'done' then (select auth.uid()) end,
    done_at = case when p_status = 'done' then now() end,
    note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note)
  where id = v_task.id;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.require_time_manager(p_location uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
begin
  select organisation_id into v_org from public.locations where id = p_location;
  if v_org is null or not (private.module_member(v_org, 'time_attendance')
       and private.has_permission(v_org, 'time.manage')
       and private.can_access_location(v_org, p_location)) then
    raise exception 'You cannot set up clocking for this property.' using errcode = '42501';
  end if;
  return v_org;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.task_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_manager boolean := private.has_permission(new.organisation_id, 'tasks.manage');
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.memberships
    where organisation_id = new.organisation_id and user_id = new.assignee_id and status = 'active'
  ) then
    raise exception 'The assignee must be an active member of this organisation.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments d
    where d.id = new.department_id and d.location_id is not distinct from new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' then
    if old.status <> 'open' and new.status <> old.status and not v_manager then
      raise exception 'Only a manager can reopen a task.' using errcode = 'P0001';
    end if;
    -- Assignees who are not task managers may only change the status.
    if not v_manager and (
      new.title is distinct from old.title or new.description is distinct from old.description
      or new.priority is distinct from old.priority or new.due_at is distinct from old.due_at
      or new.assignee_id is distinct from old.assignee_id or new.assigned_role_id is distinct from old.assigned_role_id
      or new.location_id is distinct from old.location_id or new.department_id is distinct from old.department_id
    ) then
      raise exception 'You can only mark this task as done.' using errcode = 'P0001';
    end if;
    if new.status = 'done' and old.status <> 'done' then
      new.completed_by := (select auth.uid());
      new.completed_at := now();
    elsif new.status = 'open' then
      new.completed_by := null;
      new.completed_at := null;
    end if;
  end if;
  return new;
end;
$function$
;

drop function public.my_kitchen_board_locations(uuid);
drop function private.fnb_holds(uuid, uuid, text);
drop function private.rls_eighty_six_locations();
drop function private.action_item_state_put(uuid, text, uuid, text, text, uuid, uuid, timestamptz, text);
drop function private.action_item_states_of(uuid);
alter table public.action_item_states drop column location_id;

commit;
