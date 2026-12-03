-- Gaps G4 · Downloads of the rota, timesheets and payroll go in the audit log
--
-- The export routes call public.log_export() once the file has been built. It
-- records who downloaded what, for which week or period and property, and how
-- many rows, as an 'event' row in public.audit_logs. It never records the
-- file's contents (names, hours or pay). The caller must hold the same
-- permission the download needs, so nobody can write events for others.

create or replace function public.log_export(p_org uuid, p_kind text, p_detail jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed boolean;
  v_detail jsonb := jsonb_build_object('kind', p_kind);
  v_location uuid;
  k text;
  v text;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_allowed := case p_kind
    when 'rota' then private.module_member(p_org, 'rota')
      and private.has_permission(p_org, 'rota.manage')
    when 'timesheets' then private.module_member(p_org, 'time_attendance')
      and private.has_permission(p_org, 'time.manage')
    when 'payroll' then private.module_member(p_org, 'time_attendance')
      and private.hr_can(p_org, 'pay.manage')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- Only known, checked keys are kept.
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
$$;

revoke all on function public.log_export(uuid, text, jsonb) from public, anon;
grant execute on function public.log_export(uuid, text, jsonb) to authenticated;

comment on function public.log_export(uuid, text, jsonb) is
  'Records a rota, timesheet or payroll download in the audit log (who, what, which week or period, how many rows; never the contents).';
