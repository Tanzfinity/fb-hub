-- Taventra Hub · Rota templates: save a week in one go
--
-- The app saved the template and then its shifts as two requests. When the shifts were refused
-- (for example a department manager's week that also shows a published property-wide shift), an
-- empty template was left behind. This function does both in one transaction.
-- SECURITY INVOKER: the same row-level security and column grants decide what the person may copy
-- and save. The direct inserts stay allowed, so the app already live keeps working.

create or replace function public.save_rota_template(p_org uuid, p_location uuid, p_week date, p_name text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from constant timestamptz := p_week::timestamp at time zone 'Europe/London';
  v_to constant timestamptz := (p_week + 7)::timestamp at time zone 'Europe/London';
  v_template uuid;
  v_n int;
begin
  -- Nothing to save: no template is made, and the app says so.
  if not exists (
    select 1 from public.shifts s
    where s.organisation_id = p_org and s.location_id = p_location and s.starts_at >= v_from and s.starts_at < v_to
  ) then
    return 0;
  end if;
  insert into public.rota_templates (organisation_id, location_id, name)
  values (p_org, p_location, p_name)
  returning id into v_template;
  -- Weekdays and clock times as they read in London, so a week with a clock change stays right.
  insert into public.rota_template_shifts (organisation_id, template_id, weekday, start_time, end_time, break_minutes,
                                           break_start, membership_id, department_id, role_label, notes, is_training)
  select p_org, v_template, extract(isodow from s.starts_at at time zone 'Europe/London')::smallint,
         date_trunc('minute', s.starts_at at time zone 'Europe/London')::time,
         date_trunc('minute', s.ends_at at time zone 'Europe/London')::time,
         s.break_minutes, s.break_start, s.membership_id, s.department_id, s.role_label, s.notes, s.is_training
  from public.shifts s
  where s.organisation_id = p_org and s.location_id = p_location and s.starts_at >= v_from and s.starts_at < v_to;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.save_rota_template(uuid, uuid, date, text) is
  'Saves the week starting p_week at a property as a rota template; returns how many shifts were copied (0: nothing saved). All or nothing, as the caller.';
revoke all on function public.save_rota_template(uuid, uuid, date, text) from public, anon;
grant execute on function public.save_rota_template(uuid, uuid, date, text) to authenticated;
