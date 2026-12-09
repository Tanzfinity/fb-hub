-- Oakmere showcase demo: housekeeping and rooms (step 26 of the builder, 10/12/2026).
--
-- private.demo_housekeeping(p_org, p_a, p_users) gives Oakmere House a room board for today.
-- The housekeeping module is switched on like every other module the demo uses: the builder's
-- step 2 switches on every available module, and for a demo business the module trigger adds the
-- trial grant (nothing is written to subscription_entitlements here); this step repeats the
-- switch-on (on conflict do nothing) as the maintenance step does. The demo Owner already holds
-- every housekeeping permission through private.demo_owner_all_permissions (20261206120000).
--
-- Everything goes through the hk_* functions, acting as the person who would do it, so the
-- module's rules hold (room status changed only by the functions, every change in the append-only
-- history, no open checklist run without its pointer):
--  * four room types (Classic Double, Superior King, Junior Suite, Family Room) with standard
--    cleaning times, and 40 rooms on four floors (Head Housekeeper);
--  * yesterday: every room in use cleaned by a room attendant and inspected by the housekeeping
--    supervisor, guests checked in; two rooms out of order and one out of service with reasons;
--  * today: departures, rooms assigned by floor to five room attendants, early arrivals given a
--    higher priority, cleans finished, in progress and not started, rooms awaiting inspection,
--    rooms inspected and ready, and one room sent back with a note.
-- The functions stamp every change with the build time; the step then dates each change at the
-- time it happened in the story (yesterday from 09:30 London time, guests in from 15:00, this
-- morning's work up to 11:30, or up to the build time when it is earlier), as other builder steps
-- do for their records, and sets the rooms' "last cleaned / inspected / updated" times from that history. No guest
-- details are stored anywhere (the module keeps none). No checklist is linked to the room types,
-- so no checklist runs are opened.
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo housekeeping step skipped: ...") and the rest of the rebuild carries on. Nothing here
-- rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_housekeeping(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now constant timestamptz := now();   -- what the hk_* functions stamp on every change
  v_login text := p_users ->> 'login';
  v_hk text;    -- Head Housekeeper: set-up, occupancy and service
  v_hks text;   -- Housekeeping Supervisor: assignments, priorities and inspections
  v_ra_users uuid[];
  v_ra_mems uuid[];
  v_type jsonb := '{}';
  v_id uuid;
  v_room uuid;
  v_ra int;
  v_user text;
  v_today date := private.org_today(p_org);
  -- The story's clock (Europe/London): yesterday's cleans from 09:30, check-ins from 15:00, and
  -- this morning's work up to 11:30 (or up to now when the demo is rebuilt before then).
  v_y timestamptz := ((v_today - 1) + time '09:30') at time zone 'Europe/London';
  v_in timestamptz := ((v_today - 1) + time '15:00') at time zone 'Europe/London';
  v_at timestamptz := least(now(), (v_today + time '11:30') at time zone 'Europe/London');
  v_t timestamptz;
  d record;
begin
  if v_login is null then
    return;
  end if;
  v_hk := coalesce(p_users ->> 'hk', v_login);
  v_hks := coalesce(p_users ->> 'hks', v_login);

  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'housekeeping') on conflict do nothing;

  -- The room attendants still with the business, in a stable order.
  select array_agg(m.user_id order by u.email), array_agg(m.id order by u.email)
  into v_ra_users, v_ra_mems
  from public.memberships m
  join auth.users u on u.id = m.user_id
  join public.employee_assignments ea on ea.membership_id = m.id and ea.is_primary and ea.location_id = p_a
  join public.departments dp on dp.id = ea.department_id and dp.kind = 'housekeeping'
  where m.organisation_id = p_org and m.status = 'active' and ea.job_title = 'Room Attendant';
  if coalesce(cardinality(v_ra_users), 0) = 0 then
    raise exception 'demo housekeeping step: no room attendants found';
  end if;

  -- 1. Room types and rooms (Head Housekeeper), added two months ago.
  perform set_config('request.jwt.claims', json_build_object('sub', v_hk, 'role', 'authenticated')::text, true);
  for d in select * from (values
      ('CD', 'Classic Double', 30), ('SK', 'Superior King', 35),
      ('JS', 'Junior Suite', 50), ('FR', 'Family Room', 45)) x(code, name, minutes)
  loop
    v_id := public.hk_save_room_type(p_org, null, p_a, d.name, null, null, d.minutes);
    v_type := v_type || jsonb_build_object(d.code, v_id);
  end loop;
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'FR')::uuid,
    array['G01', 'G02', 'G03', 'G04', 'G05', 'G06'], 'Ground floor', 'Garden wing', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'CD')::uuid,
    array['101', '102', '103', '104', '105', '106', '107', '108', '109', '110'], 'First floor', 'Main house', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'SK')::uuid, array['111', '112'], 'First floor', 'Main house', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'CD')::uuid,
    array['201', '202', '203', '204', '205', '206', '207', '208'], 'Second floor', 'Main house', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'SK')::uuid, array['209', '210', '211', '212'],
    'Second floor', 'Main house', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'SK')::uuid,
    array['301', '302', '303', '304', '305', '306'], 'Third floor', 'Main house', null);
  perform public.hk_add_rooms(p_org, p_a, (v_type ->> 'JS')::uuid, array['307', '308', '309', '310'],
    'Third floor', 'Main house', null);
  update public.hk_room_types set created_at = v_now - interval '60 days', updated_at = v_now - interval '60 days'
  where organisation_id = p_org and location_id = p_a;
  update public.hk_rooms set created_at = v_now - interval '60 days', updated_at = v_now - interval '60 days'
  where organisation_id = p_org and location_id = p_a;
  update public.hk_room_events set at = v_now - interval '60 days'
  where organisation_id = p_org and kind = 'created' and at = v_now;

  -- 2. Each room's story. kind: stay (in-house guest), due_out, dirty / cleaning / clean /
  --    sent_back (departed today), ready (departed, cleaned and inspected for an arrival),
  --    arr_dirty / arr_cleaning (arrival today, not ready yet), vacant (ready, nobody booked),
  --    ooo / oos (out of order / out of service). ra: room attendant (by floor) for today.
  for d in select x.*, (row_number() over ())::int as i from (values
      ('G01', 'stay', 1, 0, null), ('G02', 'ready', 1, 1, null),
      ('G03', 'arr_dirty', 1, 3, 'Early check-in requested for 11:00; cot needed'),
      ('G04', 'dirty', 1, 0, null), ('G05', 'stay', 1, 0, null),
      ('G06', 'ooo', 0, 0, 'Shower tray cracked; replacement booked with the plumber'),
      ('101', 'stay', 2, 0, null), ('102', 'dirty', 2, 0, null), ('103', 'cleaning', 2, 0, null),
      ('104', 'clean', 2, 0, null), ('105', 'due_out', 2, 0, null), ('106', 'stay', 2, 0, null),
      ('107', 'sent_back', 3, 0, 'Hair in the shower and the bathroom bin not emptied'),
      ('108', 'ready', 3, 0, null), ('109', 'dirty', 3, 0, null), ('110', 'stay', 3, 0, null),
      ('111', 'due_out', 3, 0, null), ('112', 'clean', 3, 0, null),
      ('201', 'stay', 4, 0, null), ('202', 'arr_cleaning', 4, 2, 'Early check-in requested for 12:00'),
      ('203', 'dirty', 4, 0, null), ('204', 'clean', 4, 0, null), ('205', 'vacant', 4, 0, null),
      ('206', 'stay', 4, 0, null), ('207', 'due_out', 4, 0, null), ('208', 'dirty', 4, 0, null),
      ('209', 'stay', 4, 0, null), ('210', 'cleaning', 4, 0, null),
      ('211', 'oos', 0, 0, 'Held back for redecoration this week'), ('212', 'dirty', 4, 0, null),
      ('301', 'stay', 5, 0, null), ('302', 'arr_dirty', 5, 3, 'Early check-in requested for 11:30'),
      ('303', 'cleaning', 5, 0, null), ('304', 'due_out', 5, 0, null), ('305', 'clean', 5, 0, null),
      ('306', 'ready', 5, 0, null), ('307', 'stay', 5, 0, null), ('308', 'due_out', 5, 1, null),
      ('309', 'ooo', 0, 0, 'Leak from the bathroom ceiling; plumber booked'), ('310', 'vacant', 5, 0, null)
    ) x(number, kind, ra, prio, note)
  loop
    select id into v_room from public.hk_rooms
    where organisation_id = p_org and location_id = p_a and number = d.number and archived_at is null;
    v_ra := 1 + ((greatest(d.ra, 1) - 1) % cardinality(v_ra_users));

    -- Out of order / out of service (Head Housekeeper), days ago.
    if d.kind in ('ooo', 'oos') then
      perform set_config('request.jwt.claims', json_build_object('sub', v_hk, 'role', 'authenticated')::text, true);
      perform public.hk_set_service(p_org, v_room, case d.kind when 'ooo' then 'out_of_order' else 'out_of_service' end, d.note);
      update public.hk_room_events set at = v_at - make_interval(days => case d.number when '309' then 5 when 'G06' then 2 else 1 end)
      where room_id = v_room and at = v_now;
      continue;
    end if;

    -- Yesterday: cleaned by a room attendant, inspected by the supervisor.
    v_user := v_ra_users[1 + (d.i % cardinality(v_ra_users))]::text;
    v_t := v_y + make_interval(mins => d.i * 4);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    perform public.hk_start_clean(p_org, v_room, null);
    update public.hk_room_events set at = v_t where room_id = v_room and at = v_now;
    perform public.hk_finish_clean(p_org, v_room, null);
    update public.hk_room_events set at = v_t + interval '32 minutes' where room_id = v_room and at = v_now;
    perform set_config('request.jwt.claims', json_build_object('sub', v_hks, 'role', 'authenticated')::text, true);
    perform public.hk_inspect(p_org, v_room, true, null, null);
    update public.hk_room_events set at = v_t + interval '50 minutes' where room_id = v_room and at = v_now;
    if d.kind = 'vacant' then
      continue;
    end if;

    -- Yesterday afternoon: guests checked in (Head Housekeeper keeps occupancy in v0).
    perform set_config('request.jwt.claims', json_build_object('sub', v_hk, 'role', 'authenticated')::text, true);
    perform public.hk_set_occupancy(p_org, v_room, 'occupied');
    update public.hk_room_events set at = v_in + make_interval(mins => d.i * 3)
    where room_id = v_room and at = v_now;
    if d.kind = 'stay' then
      continue;
    end if;
    if d.kind = 'due_out' then
      perform public.hk_set_occupancy(p_org, v_room, 'due_out');
      update public.hk_room_events set at = v_at - interval '4 hours' + make_interval(mins => d.i)
      where room_id = v_room and at = v_now;
    else
      -- Departed this morning (the room becomes dirty).
      perform public.hk_set_occupancy(p_org, v_room, 'departed');
      update public.hk_room_events set at = v_at - interval '4 hours' + make_interval(mins => d.i)
      where room_id = v_room and at = v_now;
      if d.kind in ('ready', 'arr_dirty', 'arr_cleaning') then
        perform public.hk_set_occupancy(p_org, v_room, 'arriving');
        update public.hk_room_events set at = v_at - interval '3 hours 30 minutes' + make_interval(mins => d.i)
        where room_id = v_room and at = v_now;
      end if;
    end if;

    -- Today: the supervisor assigns the room and raises early arrivals.
    perform set_config('request.jwt.claims', json_build_object('sub', v_hks, 'role', 'authenticated')::text, true);
    perform public.hk_assign(p_org, array[v_room], v_ra_mems[v_ra]);
    update public.hk_room_events set at = v_at - interval '3 hours' + make_interval(secs => d.i * 20)
    where room_id = v_room and at = v_now;
    if d.prio > 0 then
      perform public.hk_set_priority(p_org, array[v_room], d.prio);
      update public.hk_room_events set at = v_at - interval '2 hours 55 minutes' + make_interval(secs => d.i * 20)
      where room_id = v_room and at = v_now;
    end if;
    if d.kind in ('due_out', 'dirty', 'arr_dirty') then
      continue;
    end if;

    -- The assigned attendant cleans it.
    v_t := v_at - case when d.kind in ('ready', 'sent_back') then interval '150 minutes'
                        when d.kind = 'clean' then interval '85 minutes'
                        else interval '25 minutes' end + make_interval(mins => (d.i % 5));
    perform set_config('request.jwt.claims', json_build_object('sub', v_ra_users[v_ra], 'role', 'authenticated')::text, true);
    perform public.hk_start_clean(p_org, v_room, null);
    update public.hk_room_events set at = v_t where room_id = v_room and at = v_now;
    if d.kind in ('cleaning', 'arr_cleaning') then
      continue;
    end if;
    perform public.hk_finish_clean(p_org, v_room, null);
    update public.hk_room_events set at = v_t + interval '33 minutes' where room_id = v_room and at = v_now;
    if d.kind = 'clean' then
      continue;
    end if;

    -- The supervisor inspects: passed, or sent back with a note.
    perform set_config('request.jwt.claims', json_build_object('sub', v_hks, 'role', 'authenticated')::text, true);
    perform public.hk_inspect(p_org, v_room, d.kind <> 'sent_back', d.note, null);
    update public.hk_room_events set at = v_t + interval '55 minutes' where room_id = v_room and at = v_now;
  end loop;

  -- 3. The rooms' "last cleaned / inspected / updated" times follow the dated history.
  update public.hk_room_status s
  set last_cleaned_at = e.cleaned, last_inspected_at = e.inspected, updated_at = e.latest
  from (select ev.room_id,
               max(ev.at) filter (where ev.kind = 'clean_finished') as cleaned,
               max(ev.at) filter (where ev.kind = 'inspected') as inspected,
               max(ev.at) as latest
        from public.hk_room_events ev
        where ev.organisation_id = p_org
        group by ev.room_id) e
  where s.room_id = e.room_id and s.organisation_id = p_org;

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$$;
revoke all on function private.demo_housekeeping(uuid, uuid, jsonb) from public, anon, authenticated;

-- Step 26 of the builder, after the competency step (25) and before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
  v_new text := E'  -- 26. Housekeeping and rooms (10/12/2026). If it fails, the step is skipped with a warning\n'
    || E'  -- and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_housekeeping(v_org, v_a, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo housekeeping step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_old;
begin
  if position('demo housekeeping step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
