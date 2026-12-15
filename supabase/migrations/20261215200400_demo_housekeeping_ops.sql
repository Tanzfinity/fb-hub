-- Oakmere showcase demo: housekeeping faults and lost property (step 34 of the builder, 15/12/2026).
--
-- private.demo_housekeeping_ops(p_org, p_a, p_users) adds, after the room board (step 26):
--  * one fault sent to Maintenance by the housekeeping supervisor yesterday afternoon, with the
--    room taken out of order until the job is fixed (so the Action Centre shows "Room out of order
--    for over a day" and the report shows the row), and the rooms already out of use dated by
--    their history;
--  * three lost property items logged by room attendants: one held from yesterday, one claimed
--    and waiting for collection, and one from the lobby past its keeping date (90 days), which
--    the Action Centre shows to managers.
-- Everything goes through the hk_* functions, acting as the person who would do it; the step then
-- dates each change at the time it happened in the story. No owner names or contact details are
-- stored (lost property owner details are personal data; the demo needs none).
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo housekeeping ops step skipped: ...") and the rest of the rebuild carries on. Nothing here
-- rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_housekeeping_ops(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now constant timestamptz := now();   -- what the hk_* functions stamp on every change
  v_login text := p_users ->> 'login';
  v_hk text;    -- Head Housekeeper: lost property outcomes
  v_hks text;   -- Housekeeping Supervisor: reports the fault
  v_ra text;    -- a room attendant: logs found items
  v_today date := private.org_today(p_org);
  v_fault_at timestamptz := ((v_today - 1) + time '16:40') at time zone 'Europe/London';
  v_room uuid;
  v_job uuid;
  v_item uuid;
  v_found timestamptz;
begin
  if v_login is null then
    return;
  end if;
  v_hk := coalesce(p_users ->> 'hk', v_login);
  v_hks := coalesce(p_users ->> 'hks', v_login);

  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'maintenance') on conflict do nothing;

  select m.user_id::text into v_ra
  from public.memberships m
  join auth.users u on u.id = m.user_id
  join public.employee_assignments ea on ea.membership_id = m.id and ea.is_primary and ea.location_id = p_a
  join public.departments dp on dp.id = ea.department_id and dp.kind = 'housekeeping'
  where m.organisation_id = p_org and m.status = 'active' and ea.job_title = 'Room Attendant'
  order by u.email
  limit 1;
  v_ra := coalesce(v_ra, v_login);

  -- 1. A fault in room 205 (ready, nobody booked), reported yesterday afternoon.
  select id into v_room from public.hk_rooms
  where organisation_id = p_org and location_id = p_a and number = '205' and archived_at is null;
  if v_room is null then
    raise exception 'demo housekeeping ops step: room 205 not found';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_hks, 'role', 'authenticated')::text, true);
  v_job := public.hk_report_fault(p_org, v_room, 'Bathroom extractor fan not working',
    'Fan makes a grinding noise and then stops. Mirror steams up within minutes.', 'high', true, null);
  update public.hk_room_events set at = v_fault_at where room_id = v_room and at = v_now;
  update public.mt_jobs set reported_at = v_fault_at, updated_at = v_fault_at where id = v_job;
  update public.hk_room_status set service_since = v_fault_at where room_id = v_room;

  -- The rooms taken out of use in step 26 are dated by their history there; their "out of use
  -- since" time (added 15/12/2026) follows the same dated event.
  update public.hk_room_status s
  set service_since = e.at
  from (select distinct on (ev.room_id) ev.room_id, ev.at
        from public.hk_room_events ev
        where ev.organisation_id = p_org and ev.kind = 'service'
        order by ev.room_id, ev.at desc, ev.id) e
  where s.room_id = e.room_id and s.organisation_id = p_org and s.service <> 'in_service';

  -- 2. Lost property, logged by a room attendant.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ra, 'role', 'authenticated')::text, true);
  select id into v_room from public.hk_rooms
  where organisation_id = p_org and location_id = p_a and number = '105' and archived_at is null;
  v_found := ((v_today - 1) + time '10:15') at time zone 'Europe/London';
  v_item := public.hk_log_lost_item(p_org, p_a, v_room, 'Black umbrella with a wooden handle', 'other',
    'Housekeeping office, shelf 2', v_found, null);
  update public.hk_lost_items set created_at = v_found where id = v_item;

  select id into v_room from public.hk_rooms
  where organisation_id = p_org and location_id = p_a and number = '202' and archived_at is null;
  v_found := ((v_today - 3) + time '11:05') at time zone 'Europe/London';
  v_item := public.hk_log_lost_item(p_org, p_a, v_room, 'Silver bracelet with a heart charm', 'jewellery',
    'Reception safe', v_found, null);
  update public.hk_lost_items set created_at = v_found where id = v_item;
  perform set_config('request.jwt.claims', json_build_object('sub', v_hk, 'role', 'authenticated')::text, true);
  perform public.hk_set_lost_status(p_org, v_item, 'claimed', 'Guest phoned; collecting at the weekend');

  perform set_config('request.jwt.claims', json_build_object('sub', v_ra, 'role', 'authenticated')::text, true);
  v_found := ((v_today - 100) + time '14:20') at time zone 'Europe/London';
  v_item := public.hk_log_lost_item(p_org, p_a, null, 'USB-C phone charger and cable', 'electronics',
    'Reception, lost property box', v_found, null);
  update public.hk_lost_items set created_at = v_found where id = v_item;

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$$;
revoke all on function private.demo_housekeeping_ops(uuid, uuid, jsonb) from public, anon, authenticated;

-- Step 34 of the builder, before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo housekeeping ops step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 34. Housekeeping faults and lost property (15/12/2026). If it fails, the step is skipped\n'
    || E'  -- with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_housekeeping_ops(v_org, v_a, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo housekeeping ops step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
