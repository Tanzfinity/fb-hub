-- Showcase demo: sample data for Phase 6 (management intelligence). Fictional data only.
-- Recorded by the general manager through the same function the app uses:
--   * the business's start date moved back to its first demo record, so Reports
--     can show earlier periods and trends against them (6C);
--   * one Action Centre item taken by the general manager, one given to the
--     demo login and one snoozed until tomorrow morning with a reason (6A).
-- The Today screen (6B) needs no extra data.

create or replace function private.demo_phase6(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first timestamptz;
  v_used uuid[] := '{}';
  v_item record;
begin
  -- 1. Reports go back to the earliest record the demo holds.
  select least(
           (select min(s.starts_at) from public.shifts s where s.organisation_id = p_org),
           (select min(t.recorded_at) from public.fs_temperature_logs t where t.organisation_id = p_org),
           (select (min(r.run_date)::timestamp at time zone 'Europe/London') from public.checklist_runs r where r.organisation_id = p_org),
           (select min(i.reported_at) from public.incident_reports i where i.organisation_id = p_org))
    into v_first;
  if v_first is not null then
    update public.organisations
    set created_at = least(created_at, date_trunc('day', v_first))
    where id = p_org;
  end if;

  -- 2. Owners and snooze in the Action Centre, as the general manager.
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_users ->> 'gm', 'role', 'authenticated')::text, true);
  for v_item in
    select x.kind, x.ref_id, x.step from (
      select i.kind, i.ref_id, 'take' as step, 1 as pref
      from public.action_centre(p_org) i where i.kind in ('incident_open', 'temperature_missing', 'checklist_overdue')
      union all
      select i.kind, i.ref_id, 'assign', 2
      from public.action_centre(p_org) i where i.kind in ('task_overdue', 'corrective_action', 'sop_review')
      union all
      select i.kind, i.ref_id, 'snooze', 3
      from public.action_centre(p_org) i where i.kind in ('cleaning_missed', 'open_shift_soon', 'checklist_countersign')
    ) x
    order by x.pref
  loop
    continue when v_item.ref_id = any (v_used);
    if v_item.step = 'take' and not exists (
         select 1 from public.action_item_states st where st.organisation_id = p_org and st.owner_id is not null
           and st.owner_id = (p_users ->> 'gm')::uuid) then
      perform public.set_action_item(p_org, v_item.kind, v_item.ref_id, 'take');
      v_used := v_used || v_item.ref_id;
    elsif v_item.step = 'assign' and p_users ? 'login' and not exists (
         select 1 from public.action_item_states st where st.organisation_id = p_org
           and st.owner_id = (p_users ->> 'login')::uuid) then
      perform public.set_action_item(p_org, v_item.kind, v_item.ref_id, 'assign', (p_users ->> 'login')::uuid);
      v_used := v_used || v_item.ref_id;
    elsif v_item.step = 'snooze' and not exists (
         select 1 from public.action_item_states st where st.organisation_id = p_org and st.snoozed_until is not null) then
      perform public.set_action_item(p_org, v_item.kind, v_item.ref_id, 'snooze', null,
        ((p_today + 1)::timestamp + interval '8 hours') at time zone 'Europe/London',
        'Picking this up with the morning team.');
      v_used := v_used || v_item.ref_id;
    end if;
  end loop;
end;
$$;

revoke all on function private.demo_phase6(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_phase6' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_new_features(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_new_features(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_new_features(v_org, v_a, v_b, v_users, v_today);

  -- 16. Phase 6: report history, Action Centre owners and snooze (04/12/2026).
  perform private.demo_phase6(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
