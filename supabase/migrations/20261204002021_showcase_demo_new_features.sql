-- Showcase demo: sample data for the 04/12/2026 gaps work (G1–G6 and follow-ups).
-- Fictional data only. Recorded by the general manager through the same
-- functions the app uses:
--   * statutory sick leave for the next two days, with that person's shifts
--     left open for someone else to cover;
--   * part-day leave (a three-hour appointment) next to a shift that stays;
--   * a TOIL day the manager entered as pending, waiting for approval;
--   * rota and timesheet downloads in the audit log (G4), so the Workforce
--     reports "Downloads" card has entries.

create or replace function private.demo_new_features(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mon date := p_today - (extract(isodow from p_today)::int - 1);
  v_taken uuid[];
  v_m uuid;
  v_day date;
  v_type uuid;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_users ->> 'gm', 'role', 'authenticated')::text, true);

  -- People who already have leave, and the general manager, are left alone.
  select array_agg(distinct membership_id) into v_taken
  from public.leave_requests where organisation_id = p_org;
  v_taken := coalesce(v_taken, '{}') || array(
    select m.id from public.memberships m
    where m.organisation_id = p_org and m.user_id = (p_users ->> 'gm')::uuid);

  -- 1. Sick leave tomorrow and the day after; their shifts become open shifts.
  select id into v_type from public.leave_types where organisation_id = p_org and system_key = 'sick';
  select s.membership_id into v_m
  from public.shifts s
  where s.organisation_id = p_org and s.location_id = p_a and s.membership_id is not null
    and s.membership_id <> all (v_taken)
    and (s.starts_at at time zone 'Europe/London')::date = p_today + 1
  order by s.starts_at, s.membership_id limit 1;
  if v_m is not null and v_type is not null then
    perform public.record_leave_with_shifts(p_org, v_m, v_type, p_today + 1, p_today + 2, null,
      'Phoned in unwell – fit note to follow if longer than seven days', null, null, null, false, 'vacate');
    v_taken := v_taken || v_m;
  end if;

  -- 2. Part-day leave: a three-hour appointment; the shift that day stays.
  select id into v_type from public.leave_types where organisation_id = p_org and system_key = 'holiday';
  select s.membership_id, (s.starts_at at time zone 'Europe/London')::date into v_m, v_day
  from public.shifts s
  where s.organisation_id = p_org and s.location_id = p_a and s.membership_id is not null
    and s.membership_id <> all (v_taken)
    and (s.starts_at at time zone 'Europe/London')::date between p_today + 2 and p_today + 6
    and (s.starts_at at time zone 'Europe/London')::time >= '14:00'
  order by s.starts_at, s.membership_id limit 1;
  if v_m is not null and v_type is not null then
    perform public.record_leave_with_shifts(p_org, v_m, v_type, v_day, v_day, 3,
      'Dentist appointment in the morning', '09:00', '12:00', null, false, 'keep');
    v_taken := v_taken || v_m;
  end if;

  -- 3. A TOIL day the manager entered as pending (approve it from Leave).
  select id into v_type from public.leave_types where organisation_id = p_org and system_key = 'toil';
  select s.membership_id, (s.starts_at at time zone 'Europe/London')::date into v_m, v_day
  from public.shifts s
  where s.organisation_id = p_org and s.location_id = p_b and s.membership_id is not null
    and s.membership_id <> all (v_taken)
    and (s.starts_at at time zone 'Europe/London')::date between v_mon + 8 and v_mon + 12
  order by s.starts_at, s.membership_id limit 1;
  if v_m is not null and v_type is not null then
    perform public.record_leave_with_shifts(p_org, v_m, v_type, v_day, v_day, null,
      'Lieu day for covering the wine tasting evening', null, null, null, true, 'keep');
  end if;

  -- 4. Downloads in the audit log (who, what, which week; never the contents).
  perform public.log_export(p_org, 'rota', jsonb_build_object(
    'week', to_char(v_mon, 'YYYY-MM-DD'), 'location_id', p_a, 'format', 'xlsx', 'rows', 214));
  perform public.log_export(p_org, 'rota', jsonb_build_object(
    'week', to_char(v_mon + 7, 'YYYY-MM-DD'), 'location_id', p_b, 'format', 'csv', 'rows', 58));
  perform public.log_export(p_org, 'timesheets', jsonb_build_object(
    'from', to_char(v_mon - 14, 'YYYY-MM-DD'), 'to', to_char(v_mon - 1, 'YYYY-MM-DD'),
    'location_id', p_a, 'format', 'xlsx', 'rows', 402));
end;
$$;

revoke all on function private.demo_new_features(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_new_features' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_rota_planning(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_rota_planning(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_rota_planning(v_org, v_a, v_b, v_users, v_today);

  -- 15. Sick, part-day and pending leave, and download records (04/12/2026 gaps work).
  perform private.demo_new_features(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
