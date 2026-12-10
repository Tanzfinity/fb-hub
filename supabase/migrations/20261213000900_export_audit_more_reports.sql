-- Taventra Hub · Reports stage 2: downloads of seven more reports are recorded (10/12/2026).
--
-- log_export(org, kind, detail) accepts seven more kinds, each with the rule of the page it serves:
--   maintenance   : Maintenance module on and maintenance.manage
--   audits        : Audits module on and audits.manage
--   housekeeping  : Housekeeping module on and housekeeping.manage
--   events        : Events module on and events.manage
--   stock         : Stock module on and stock.manage
--   leave         : Rota module on and rota.manage (the absence report's rule)
--   labour_budget : Rota module on and rota.manage (rota budgets are readable with rota.manage)
-- Started from the latest definition (20261213000700_export_audit_pdf_reports.sql), copied exactly;
-- the only change is those branches. Grants are unchanged (create or replace keeps them).
-- Tests: supabase/tests/export_audit_test.sql (E11-E13).

create or replace function public.log_export(p_org uuid, p_kind text, p_detail jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
