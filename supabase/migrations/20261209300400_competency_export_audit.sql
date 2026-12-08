-- Taventra Hub · Exports: the competency compliance CSV is recorded too (09/12/2026).
--
-- log_export(org, 'competency', detail) records a download of the qualification compliance
-- matrix (Workforce → Compliance): who, when, format and row count, never the contents. Allowed
-- for people with staff.view while the Staff module is on; the rows in the file are still only
-- the people RLS lets them see. Started from the latest definition
-- (20261206100500_log_export_version_two_step.sql), copied exactly; the only change is the
-- 'competency' line in the permission check. Grants are unchanged (create or replace keeps them).
-- Tests: supabase/tests/competency_compliance_test.sql (C12), export_audit_test.sql.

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
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  for k in select jsonb_object_keys(coalesce(p_detail, '{}'::jsonb)) loop
    v := p_detail ->> k;
    if k in ('week', 'from', 'to') and v ~ '^\d{4}-\d{2}-\d{2}$' then
      v_detail := v_detail || jsonb_build_object(k, v);
    elsif k = 'format' and v in ('csv', 'xlsx') then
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
