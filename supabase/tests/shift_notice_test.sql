-- Taventra Hub · Shift notice tests: every time people are told about a shift (a new shift,
-- a changed time, a reassignment or a cancellation) is recorded with the notice they had;
-- edits nobody has been told about yet are not; the record cannot be changed; only rota
-- managers at the property (and department) can read it; the notice window setting; the
-- 12-week rota hours per person.
-- Self-rolling-back. success → "SHIFT NOTICE TESTS PASSED (14/14)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; bar uuid; mo uuid; mm uuid; mk uuid; mb uuid;
  s_near uuid; s_far uuid; s_ev uuid; events uuid; s_open uuid; s_bar uuid; n int; passed int := 0; rec record; ok boolean;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  near_at timestamptz := date_trunc('hour', now()) + interval '50 hours';
  far_at timestamptz := date_trunc('hour', now()) + interval '30 days';
  wk_near date; wk_far date;
  this_mon date := date_trunc('week', (now() at time zone 'Europe/London'))::date;
begin
  -- N2 moves this shift 2 hours later: keep it in the same week (on a Friday evening it would cross into Monday)
  if date_trunc('week', near_at at time zone 'Europe/London')
     <> date_trunc('week', (near_at + interval '2 hours') at time zone 'Europe/London') then
    near_at := near_at - interval '2 hours';
  end if;
  wk_near := date_trunc('week', near_at at time zone 'Europe/London')::date;
  wk_far := date_trunc('week', far_at at time zone 'Europe/London')::date;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sn-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ub, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Notice A', 'sn-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Notice B', 'sn-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only), then switch staff and rota on
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member'), (ub, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen), (org_a, mb, loc, kitchen), (org_a, mb, loc, bar);

  -- N1 Publishing a new shift records the notice given; drafts and open shifts record nothing
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, near_at, near_at + interval '8 hours') returning id into s_near;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, null, near_at, near_at + interval '4 hours') returning id into s_open;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, far_at, far_at + interval '8 hours') returning id into s_far;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, bar, mb, near_at, near_at + interval '6 hours') returning id into s_bar;
  reset role;
  if exists (select 1 from public.rota_change_notices where organisation_id = org_a) then
    raise exception 'SHIFT NOTICE TEST FAILED: N1 draft shifts recorded a notice';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.publish_rota(org_a, loc, wk_near);
  perform public.publish_rota(org_a, loc, wk_far);
  reset role;
  select * into rec from public.rota_change_notices where shift_id = s_near;
  if rec.kind is distinct from 'new' or rec.membership_id <> mk or rec.department_id <> kitchen
     or rec.shift_starts_at <> near_at or rec.told_by <> uo
     or abs(rec.notice_minutes - extract(epoch from near_at - now()) / 60) > 1 then
    raise exception 'SHIFT NOTICE TEST FAILED: N1 new shift notice wrong (%, %)', rec.kind, rec.notice_minutes;
  end if;
  if exists (select 1 from public.rota_change_notices where shift_id = s_open)
     or (select count(*) from public.rota_change_notices where organisation_id = org_a) <> 3 then
    raise exception 'SHIFT NOTICE TEST FAILED: N1 open shift recorded or a notice missing';
  end if;
  passed := passed + 1;

  -- N2 A time change is recorded only when people are told, with the old and new times
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.shifts set starts_at = near_at + interval '2 hours', ends_at = near_at + interval '6 hours' where id = s_near;
  reset role;
  if exists (select 1 from public.rota_change_notices where shift_id = s_near and kind <> 'new') then
    raise exception 'SHIFT NOTICE TEST FAILED: N2 unannounced edit recorded';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.publish_rota(org_a, loc, wk_near);
  reset role;
  select * into rec from public.rota_change_notices where shift_id = s_near and kind = 'changed';
  if rec.id is null or rec.shift_starts_at <> near_at or rec.shift_ends_at <> near_at + interval '8 hours'
     or rec.new_starts_at <> near_at + interval '2 hours' or rec.new_ends_at <> near_at + interval '6 hours'
     or rec.membership_id <> mk or rec.told_by <> um or rec.notice_minutes > 50 * 60 then
    raise exception 'SHIFT NOTICE TEST FAILED: N2 change notice wrong (%)', to_jsonb(rec);
  end if;
  passed := passed + 1;

  -- N3 Changing only the notes or role label records nothing
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.shifts set notes = 'Bring whites', role_label = 'Prep' where id = s_far;
  perform public.publish_rota(org_a, loc, wk_far);
  reset role;
  if (select count(*) from public.rota_change_notices where shift_id = s_far) <> 1 then
    raise exception 'SHIFT NOTICE TEST FAILED: N3 a notes-only change was recorded';
  end if;
  passed := passed + 1;

  -- N4 Giving a shift to someone else records "removed" for one and "added" for the other
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.shifts set membership_id = mb where id = s_far;
  perform public.publish_rota(org_a, loc, wk_far);
  reset role;
  if (select count(*) from public.rota_change_notices where shift_id = s_far and kind = 'removed' and membership_id = mk) <> 1
     or (select count(*) from public.rota_change_notices where shift_id = s_far and kind = 'added' and membership_id = mb) <> 1
     or (select count(*) from public.rota_change_notices where shift_id = s_far and kind = 'changed') <> 0 then
    raise exception 'SHIFT NOTICE TEST FAILED: N4 reassignment not recorded as removed + added';
  end if;
  passed := passed + 1;

  -- N5 Cancelling a published shift is recorded when it is announced, not before
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  delete from public.shifts where id = s_bar;
  reset role;
  if exists (select 1 from public.rota_change_notices where shift_id = s_bar and kind = 'cancelled') then
    raise exception 'SHIFT NOTICE TEST FAILED: N5 unannounced cancellation recorded';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.publish_rota(org_a, loc, wk_near);
  reset role;
  select * into rec from public.rota_change_notices where shift_id = s_bar and kind = 'cancelled';
  if rec.id is null or rec.membership_id <> mb or rec.department_id <> bar or rec.shift_starts_at <> near_at
     or rec.shift_ends_at <> near_at + interval '6 hours' then
    raise exception 'SHIFT NOTICE TEST FAILED: N5 cancellation notice wrong';
  end if;
  passed := passed + 1;

  -- N6 Nobody can write the record directly, not even the owner
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  begin
    insert into public.rota_change_notices (organisation_id, location_id, shift_id, membership_id, kind, shift_starts_at, shift_ends_at)
    values (org_a, loc, s_near, mk, 'new', now(), now());
    raise exception 'SHIFT NOTICE TEST FAILED: N6 owner inserted a notice';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.rota_change_notices set told_at = now() where organisation_id = org_a;
    raise exception 'SHIFT NOTICE TEST FAILED: N6 owner changed a notice';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.rota_change_notices where organisation_id = org_a;
    raise exception 'SHIFT NOTICE TEST FAILED: N6 owner deleted a notice';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- N7 Owner sees every notice; the kitchen manager only the kitchen's; team members none
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.rota_change_notices;
  reset role;
  if n <> (select count(*) from public.rota_change_notices where organisation_id = org_a) or n < 6 then
    raise exception 'SHIFT NOTICE TEST FAILED: N7 owner sees % notices', n;
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.rota_change_notices where department_id = bar;
  select bool_and(department_id = kitchen) into ok from public.rota_change_notices;
  reset role;
  if n <> 0 or not coalesce(ok, false) then
    raise exception 'SHIFT NOTICE TEST FAILED: N7 kitchen manager sees bar notices';
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.rota_change_notices;
  reset role;
  if n <> 0 then
    raise exception 'SHIFT NOTICE TEST FAILED: N7 team member sees % notices', n;
  end if;
  passed := passed + 1;

  -- N8 Another business sees nothing; anon cannot read the table at all
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select count(*) into n from public.rota_change_notices where organisation_id = org_a;
  reset role;
  if n <> 0 then
    raise exception 'SHIFT NOTICE TEST FAILED: N8 other business sees % notices', n;
  end if;
  if has_table_privilege('anon', 'public.rota_change_notices', 'select') then
    raise exception 'SHIFT NOTICE TEST FAILED: N8 anon can read notices';
  end if;
  passed := passed + 1;

  -- N9 The notice window: 7 days by default, between 1 hour and 8 weeks, rota managers for every property only
  if (select notice_window_hours from public.rota_settings where organisation_id = org_a) is distinct from 168
     and exists (select 1 from public.rota_settings where organisation_id = org_a) then
    raise exception 'SHIFT NOTICE TEST FAILED: N9 default window is not 7 days';
  end if;
  insert into public.rota_settings (organisation_id) values (org_a) on conflict do nothing;
  if (select notice_window_hours from public.rota_settings where organisation_id = org_a) <> 168 then
    raise exception 'SHIFT NOTICE TEST FAILED: N9 default window is not 7 days';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.rota_settings set notice_window_hours = 72 where organisation_id = org_a;
  begin
    update public.rota_settings set notice_window_hours = 0 where organisation_id = org_a;
    raise exception 'SHIFT NOTICE TEST FAILED: N9 window of 0 accepted';
  exception when check_violation then null;
  end;
  begin
    update public.rota_settings set notice_window_hours = 1345 where organisation_id = org_a;
    raise exception 'SHIFT NOTICE TEST FAILED: N9 window over 8 weeks accepted';
  exception when check_violation then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  update public.rota_settings set notice_window_hours = 24 where organisation_id = org_a;
  reset role;
  if (select notice_window_hours from public.rota_settings where organisation_id = org_a) <> 72 then
    raise exception 'SHIFT NOTICE TEST FAILED: N9 window not saved or changed by a team member';
  end if;
  passed := passed + 1;

  -- N10 Rota hours over the last 12 complete weeks, per person (unpaid breaks taken off)
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, status, published_at)
  select org_a, loc, kitchen, mk, x.s, x.s + x.len, x.brk, 'published', x.s - interval '14 days'
  from (values
    (((this_mon - 14)::timestamp + interval '9 hours') at time zone 'Europe/London', interval '8 hours', 30),  -- 7.5 h
    (((this_mon - 35)::timestamp + interval '9 hours') at time zone 'Europe/London', interval '6 hours', 0),   -- 6 h
    (((this_mon - 91)::timestamp + interval '9 hours') at time zone 'Europe/London', interval '8 hours', 0),   -- 13 weeks ago: outside
    (((this_mon + 0)::timestamp + interval '1 hour') at time zone 'Europe/London', interval '5 hours', 0)     -- this week: outside
  ) x(s, len, brk);
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select * into rec from public.rota_hours_by_person(org_a, loc, 12) h where h.membership_id = mk;
  reset role;
  if rec.total_hours <> 13.5 or rec.average_weekly_hours <> 1.13 or rec.weeks_with_shifts <> 2 then
    raise exception 'SHIFT NOTICE TEST FAILED: N10 12-week hours wrong (%, %, %)', rec.total_hours, rec.average_weekly_hours, rec.weeks_with_shifts;
  end if;
  passed := passed + 1;

  -- N11 Only rota managers can ask for the hours; another business gets an error too
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  begin
    perform public.rota_hours_by_person(org_a, loc, 12);
    raise exception 'SHIFT NOTICE TEST FAILED: N11 team member read the hours';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  begin
    perform public.rota_hours_by_person(org_a, loc, 12);
    raise exception 'SHIFT NOTICE TEST FAILED: N11 other business read the hours';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rota_hours_by_person(org_a, null, 53);
    raise exception 'SHIFT NOTICE TEST FAILED: N11 more than 52 weeks accepted';
  exception when insufficient_privilege or invalid_parameter_value then null;
  end;
  reset role;
  if has_function_privilege('anon', 'public.rota_hours_by_person(uuid, uuid, integer)', 'execute') then
    raise exception 'SHIFT NOTICE TEST FAILED: N11 anon can run the hours report';
  end if;
  passed := passed + 1;

  -- N12 The kitchen manager's hours report only counts kitchen shifts
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status, published_at)
  values (org_a, loc, bar, mk, ((this_mon - 7)::timestamp + interval '18 hours') at time zone 'Europe/London',
          ((this_mon - 7)::timestamp + interval '22 hours') at time zone 'Europe/London', 'published', now() - interval '20 days');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.rota_hours_by_person(org_a, loc, 12) h where h.membership_id = mk;
  reset role;
  if rec.total_hours <> 13.5 then
    raise exception 'SHIFT NOTICE TEST FAILED: N12 kitchen manager counted bar hours (%)', rec.total_hours;
  end if;
  passed := passed + 1;

  -- N13 A swap or claim the person asked for (the quiet path those flows use) is not recorded
  select count(*) into n from public.rota_change_notices where shift_id = s_far;
  perform set_config('fbhub.rota_quiet', 'on', true);
  update public.shifts set membership_id = mk where id = s_far;
  perform set_config('fbhub.rota_quiet', '', true);
  if (select count(*) from public.rota_change_notices where shift_id = s_far) <> n then
    raise exception 'SHIFT NOTICE TEST FAILED: N13 a swap was recorded as a notice';
  end if;
  passed := passed + 1;

  -- N14 Publishing still works after the department in the published version was deleted
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Events', 'other') returning id into events;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, events, mo, far_at + interval '1 day', far_at + interval '1 day 6 hours') returning id into s_ev;
  perform public.publish_rota(org_a, loc, date_trunc('week', (far_at + interval '1 day') at time zone 'Europe/London')::date);
  reset role;
  delete from public.departments where id = events;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.shifts set membership_id = mk where id = s_ev;
  perform public.publish_rota(org_a, loc, date_trunc('week', (far_at + interval '1 day') at time zone 'Europe/London')::date);
  reset role;
  if (select count(*) from public.rota_change_notices where shift_id = s_ev and kind = 'removed' and membership_id = mo
      and department_id is null) <> 1 then
    raise exception 'SHIFT NOTICE TEST FAILED: N14 reassignment after a department was deleted not recorded';
  end if;
  passed := passed + 1;

  raise exception 'SHIFT NOTICE TESTS PASSED (%/14)', passed;
end;
$t$;
