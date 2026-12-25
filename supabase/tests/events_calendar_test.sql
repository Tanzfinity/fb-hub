-- Taventra Hub · Events calendar tests: how long a provisional booking is held, who may set it,
-- what clears it, and the reminder when it runs out. A hold never releases a room by itself.
-- Self-rolling-back. success → "EVENTS CALENDAR TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; uv: supervisor at site 1; us: team member at
  -- site 1; us2: team member at site 2 only; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mv uuid; ms uuid; ms2 uuid;
  hall uuid; garden uuid; far uuid; ev1 uuid; ev2 uuid; ev3 uuid; past uuid; t1 uuid; t2 uuid;
  n int; ok boolean; npass int := 0; v int; rep jsonb; snap jsonb;
  d0 timestamptz := date_trunc('day', now()) + interval '5 days 18 hours';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s2 text := json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uv, us, us2, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('EV Org A', 'ev-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('EV Org B', 'ev-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (uv, 'supervisor'), (us, 'team_member'), (us2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ms2 from public.memberships where organisation_id = org_a and user_id = us2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, mv, loc), (org_a, ms, loc), (org_a, ms2, loc2);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'events' from unnest(array[org_a, org_b]) o on conflict do nothing;

  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  hall := public.ev_save_space(org_a, null, loc, 'Great Hall', 120, 200, null);
  ev1 := public.ev_save_event(org_a, null, loc, hall, 'Held party', 'party', d0, d0 + interval '5 hours', 60,
    null, null, null, null, '{}'::jsonb);

  -- C1 Only a provisional booking can be held
  ok := false;
  begin perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 1);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C1 enquiry held'; end if;
  perform public.ev_set_status(org_a, ev1, 'provisional', null);
  npass := npass + 1;

  -- C2 A manager sets, changes and clears the hold
  perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 2);
  if (select hold_until from public.ev_events where id = ev1) is distinct from private.org_today(org_a) + 2 then
    reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C2 hold not saved'; end if;
  perform public.ev_set_hold(org_a, ev1, null);
  if (select hold_until from public.ev_events where id = ev1) is not null then
    reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C2 hold not cleared'; end if;
  npass := npass + 1;

  -- C3 Not in the past, and not after the event
  ok := false;
  begin perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) - 1);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C3 past hold'; end if;
  ok := false;
  begin perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 9);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS CALENDAR TEST FAILED: C3 hold after the event'; end if;
  npass := npass + 1;

  -- C4 Team members, people at another property, other businesses and visitors cannot hold
  for n in 1..3 loop
    perform set_config('request.jwt.claims', (array[c_s, c_s2, c_b])[n], true);
    set local role authenticated;
    ok := false;
    begin perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 1);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'EVENTS CALENDAR TEST FAILED: C4 person % set a hold', n; end if;
  end loop;
  if has_function_privilege('anon', 'public.ev_set_hold(uuid,uuid,date)', 'execute') then
    raise exception 'EVENTS CALENDAR TEST FAILED: C4 anon may run it'; end if;
  npass := npass + 1;

  -- C5 No reminder before the day; one on the day; more urgent after it, and still provisional
  update public.ev_events set hold_until = private.org_today(org_a) + 1 where id = ev1;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org_a) a where a.kind = 'event_hold_due';
  reset role;
  if n <> 0 then raise exception 'EVENTS CALENDAR TEST FAILED: C5 too early'; end if;
  update public.ev_events set hold_until = private.org_today(org_a) where id = ev1;
  set local role authenticated;
  select max(a.severity), count(*) into v, n from public.action_centre(org_a) a where a.kind = 'event_hold_due' and a.ref_id = ev1;
  reset role;
  if n <> 1 or v <> 3 then raise exception 'EVENTS CALENDAR TEST FAILED: C5 on the day (% %)', n, v; end if;
  -- The whole day counts: due at 23:59 London time, so it is not late before then.
  set local role authenticated;
  perform 1 from public.action_centre(org_a) a where a.kind = 'event_hold_due' and a.ref_id = ev1
    and a.due_at = (private.org_today(org_a) + time '23:59') at time zone 'Europe/London';
  ok := found;
  reset role;
  if not ok then raise exception 'EVENTS CALENDAR TEST FAILED: C5 late during the day'; end if;
  update public.ev_events set hold_until = private.org_today(org_a) - 1 where id = ev1;
  set local role authenticated;
  select max(a.severity), count(*) into v, n from public.action_centre(org_a) a where a.kind = 'event_hold_due' and a.ref_id = ev1;
  reset role;
  if n <> 1 or v <> 2 or (select status from public.ev_events where id = ev1) <> 'provisional' then
    raise exception 'EVENTS CALENDAR TEST FAILED: C5 after the day (% %)', n, v; end if;
  npass := npass + 1;

  -- C6 Nobody else is reminded
  for n in 1..3 loop
    perform set_config('request.jwt.claims', (array[c_v, c_s, c_s2])[n], true);
    set local role authenticated;
    select count(*) into v from public.action_centre(org_a) a where a.kind = 'event_hold_due';
    if v <> 0 then
      reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C6 person % reminded', n; end if;
    reset role;
  end loop;
  npass := npass + 1;

  -- C7 Changing the details keeps the hold; moving the booking on clears it
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_event(org_a, ev1, loc, hall, 'Held party', 'party', d0, d0 + interval '5 hours', 70,
    null, null, null, null, '{}'::jsonb);
  if (select hold_until from public.ev_events where id = ev1) is null then
    reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C7 edit lost the hold'; end if;
  -- Moving the event earlier than its hold brings the hold forward to the event's day
  perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 2);
  perform public.ev_save_event(org_a, ev1, loc, hall, 'Held party', 'party',
    (private.org_today(org_a) + 1 + time '18:00') at time zone 'Europe/London',
    (private.org_today(org_a) + 1 + time '23:00') at time zone 'Europe/London', 70,
    null, null, null, null, '{}'::jsonb);
  if (select hold_until from public.ev_events where id = ev1) is distinct from private.org_today(org_a) + 1 then
    reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C7 hold after the moved event'; end if;
  perform public.ev_set_status(org_a, ev1, 'confirmed', null);
  if (select hold_until from public.ev_events where id = ev1) is not null then
    reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C7 hold kept after confirming'; end if;
  npass := npass + 1;

  -- C8 No direct writes; a change of hold is in the audit log
  ok := false;
  begin update public.ev_events set hold_until = current_date where id = ev1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS CALENDAR TEST FAILED: C8 direct write'; end if;
  perform public.ev_set_status(org_a, ev1, 'provisional', null);
  select count(*) into v from public.audit_logs where organisation_id = org_a and entity_id = ev1;
  perform public.ev_set_hold(org_a, ev1, private.org_today(org_a) + 1);
  reset role;
  select count(*) - v into n from public.audit_logs where organisation_id = org_a and entity_id = ev1;
  if n < 1 then raise exception 'EVENTS CALENDAR TEST FAILED: C8 hold not audited'; end if;
  npass := npass + 1;

  raise exception 'EVENTS CALENDAR TESTS PASSED (%/8)', npass;
end;
$t$;
