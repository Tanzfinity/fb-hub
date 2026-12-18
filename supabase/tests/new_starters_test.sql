-- Taventra Hub · First 90 days tests (roadmap: keeping new starters).
-- Design: docs/superpowers/specs/2026-12-18-first-90-days-design.md (owner approved 18/12/2026,
-- with sickness absence included as a sign).
-- Buddy and day 7/30/60/90 check-ins (managers with staff.new_starters for the people they manage),
-- facts-only signs, early-leaver counts per site, the starter's own view, the Action Centre item
-- and the 12-month clean-up. Dates are relative to the business's today, so the suite does not
-- depend on the date or the time of day.
-- Self-rolling-back. success → "NEW STARTERS TESTS PASSED (16/16)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  un uuid := gen_random_uuid(); ubd uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  ul uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; dep_k uuid; dep_b uuid; t_sick uuid;
  mo uuid; mm uuid; md uuid; mn uuid; mbd uuid; mf uuid; ml uuid; mx uuid;
  today date; s uuid; c1 uuid; c2 uuid;
  passed int := 0; rec record; n int; d int;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_d text := json_build_object('sub', ud, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_n text := json_build_object('sub', un, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_bd text := json_build_object('sub', ubd, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  fns text[] := array[
    'public.ns_set_buddy(uuid, uuid, uuid)', 'public.ns_record_checkin(uuid, uuid, integer, text, text)',
    'public.ns_signs(uuid)', 'public.ns_new_starters(uuid)', 'public.ns_early_leavers(uuid, integer)',
    'public.ns_my_plan(uuid)'];
  f text;
begin
  -- N1 Functions and tables exist; signed-in users can call and read, anonymous visitors cannot;
  -- nobody writes the tables directly
  foreach f in array fns loop
    if to_regprocedure(f) is null then
      raise exception 'NEW STARTERS TEST FAILED: N1 % does not exist', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'NEW STARTERS TEST FAILED: N1 wrong grants on %', f;
    end if;
  end loop;
  if to_regclass('public.ns_plans') is null or to_regclass('public.ns_checkins') is null then
    raise exception 'NEW STARTERS TEST FAILED: N1 tables missing';
  end if;
  if has_table_privilege('anon', 'public.ns_checkins', 'select')
     or has_table_privilege('authenticated', 'public.ns_checkins', 'insert,update,delete')
     or has_table_privilege('authenticated', 'public.ns_plans', 'insert,update,delete')
     or not has_table_privilege('authenticated', 'public.ns_plans', 'select') then
    raise exception 'NEW STARTERS TEST FAILED: N1 wrong table grants';
  end if;
  passed := passed + 1;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ns-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ud, un, ubd, uf, ul, ux, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Starters A', 'ns-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Starters B', 'ns-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o
  cross join unnest(array['staff', 'rota', 'time_attendance']) with ordinality x(k, i)
  order by i on conflict do nothing;
  today := private.org_today(org_a);
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dep_k;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into dep_b;
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;

  -- People: M manager (all departments at Site A), D department manager (Bar), N new starter
  -- (Kitchen, started 40 days ago), BD buddy (Kitchen), F at Site A2 only, L left Site A2 within
  -- 90 days, X started long ago (for the clean-up).
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id
  from (values (um, 'manager'), (ud, 'department_manager'), (un, 'team_member'), (ubd, 'team_member'),
               (uf, 'team_member'), (ul, 'team_member'), (ux, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  select id into mn from public.memberships where organisation_id = org_a and user_id = un;
  select id into mbd from public.memberships where organisation_id = org_a and user_id = ubd;
  select id into mf from public.memberships where organisation_id = org_a and user_id = uf;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary)
  values (org_a, mm, loc, null, true), (org_a, md, loc, dep_b, true), (org_a, mn, loc, dep_k, true),
         (org_a, mbd, loc, dep_k, true), (org_a, mf, loc2, null, true), (org_a, ml, loc2, null, true),
         (org_a, mx, loc, dep_k, true);
  update public.memberships set starts_on = today - 40 where id = mn;
  update public.memberships set starts_on = today - 500 where id = mx;
  update public.memberships set starts_on = today - 200, ends_on = today - 150, status = 'suspended' where id = ml;

  -- N2 The permission exists in the Staff module; managers' roles have it, team members' do not
  if not exists (select 1 from public.permissions where key = 'staff.new_starters' and module_key = 'staff') then
    raise exception 'NEW STARTERS TEST FAILED: N2 permission missing';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  if not private.has_permission(org_a, 'staff.new_starters') then
    raise exception 'NEW STARTERS TEST FAILED: N2 manager lacks the permission';
  end if;
  perform set_config('request.jwt.claims', c_bd, true);
  if private.has_permission(org_a, 'staff.new_starters') then
    raise exception 'NEW STARTERS TEST FAILED: N2 team member has the permission';
  end if;
  passed := passed + 1;

  -- N3 A manager sets a buddy at the same site and reads it back
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ns_set_buddy(org_a, mn, mbd);
  select count(*) into n from public.ns_plans where membership_id = mn and buddy_membership_id = mbd;
  reset role;
  if n <> 1 then raise exception 'NEW STARTERS TEST FAILED: N3 buddy not saved (%)', n; end if;
  passed := passed + 1;

  -- N4 A buddy who works at another site only, the person themselves, or someone who has left is refused
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin
    perform public.ns_set_buddy(org_a, mn, mf);
    raise exception 'NEW STARTERS TEST FAILED: N4 buddy at another site accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.ns_set_buddy(org_a, mn, mn);
    raise exception 'NEW STARTERS TEST FAILED: N4 person as own buddy accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.ns_set_buddy(org_a, mn, ml);
    raise exception 'NEW STARTERS TEST FAILED: N4 leaver as buddy accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  -- N5 Nobody records their own check-in or sets their own buddy
  update public.memberships set starts_on = today - 20 where id = mm;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin
    perform public.ns_record_checkin(org_a, mm, 7, 'good', null);
    raise exception 'NEW STARTERS TEST FAILED: N5 own check-in recorded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ns_set_buddy(org_a, mm, mbd);
    raise exception 'NEW STARTERS TEST FAILED: N5 own buddy set';
  exception when insufficient_privilege then null;
  end;
  reset role;
  update public.memberships set starts_on = today where id = mm;
  passed := passed + 1;

  -- N6 Check-ins are recorded once per day (saving again changes the same record); the day,
  -- rating and note length are checked
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  c1 := public.ns_record_checkin(org_a, mn, 7, 'good', 'Settling in well');
  c2 := public.ns_record_checkin(org_a, mn, 7, 'some_concerns', null);
  select count(*) into n from public.ns_checkins where membership_id = mn;
  select * into rec from public.ns_checkins where id = c1;
  begin
    perform public.ns_record_checkin(org_a, mn, 8, 'good', null);
    raise exception 'NEW STARTERS TEST FAILED: N6 day 8 accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.ns_record_checkin(org_a, mn, 30, 'fine', null);
    raise exception 'NEW STARTERS TEST FAILED: N6 unknown rating accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.ns_record_checkin(org_a, mn, 30, 'good', repeat('x', 501));
    raise exception 'NEW STARTERS TEST FAILED: N6 long note accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.ns_record_checkin(org_a, mx, 7, 'good', null);
    raise exception 'NEW STARTERS TEST FAILED: N6 check-in long after the first 90 days accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  if c1 <> c2 or n <> 1 or rec.rating <> 'some_concerns' or rec.note is not null or rec.done_by <> um then
    raise exception 'NEW STARTERS TEST FAILED: N6 check-in wrong (% %, %)', c1 = c2, n, to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- N7 The new starter sees their buddy and check-in dates, never the ratings or notes
  perform set_config('request.jwt.claims', c_n, true);
  set local role authenticated;
  select count(*) into n from public.ns_checkins;
  select count(*) + n into n from public.ns_plans;
  select count(*) into d from public.ns_my_plan(org_a) p
  where (p.day = 7 and p.done and p.due_on = today - 33)
     or (p.day in (30, 60, 90) and not p.done and p.due_on = today - 40 + p.day);
  select * into rec from public.ns_my_plan(org_a) limit 1;
  reset role;
  if n <> 0 or d <> 4 or rec.buddy_name is null or rec.starts_on <> today - 40 then
    raise exception 'NEW STARTERS TEST FAILED: N7 starter view wrong (rows %, plan %, %)', n, d, to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- N8 Team members cannot write, read the tables or see signs
  perform set_config('request.jwt.claims', c_bd, true);
  set local role authenticated;
  begin
    perform public.ns_set_buddy(org_a, mn, null);
    raise exception 'NEW STARTERS TEST FAILED: N8 team member set a buddy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ns_signs(org_a);
    raise exception 'NEW STARTERS TEST FAILED: N8 team member saw signs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ns_new_starters(org_a);
    raise exception 'NEW STARTERS TEST FAILED: N8 team member listed new starters';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.ns_plans;
  select count(*) + n into n from public.ns_checkins;
  reset role;
  if n <> 0 then raise exception 'NEW STARTERS TEST FAILED: N8 team member read % rows', n; end if;
  passed := passed + 1;

  -- N9 A department manager does not reach people in another department
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  begin
    perform public.ns_record_checkin(org_a, mn, 30, 'good', null);
    raise exception 'NEW STARTERS TEST FAILED: N9 other department''s check-in recorded';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.ns_plans;
  select count(*) + n into n from public.ns_checkins;
  select count(*) into d from public.ns_signs(org_a);
  n := n + d;
  select count(*) + n into n from public.ns_new_starters(org_a) x where x.membership_id = mn;
  reset role;
  if n <> 0 then raise exception 'NEW STARTERS TEST FAILED: N9 department manager read % rows', n; end if;
  passed := passed + 1;

  -- N10 Another business reads and writes nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  begin
    perform public.ns_signs(org_a);
    raise exception 'NEW STARTERS TEST FAILED: N10 other business saw signs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ns_set_buddy(org_a, mn, null);
    raise exception 'NEW STARTERS TEST FAILED: N10 other business set a buddy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ns_early_leavers(org_a, 12);
    raise exception 'NEW STARTERS TEST FAILED: N10 other business saw leavers';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.ns_plans;
  select count(*) + n into n from public.ns_checkins;
  reset role;
  if n <> 0 then raise exception 'NEW STARTERS TEST FAILED: N10 other business read % rows', n; end if;
  passed := passed + 1;

  -- Rota and time for N (published, 09:00–17:00):
  --  first two weeks: 4 shifts (32 hours); last two weeks: 1 shift (8 hours) → hours down;
  --  20 and 15 days ago clocked in at 09:30 → late twice; 16 days ago no clock-in → missed;
  --  5 days ago clocked in on time. Sick 12 and 8 days ago (two absences). Two unavailability entries.
  foreach d in array array[40, 38, 36, 34, 20, 15, 16, 5] loop
    insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
    values (org_a, loc, mn, ((today - d) + time '09:00') at time zone 'Europe/London',
            ((today - d) + time '17:00') at time zone 'Europe/London', 0, 'draft')
    returning id into s;
    update public.shifts set status = 'published', published_at = now() - interval '60 days',
           published_version = private.shift_version(shifts)
    where id = s;
    if d in (20, 15, 5) then
      insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status)
      values (org_a, loc, mn, s,
              ((today - d) + case when d = 5 then time '09:00' else time '09:30' end) at time zone 'Europe/London',
              ((today - d) + time '17:00') at time zone 'Europe/London', 'manager', 'completed');
    end if;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.record_leave(org_a, mn, t_sick, today - 12, today - 12);
  perform public.record_leave(org_a, mn, t_sick, today - 8, today - 8);
  reset role;
  perform set_config('request.jwt.claims', c_n, true);
  insert into public.availability (organisation_id, weekday, note) values (org_a, 6, null), (org_a, 7, null);

  -- N11 Signs are facts with counts: late, missed, requests and sickness
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select coalesce(jsonb_object_agg(x.sign, x.n), '{}') into rec
  from public.ns_signs(org_a) x where x.membership_id = mn;
  reset role;
  if (rec.coalesce ->> 'late')::int is distinct from 2 or (rec.coalesce ->> 'missed')::int is distinct from 1
     or (rec.coalesce ->> 'requests')::int is distinct from 2 or (rec.coalesce ->> 'sickness')::int is distinct from 2 then
    raise exception 'NEW STARTERS TEST FAILED: N11 signs wrong (%)', rec.coalesce;
  end if;
  passed := passed + 1;

  -- N12 Without Time & Attendance there are no late or missed signs
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'time_attendance';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.ns_signs(org_a) x where x.sign in ('late', 'missed');
  reset role;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'time_attendance');
  if n <> 0 then raise exception 'NEW STARTERS TEST FAILED: N12 % late/missed signs without Time & Attendance', n; end if;
  passed := passed + 1;

  -- N13 Rostered hours halved against the first two weeks; one check-in (day 30) overdue by more
  -- than 7 days. The list shows N with their buddy and the day 7 check-in done.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select coalesce(jsonb_object_agg(x.sign, x.n), '{}') into rec
  from public.ns_signs(org_a) x where x.membership_id = mn;
  select count(*) into n from public.ns_new_starters(org_a) x
  where x.membership_id = mn and x.starts_on = today - 40 and x.buddy_membership_id = mbd and x.done_days = array[7];
  reset role;
  if (rec.coalesce ->> 'hours_down')::int is distinct from 1 or (rec.coalesce ->> 'checkin_overdue')::int is distinct from 1 or n <> 1 then
    raise exception 'NEW STARTERS TEST FAILED: N13 wrong (%, listed %)', rec.coalesce, n;
  end if;
  passed := passed + 1;

  -- N14 Early leavers per site: L left Site A2 50 days after starting
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select coalesce(sum(x.leavers) filter (where x.location_id = loc2), 0) as l2,
         coalesce(sum(x.leavers) filter (where x.location_id = loc), 0) as l1,
         coalesce(sum(x.starters) filter (where x.location_id = loc2), 0) as s2
  into rec from public.ns_early_leavers(org_a, 12) x;
  reset role;
  if rec.l2 <> 1 or rec.l1 <> 0 or rec.s2 < 1 then
    raise exception 'NEW STARTERS TEST FAILED: N14 early leavers wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- N15 The Action Centre lists the overdue day 30 check-in for the manager, not for the team member
  perform set_config('request.jwt.claims', c_m, true);
  select count(*) into n from private.action_items_for(org_a, array['new_starter_checkin']) x
  where x.ref_id = mn and x.link = '/staff/' || mn and x.title like '%30%';
  perform set_config('request.jwt.claims', c_bd, true);
  select count(*) into d from private.action_items_for(org_a, array['new_starter_checkin']);
  if n <> 1 or d <> 0 then
    raise exception 'NEW STARTERS TEST FAILED: N15 action items (manager %, team member %)', n, d;
  end if;
  passed := passed + 1;

  -- N16 The clean-up deletes check-ins 12 months after day 90 (or after leaving) and keeps the rest;
  -- with the Staff module off nothing is shown
  insert into public.ns_checkins (organisation_id, membership_id, day, rating, done_by)
  values (org_a, mx, 7, 'good', um), (org_a, ml, 7, 'worried', um);
  update public.memberships set starts_on = today - 600, ends_on = today - 400 where id = ml;
  perform private.ns_purge();
  select count(*) into n from public.ns_checkins where membership_id in (mx, ml);
  select count(*) into d from public.ns_checkins where membership_id = mn;
  if n <> 0 or d <> 1 then
    raise exception 'NEW STARTERS TEST FAILED: N16 purge wrong (old %, current %)', n, d;
  end if;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'staff';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin
    perform public.ns_signs(org_a);
    raise exception 'NEW STARTERS TEST FAILED: N16 signs with Staff off';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.ns_plans;
  reset role;
  if n <> 0 then raise exception 'NEW STARTERS TEST FAILED: N16 plans readable with Staff off'; end if;
  passed := passed + 1;

  raise exception 'NEW STARTERS TESTS PASSED (%/16)', passed;
end;
$t$;
