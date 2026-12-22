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
-- This file is number 7.
--
-- Rollback for 20261222235000–20261222235060 (licences, refusals, stock and costs, maintenance,
-- business-wide checklists, takings and reports). Puts back the exact functions and policies that
-- were in force before (generated from the database with pg_get_functiondef and pg_policy), moves the
-- repair costs back onto the jobs and their timeline, and removes the new table and helpers.
-- WARNING: this reopens the leaks those migrations close. Roll the app back first: its screens read
-- public.mt_job_costs and call public.my_property_limits, and without them they show no costs and
-- hide the managing controls.
-- To apply the migrations again afterwards, also remove their rows from
-- supabase_migrations.schema_migrations (versions 20261222235000 to 20261222235060).
-- Two guards stay corrected: public.mt_set_job_status is the one of 20261222160000 and
-- public.fnb_add_refusal_note keeps the fix of 20261223220000 (a record without an owner is nobody's).
-- Tested on the local harness: apply, roll back, compare every function, policy and cost, apply again.
begin;

-- The costs go back where they were. A move, not a change to the jobs: no audit rows or notifications.
alter table public.mt_jobs drop constraint mt_jobs_cost_moved;
alter table public.mt_jobs disable trigger user;
update public.mt_jobs j set cost_pence = c.cost_pence
from public.mt_job_costs c where c.job_id = j.id and c.note_id is null;
alter table public.mt_jobs enable trigger user;
update public.mt_job_notes n set meta = n.meta || jsonb_build_object('cost_pence', c.cost_pence)
from public.mt_job_costs c where c.note_id = n.id;
comment on column public.mt_jobs.cost_pence is null;


alter policy "Checklist managers can add items to new versions" on public.checklist_items with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND (NOT (EXISTS ( SELECT 1
   FROM checklist_runs r
  WHERE (r.version_id = checklist_items.version_id))))));

alter policy "Checklist managers can add template versions" on public.checklist_template_versions with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false)));

alter policy "Checklist managers can create templates" on public.checklist_templates with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))));

alter policy "Checklist managers can update templates" on public.checklist_templates using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false))) with check ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('checklists.manage'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))));

alter policy "Managers see refusals at their properties; staff see their own" on public.fnb_refusals using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('daily_operations'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('fnb.refusals_view'::text) AS rls_permission_orgs)), false) OR ((recorded_by = ( SELECT auth.uid() AS uid)) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('fnb.refusals_record'::text) AS rls_permission_orgs)), false)))));

alter policy "Maintenance managers can add equipment" on public.mt_assets with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('maintenance'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('maintenance.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Maintenance managers can change equipment" on public.mt_assets using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('maintenance'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('maintenance.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))) with check (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('maintenance.manage'::text) AS rls_permission_orgs)), false));

alter policy "Stock managers can read recipe costings" on public.rc_costings using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('stock'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('allergens'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('stock.manage'::text) AS rls_permission_orgs)), false)));

alter policy "Stock managers can read recipe costing lines" on public.rc_lines using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('stock'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('allergens'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('stock.manage'::text) AS rls_permission_orgs)), false)));

alter policy "Stock managers can read dish prices at their properties" on public.rc_prices using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('stock'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('allergens'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('stock.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Regulatory readers can read" on public.reg_control_links using ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('regulatory.view'::text) AS rls_permission_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false)));

alter policy "Regulatory readers can read" on public.reg_licence_conditions using ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('regulatory.view'::text) AS rls_permission_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false)));

alter policy "Regulatory readers can read" on public.reg_licence_events using ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('regulatory.view'::text) AS rls_permission_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false)));

alter policy "Regulatory readers and the holder can read" on public.reg_licences using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('regulatory.view'::text) AS rls_permission_orgs)), false) OR COALESCE((holder_membership_id IN ( SELECT m.membership_id
   FROM private.rls_my_memberships() m(organisation_id, membership_id))), false))));

alter policy "Takings managers see their sites' sales" on public.sales_records using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('rota'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('takings.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Licence copies: licence managers remove unused files" on storage.objects using (((bucket_id = 'regulatory-licences'::text) AND COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false) AND COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_permission_orgs('regulatory.licences'::text) AS rls_permission_orgs)), false) AND (NOT (EXISTS ( SELECT 1
   FROM reg_licences l
  WHERE (l.file_path = objects.name))))));

alter policy "Licence copies: regulatory readers read" on storage.objects using (((bucket_id = 'regulatory-licences'::text) AND COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_module_orgs('regulatory_intelligence'::text) AS rls_module_orgs)), false) AND COALESCE((private.try_uuid((storage.foldername(name))[1]) IN ( SELECT private.rls_permission_orgs('regulatory.view'::text) AS rls_permission_orgs)), false)));

CREATE OR REPLACE FUNCTION private.check_rc_site(p_org uuid, p_location uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.rc_can(p_org, null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is null or not exists (
    select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org and l.archived_at is null
  ) then
    raise exception 'Unknown site' using errcode = '22023';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.mt_is_manager(p_org uuid, p_location uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'maintenance')
    and private.has_permission(p_org, 'maintenance.manage')
    and private.can_access_location(p_org, p_location);
$function$;

CREATE OR REPLACE FUNCTION private.mt_job_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_manager boolean := private.has_permission(new.organisation_id, 'maintenance.manage');
begin
  new.reported_by := (select auth.uid());
  new.reported_at := now();
  new.status := 'reported';
  new.assigned_to := null;
  new.contractor := null;
  new.resolution := null;
  new.cost_pence := null;
  new.fixed_by := null;
  new.fixed_at := null;
  new.updated_at := now();
  if new.kind = 'service' and not v_manager then
    raise exception 'Only a manager can plan a service.' using errcode = 'P0001';
  end if;
  if not v_manager then
    new.due_on := null;
  end if;
  if new.asset_id is not null and not exists (
    select 1 from public.mt_assets a
    where a.id = new.asset_id and a.organisation_id = new.organisation_id and a.location_id = new.location_id
  ) then
    raise exception 'That equipment is at a different property.' using errcode = 'P0001';
  end if;
  -- Photos must sit in the reporter's own folder: {organisation_id}/{user_id}/...
  if new.photo_path is not null
     and new.photo_path not like new.organisation_id::text || '/' || (select auth.uid())::text || '/%' then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rc_can(p_org uuid, p_location uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'stock')
     and private.module_member(p_org, 'allergens')
     and private.has_permission(p_org, 'stock.manage')
     and (p_location is null or private.can_access_location(p_org, p_location));
end;
$function$;

CREATE OR REPLACE FUNCTION private.st_can(p_org uuid, p_location uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'stock')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end;
$function$;

CREATE OR REPLACE FUNCTION public.fnb_add_refusal_note(p_org uuid, p_id uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.fnb_refusals;
  v_id uuid;
begin
  select * into v from public.fnb_refusals r where r.id = p_id and r.organisation_id = p_org;
  if v.id is null then
    raise exception 'Refusal not found.' using errcode = 'P0002';
  end if;
  if not (private.fnb_can(p_org, v.location_id, 'fnb.refusals_view')
          or (coalesce(v.recorded_by = (select auth.uid()), false)
              and private.fnb_can(p_org, v.location_id, 'fnb.refusals_record'))) then
    raise exception 'You cannot add notes to this refusal.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 500 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_by)
  values (p_org, v.location_id, v.id, btrim(p_body), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fnb_review_refusal(p_org uuid, p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.fnb_refusals;
begin
  select * into v from public.fnb_refusals r where r.id = p_id and r.organisation_id = p_org;
  if v.id is null then
    raise exception 'Refusal not found.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v.location_id, 'fnb.refusals_view') then
    raise exception 'You cannot review refusals here.' using errcode = '42501';
  end if;
  if v.reviewed_at is not null then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  update public.fnb_refusals set reviewed_by = (select auth.uid()), reviewed_at = now() where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.log_export(p_org uuid, p_kind text, p_detail jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_allowed boolean;
  v_detail jsonb := jsonb_build_object('kind', p_kind);
  v_location uuid;
  k text;
  v text;
  ev public.ev_events;
  v_version integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A function sheet sent by email or printed / saved as PDF: who, which event and version,
  -- and how. Sheet writers and managers of the event's property only.
  if p_kind = 'event_sheet' then
    v := p_detail ->> 'event_id';
    if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select * into ev from public.ev_events e where e.id = v::uuid and e.organisation_id = p_org;
    end if;
    if ev.id is null or not private.ev_can_write_sheet(p_org, ev.location_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    v := p_detail ->> 'version';
    if v is null or v !~ '^\d{1,6}$' then
      raise exception 'Choose an issued version of this sheet.' using errcode = 'P0001';
    end if;
    v_version := v::integer;
    if v_version < 1 or v_version > ev.sheet_version then
      raise exception 'Choose an issued version of this sheet.' using errcode = 'P0001';
    end if;
    v := p_detail ->> 'via';
    if v is null or v not in ('email', 'pdf') then
      raise exception 'Choose email or PDF.' using errcode = 'P0001';
    end if;
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
    values (p_org, (select auth.uid()), 'event', 'export', ev.id,
            jsonb_build_object('kind', 'event_sheet', 'event_id', ev.id, 'version', v_version, 'via', v));
    return;
  end if;

  v_allowed := case p_kind
    when 'rota' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'timesheets' then private.module_member(p_org, 'time_attendance')
      and private.has_permission(p_org, 'time.manage')
    when 'payroll' then private.module_member(p_org, 'time_attendance')
      and private.hr_can(p_org, 'pay.manage')
    when 'competency' then private.module_member(p_org, 'staff')
      and private.has_permission(p_org, 'staff.view')
    when 'operations' then private.module_member(p_org, 'reporting')
      and private.has_permission(p_org, 'reports.view')
    when 'allergens' then private.module_member(p_org, 'allergens')
    when 'workforce' then
      (private.module_member(p_org, 'time_attendance') and private.has_permission(p_org, 'time.manage'))
      or (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage'))
      or (private.module_member(p_org, 'staff') and private.has_permission(p_org, 'staff.view'))
    when 'labour_cost' then private.module_member(p_org, 'hr_pay')
      and private.hr_can(p_org, 'pay.manage')
    when 'maintenance' then private.module_member(p_org, 'maintenance')
      and private.has_permission(p_org, 'maintenance.manage')
    when 'audits' then private.module_member(p_org, 'audits')
      and private.has_permission(p_org, 'audits.manage')
    when 'housekeeping' then private.module_member(p_org, 'housekeeping')
      and private.has_permission(p_org, 'housekeeping.manage')
    when 'events' then private.module_member(p_org, 'events')
      and private.has_permission(p_org, 'events.manage')
    when 'stock' then private.module_member(p_org, 'stock')
      and private.has_permission(p_org, 'stock.manage')
    when 'leave' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'labour_budget' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'haccp' then private.module_member(p_org, 'food_safety')
      and (private.has_permission(p_org, 'food_safety.record')
           or private.has_permission(p_org, 'food_safety.manage'))
    when 'refusals' then private.module_member(p_org, 'daily_operations')
      and private.has_permission(p_org, 'fnb.refusals_view')
    when 'spa' then private.module_member(p_org, 'spa')
      and private.has_permission(p_org, 'spa.manage')
    when 'dish_costing' then private.module_member(p_org, 'stock')
      and private.has_permission(p_org, 'stock.manage')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  for k in select jsonb_object_keys(coalesce(p_detail, '{}'::jsonb)) loop
    v := p_detail ->> k;
    if k in ('week', 'from', 'to') and v ~ '^\d{4}-\d{2}-\d{2}$' then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'format' and v in ('csv', 'xlsx', 'pdf') then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'rows' and v ~ '^\d{1,6}$' then
      v_detail := v_detail || jsonb_build_object(k, v::integer);
    elsif k = 'location_id' and v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select l.id into v_location from public.locations l
       where l.id = v::uuid and l.organisation_id = p_org;
      if v_location is not null then
        v_detail := v_detail || jsonb_build_object(k, v_location);
      end if;
    end if;
  end loop;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'export', v_location, v_detail);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mt_set_job_status(p_job uuid, p_status text, p_text text DEFAULT NULL::text, p_cost_pence integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.mt_jobs;
  v_manager boolean;
  v_assignee boolean;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_day date;
begin
  select * into j from public.mt_jobs where id = p_job for update;
  if j.id is null then
    raise exception 'You cannot change this job.' using errcode = '42501';
  end if;
  v_manager := private.mt_is_manager(j.organisation_id, j.location_id);
  v_assignee := coalesce(j.assigned_to = (select auth.uid()), false)
                and private.module_member(j.organisation_id, 'maintenance');
  if not v_manager and not v_assignee then
    raise exception 'You cannot change this job.' using errcode = '42501';
  end if;
  if p_status not in ('reported', 'assigned', 'waiting', 'fixed', 'cancelled') then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status = j.status then
    return;
  end if;
  if not v_manager and (p_status not in ('assigned', 'waiting', 'fixed') or j.status in ('fixed', 'cancelled')) then
    raise exception 'Only a manager can cancel or reopen a job.' using errcode = '42501';
  end if;
  if p_status = 'fixed' and (v_text is null or char_length(v_text) < 3) then
    raise exception 'Say what was done to fix it.' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and (v_text is null or char_length(v_text) < 3) then
    raise exception 'Give a reason for cancelling.' using errcode = 'P0001';
  end if;
  if char_length(v_text) > 2000 then
    raise exception 'That note is too long.' using errcode = 'P0001';
  end if;
  if p_cost_pence is not null and (p_cost_pence < 0 or p_cost_pence > 100000000) then
    raise exception 'Enter a cost between £0 and £1,000,000.' using errcode = 'P0001';
  end if;
  if p_status = 'assigned' and j.assigned_to is null and j.contractor is null then
    raise exception 'Assign someone first.' using errcode = 'P0001';
  end if;

  update public.mt_jobs set
    status = p_status,
    resolution = case when p_status in ('fixed', 'cancelled') then v_text else null end,
    cost_pence = case when p_status = 'fixed' then p_cost_pence else cost_pence end,
    fixed_by = case when p_status = 'fixed' then (select auth.uid()) else null end,
    fixed_at = case when p_status = 'fixed' then now() else null end,
    updated_at = now()
  where id = j.id;

  insert into public.mt_job_notes (organisation_id, job_id, kind, meta, body)
  values (j.organisation_id, j.id, 'status',
          jsonb_build_object('from', j.status, 'to', p_status, 'cost_pence',
                             case when p_status = 'fixed' then p_cost_pence end),
          v_text);

  -- A finished service moves the equipment's service date on.
  if p_status = 'fixed' and j.kind = 'service' and j.asset_id is not null then
    v_day := private.org_today(j.organisation_id);
    update public.mt_assets
      set last_serviced_on = greatest(coalesce(last_serviced_on, v_day), v_day), updated_at = now()
      where id = j.asset_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.performance_summary(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(location_id uuid, takings_pence bigint, labour_pence bigint, labour_uncosted integer, sick_days integer, sickness_pence bigint, waste_pence bigint, waste_uncosted integer, waste_top jsonb, complaints integer, checks_due integer, checks_missed integer, recovery_pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  v_tz text;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_takings boolean;
  v_pay boolean;
  v_sick boolean;
  v_sick_cost boolean;
  v_waste boolean;
  v_complaints boolean;
  v_checks boolean;
  v_recovery boolean;
  v_sc jsonb := '{}'::jsonb;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_today := private.org_today(p_org);
  v_start := (p_from::timestamp) at time zone v_tz;
  v_end := ((p_to + 1)::timestamp) at time zone v_tz;

  v_takings := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'takings.manage');
  v_pay := private.module_enabled(p_org, 'time_attendance') and private.hr_can(p_org, 'pay.manage');
  v_sick := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'rota.manage');
  v_sick_cost := private.module_enabled(p_org, 'rota') and private.hr_can(p_org, 'pay.manage');
  v_waste := private.module_enabled(p_org, 'stock') and private.has_permission(p_org, 'stock.manage');
  v_complaints := private.module_enabled(p_org, 'incidents');
  v_checks := private.module_enabled(p_org, 'daily_operations');
  v_recovery := private.module_enabled(p_org, 'incidents') and private.has_permission(p_org, 'incidents.manage');

  if v_sick_cost then
    select coalesce(jsonb_object_agg(s.loc, s.pence), '{}'::jsonb) into v_sc
    from (select sc.location_id::text as loc, sum(coalesce(sc.ssp_pence, 0) + coalesce(sc.cover_pence, 0))::bigint as pence
          from public.sickness_cost(p_org, p_from, p_to) sc
          where sc.location_id is not null
          group by 1) s;
  end if;

  return query
  with
  sites as (
    select l.id, l.created_at, l.archived_at
    from public.locations l
    where l.organisation_id = p_org
      and (l.archived_at is null or l.archived_at >= v_start)
      and private.can_access_location(p_org, l.id)
  ),
  sales as (
    select s.location_id as loc, s.day, s.stream, s.source, s.net_pence,
           bool_or(s.source <> 'manual') over (partition by s.location_id, s.day, s.stream) as has_system
    from public.sales_records s
    where v_takings and s.organisation_id = p_org and s.day between p_from and p_to
  ),
  takings as (
    select loc, sum(net_pence)::bigint as pence from sales
    where not (has_system and source = 'manual') group by loc
  ),
  entries as (
    select te.location_id as loc, te.membership_id,
      (te.clock_in_at at time zone v_tz)::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where v_pay and te.organisation_id = p_org and te.clock_out_at is not null
      and te.clock_in_at >= v_start and te.clock_in_at < v_end
  ),
  labour as (
    select e.loc, coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null), 0)::bigint as pence,
           count(*) filter (where r.rate is null)::int as uncosted
    from entries e
    left join lateral (select private.cost_rate_on(e.membership_id, e.d) as rate) r on true
    group by e.loc
  ),
  sick_people as (
    select distinct lr.membership_id as mid, d::date as day
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
    where v_sick and lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  ),
  sick as (
    select h.loc, count(*)::int as days
    from sick_people sp
    cross join lateral (
      select ea.location_id as loc from public.employee_assignments ea
      where ea.membership_id = sp.mid and ea.organisation_id = p_org
      order by ea.is_primary desc, ea.created_at, ea.id limit 1) h
    group by h.loc
  ),
  waste_rows as (
    select m.location_id as loc, m.item_id, -m.quantity_change as qty, nullif(m.unit_cost_pence, 0) as cost
    from public.st_movements m
    where v_waste and m.organisation_id = p_org and m.kind = 'waste'
      and m.occurred_at >= v_start and m.occurred_at < v_end
  ),
  waste_items as (
    select w.loc, i.name, coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0)::bigint as pence,
           sum(w.qty) as quantity,
           row_number() over (partition by w.loc order by coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0) desc,
                              sum(w.qty) desc, i.name) as rn
    from waste_rows w join public.st_items i on i.id = w.item_id
    group by w.loc, i.name
  ),
  waste as (
    select w.loc, sum(round(w.qty * w.cost)) filter (where w.cost is not null)::bigint as pence,
           count(*) filter (where w.cost is null)::int as uncosted
    from waste_rows w group by w.loc
  ),
  waste_top as (
    select wi.loc, jsonb_agg(jsonb_build_object('name', wi.name, 'pence', wi.pence, 'quantity', wi.quantity) order by wi.rn) as top
    from waste_items wi where wi.rn <= 3 group by wi.loc
  ),
  complaints as (
    select ir.location_id as loc, count(*)::int as n
    from public.incident_reports ir
    where v_complaints and ir.organisation_id = p_org
      and (ir.kind = 'guest' or ir.food_category = 'complaint')
      and private.can_access_department(p_org, ir.location_id, ir.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  recovery as (
    select g.location_id as loc, sum(g.cost_pence)::bigint as pence
    from public.guest_recoveries g
    join public.incident_reports ir on ir.id = g.incident_id
    where v_recovery and g.organisation_id = p_org
      and private.can_access_department(p_org, g.location_id, g.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  -- Scheduled checklists due each day before today (the report_operations rule), and whether done.
  days as (
    select g::date as d from generate_series(p_from, least(p_to, v_today - 1), interval '1 day') g
    where v_checks
  ),
  due as (
    select dy.d, t.id as template_id, s.id as loc
    from days dy
    join public.checklist_templates t
      on t.organisation_id = p_org and t.current_version_id is not null
     and t.frequency in ('daily', 'weekly')
     and extract(isodow from dy.d)::smallint = any (t.weekdays)
     and (t.created_at at time zone v_tz)::date <= dy.d
     and (t.archived_at is null or (t.archived_at at time zone v_tz)::date > dy.d)
    join sites s
      on (t.location_id is null or t.location_id = s.id)
     and (s.created_at at time zone v_tz)::date <= dy.d
     and (s.archived_at is null or (s.archived_at at time zone v_tz)::date > dy.d)
  ),
  checks as (
    select du.loc, count(*)::int as due,
           count(*) filter (where not exists (
             select 1 from public.checklist_runs r
             where r.template_id = du.template_id and r.location_id = du.loc and r.run_date = du.d
               and r.is_scheduled and r.status = 'completed'))::int as missed
    from due du group by du.loc
  )
  select s.id,
    case when v_takings then coalesce(tk.pence, 0) end,
    case when v_pay then coalesce(lb.pence, 0) end,
    case when v_pay then coalesce(lb.uncosted, 0) end,
    case when v_sick then coalesce(sk.days, 0) end,
    case when v_sick_cost then coalesce((v_sc ->> s.id::text)::bigint, 0) end,
    case when v_waste then coalesce(ws.pence, 0) end,
    case when v_waste then coalesce(ws.uncosted, 0) end,
    case when v_waste then coalesce(wt.top, '[]'::jsonb) end,
    case when v_complaints then coalesce(cp.n, 0) end,
    case when v_checks then coalesce(ck.due, 0) end,
    case when v_checks then coalesce(ck.missed, 0) end,
    case when v_recovery then coalesce(rc.pence, 0) end
  from sites s
  left join takings tk on tk.loc = s.id
  left join labour lb on lb.loc = s.id
  left join sick sk on sk.loc = s.id
  left join waste ws on ws.loc = s.id
  left join waste_top wt on wt.loc = s.id
  left join complaints cp on cp.loc = s.id
  left join checks ck on ck.loc = s.id
  left join recovery rc on rc.loc = s.id
  order by s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reg_condition_link(p_org uuid, p_condition uuid, p_kind text, p_ref uuid, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licence_conditions where id = p_condition and organisation_id = p_org) then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
  perform private.reg_check_ref(p_org, p_kind, p_ref);
  if coalesce(p_on, false) then
    insert into public.reg_control_links (organisation_id, condition_id, kind, ref_id, created_by)
    values (p_org, p_condition, p_kind, p_ref, (select auth.uid()))
    on conflict on constraint reg_control_links_unique do nothing;
  else
    delete from public.reg_control_links
    where organisation_id = p_org and condition_id = p_condition and kind = p_kind and ref_id = p_ref;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reg_licence_condition_delete(p_org uuid, p_condition uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  delete from public.reg_licence_conditions where id = p_condition and organisation_id = p_org;
  if not found then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reg_licence_condition_save(p_org uuid, p_condition jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid := nullif(p_condition ->> 'id', '')::uuid;
  v_licence uuid := nullif(p_condition ->> 'licence_id', '')::uuid;
  v_obligation uuid := nullif(p_condition ->> 'obligation_id', '')::uuid;
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licences where id = v_licence and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_licence_conditions
                                      where id = v_id and organisation_id = p_org and licence_id = v_licence) then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
  if v_obligation is not null and not exists (select 1 from public.reg_obligations
                                              where id = v_obligation and organisation_id = p_org) then
    raise exception 'That obligation is not in this business.' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.reg_licence_conditions (organisation_id, licence_id, number, text, obligation_id, created_by)
    values (p_org, v_licence, nullif(btrim(coalesce(p_condition ->> 'number', '')), ''),
            btrim(coalesce(p_condition ->> 'text', '')), v_obligation, (select auth.uid()))
    returning id into v_id;
  else
    update public.reg_licence_conditions set
      number = nullif(btrim(coalesce(p_condition ->> 'number', '')), ''),
      text = btrim(coalesce(p_condition ->> 'text', '')),
      obligation_id = v_obligation,
      updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reg_licence_file_set(p_org uuid, p_licence uuid, p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licences where id = p_licence and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ ('^' || p_org || '/' || p_licence || '/[A-Za-z0-9._-]{1,120}$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'regulatory-licences' and o.name = p_path) then
    raise exception 'invalid_path' using errcode = 'P0001';
  end if;
  update public.reg_licences set file_path = p_path, updated_at = now() where id = p_licence;
  insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot, actor)
  values (p_org, p_licence, 'file_added', jsonb_build_object('file_path', p_path), (select auth.uid()));
end;
$function$;

CREATE OR REPLACE FUNCTION public.reg_licence_save(p_org uuid, p_licence jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid := nullif(p_licence ->> 'id', '')::uuid;
  v_location uuid := nullif(p_licence ->> 'location_id', '')::uuid;
  v_holder uuid := nullif(p_licence ->> 'holder_membership_id', '')::uuid;
  v_items uuid[] := coalesce(array(select jsonb_array_elements_text(p_licence -> 'item_ids')::uuid
                                   where jsonb_typeof(p_licence -> 'item_ids') = 'array'), '{}');
  r public.reg_licences%rowtype;
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_licences where id = v_id and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if v_location is not null and not exists (select 1 from public.locations where id = v_location and organisation_id = p_org) then
    raise exception 'That property is not in this business.' using errcode = '42501';
  end if;
  if v_holder is not null and not exists (select 1 from public.memberships where id = v_holder and organisation_id = p_org) then
    raise exception 'That person is not in this business.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_items) x where not exists (select 1 from public.reg_items i where i.id = x)) then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.reg_licences (organisation_id, type, created_by)
    values (p_org, p_licence ->> 'type', (select auth.uid()))
    returning id into v_id;
  end if;
  update public.reg_licences set
    location_id = v_location,
    type = p_licence ->> 'type',
    reference = nullif(btrim(coalesce(p_licence ->> 'reference', '')), ''),
    issuing_authority = nullif(btrim(coalesce(p_licence ->> 'issuing_authority', '')), ''),
    holder_membership_id = v_holder,
    holder_name = nullif(btrim(coalesce(p_licence ->> 'holder_name', '')), ''),
    granted_on = nullif(p_licence ->> 'granted_on', '')::date,
    expires_on = nullif(p_licence ->> 'expires_on', '')::date,
    next_date_on = nullif(p_licence ->> 'next_date_on', '')::date,
    next_date_kind = nullif(p_licence ->> 'next_date_kind', ''),
    status = coalesce(nullif(p_licence ->> 'status', ''), 'active'),
    item_ids = v_items,
    notes = nullif(btrim(coalesce(p_licence ->> 'notes', '')), ''),
    updated_at = now()
  where id = v_id
  returning * into r;
  insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot, actor)
  values (p_org, v_id, 'saved', to_jsonb(r) - 'organisation_id', (select auth.uid()));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.report_stock(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'stock') and private.has_permission(p_org, 'stock.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'reasons', '[]'::jsonb, 'top_waste', '[]'::jsonb);
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
    ),
    mv as (
      select m.location_id, m.item_id, m.kind, m.reason, m.stocktake_id,
             round(m.quantity_change * m.unit_cost_pence)::bigint as value
      from public.st_movements m
      where m.organisation_id = p_org and m.location_id in (select id from locs)
        and (m.occurred_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id,
             coalesce(sum(value) filter (where kind = 'delivery'), 0) as delivered,
             count(*) filter (where kind = 'delivery') as delivery_lines,
             coalesce(-sum(value) filter (where kind = 'waste'), 0) as wasted,
             count(*) filter (where kind = 'waste') as waste_records,
             coalesce(sum(value) filter (where kind = 'count'), 0) as variance,
             coalesce(sum(abs(value)) filter (where kind = 'count'), 0) as variance_abs
      from mv group by location_id
    ),
    takes as (
      select s.location_id, count(*) as stocktakes
      from public.st_stocktakes s
      where s.organisation_id = p_org and s.location_id in (select id from locs)
        and s.status in ('submitted', 'approved')
        and (s.submitted_at at time zone v_tz)::date between p_from and p_to
      group by s.location_id
    ),
    now_stock as (
      select i.location_id, sum(round(greatest(i.on_hand, 0) * i.unit_cost_pence))::bigint as stock_value,
             count(*) filter (where i.reorder_level is not null and i.on_hand <= i.reorder_level) as low_items,
             count(*) as items
      from public.st_items i
      where i.organisation_id = p_org and i.location_id in (select id from locs) and i.archived_at is null
      group by i.location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name,
                 'delivered_pence', coalesce(p.delivered, 0), 'delivery_lines', coalesce(p.delivery_lines, 0),
                 'waste_pence', coalesce(p.wasted, 0), 'waste_records', coalesce(p.waste_records, 0),
                 'stocktakes', coalesce(t.stocktakes, 0),
                 'variance_pence', coalesce(p.variance, 0), 'variance_abs_pence', coalesce(p.variance_abs, 0),
                 'stock_value_pence', coalesce(n.stock_value, 0), 'low_items', coalesce(n.low_items, 0),
                 'items', coalesce(n.items, 0))
               order by l.name)
        from locs l
        left join per_location p on p.location_id = l.id
        left join takes t on t.location_id = l.id
        left join now_stock n on n.location_id = l.id
        where n.items is not null or p.location_id is not null), '[]'::jsonb),
      'reasons', coalesce((
        select jsonb_agg(jsonb_build_object('reason', r.reason, 'value_pence', r.value, 'records', r.records)
               order by r.value desc)
        from (select reason, -sum(value) as value, count(*) as records from mv where kind = 'waste' group by reason) r),
        '[]'::jsonb),
      'top_waste', coalesce((
        select jsonb_agg(jsonb_build_object('item_id', w.item_id, 'name', i.name, 'location', l.name,
                                            'value_pence', w.value, 'records', w.records)
               order by w.value desc, i.name)
        from (select item_id, -sum(value) as value, count(*) as records from mv where kind = 'waste'
              group by item_id order by 2 desc limit 5) w
        join public.st_items i on i.id = w.item_id
        join public.locations l on l.id = i.location_id), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.st_item_costs(p_organisation_id uuid, p_location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(item_id uuid, unit_cost_pence integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select i.id, i.unit_cost_pence
  from public.st_items i
  where i.organisation_id = p_organisation_id
    and (p_location_id is null or i.location_id = p_location_id)
    and private.st_can(p_organisation_id, i.location_id, 'stock.manage');
$function$;

CREATE OR REPLACE FUNCTION public.st_stocktake_lines(p_organisation_id uuid, p_stocktake_id uuid)
 RETURNS TABLE(item_id uuid, expected numeric, counted numeric, difference numeric, value_pence bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.item_id, m.quantity_after - m.quantity_change, m.quantity_after, m.quantity_change,
         case when private.st_can(p_organisation_id, m.location_id, 'stock.manage')
              then round(m.quantity_change * m.unit_cost_pence)::bigint end
  from public.st_movements m
  where m.organisation_id = p_organisation_id and m.stocktake_id = p_stocktake_id and m.kind = 'count'
    and private.st_can_count(p_organisation_id, m.location_id);
$function$;

CREATE OR REPLACE FUNCTION public.takings_save(p_org uuid, p_location uuid, p_day date, p_stream text, p_net_pence bigint, p_covers integer, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'rota')
     or not private.has_permission(p_org, 'takings.manage') then
    raise exception 'You don''t have permission to enter takings.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'Choose one of your sites.' using errcode = 'P0001';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'You don''t work at this site.' using errcode = '42501';
  end if;
  if p_stream is null or p_stream not in ('food_drink', 'rooms', 'events', 'spa', 'other') then
    raise exception 'Choose the type of sales.' using errcode = 'P0001';
  end if;
  if p_day is null or p_day > v_today then
    raise exception 'Takings can only be entered for today or earlier.' using errcode = 'P0001';
  end if;
  if p_day < v_today - 731 then
    raise exception 'Takings can be entered for the last two years only.' using errcode = 'P0001';
  end if;
  if p_net_pence is not null and (p_net_pence < 0 or p_net_pence > 100000000000) then
    raise exception 'Enter sales of £0 or more.' using errcode = 'P0001';
  end if;
  if p_covers is not null and (p_covers < 0 or p_covers > 100000) then
    raise exception 'Enter covers between 0 and 100,000.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sales_records s
             where s.location_id = p_location and s.day = p_day and s.stream = p_stream
               and s.source <> 'manual') then
    raise exception 'A connected system has sent sales for this day, so they can''t be typed over.' using errcode = 'P0001';
  end if;

  if p_net_pence is null and p_covers is null then
    delete from public.sales_records s
    where s.location_id = p_location and s.day = p_day and s.stream = p_stream and s.source = 'manual';
    return;
  end if;

  insert into public.sales_records as s (organisation_id, location_id, day, stream, source, net_pence, covers, note, entered_by)
  values (p_org, p_location, p_day, p_stream, 'manual', p_net_pence, p_covers, v_note, (select auth.uid()))
  on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz)))
  do update set net_pence = excluded.net_pence, covers = excluded.covers, note = excluded.note,
                entered_by = excluded.entered_by, updated_at = now();
end;
$function$;

drop table public.mt_job_costs;
drop function public.my_property_limits(uuid);
drop function private.fnb_sees_refusals(uuid, uuid);
drop function private.reg_licence_place(uuid, uuid);
drop function private.rls_licence_locations();
drop function private.rls_maintenance_locations();
drop function private.rls_refusal_locations();
drop function private.rls_stock_locations();
drop function private.rls_whole_business_orgs();
drop function private.rls_whole_property_locations();

commit;
