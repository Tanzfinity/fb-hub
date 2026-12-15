-- Taventra Hub · Shift reminders and "not clocked in" alerts: the 10-minute sweep,
-- settings, the personal switch, department scoping, no duplicates and isolation.
-- Self-rolling-back. success → "SHIFT REMINDERS TESTS PASSED". Development database only.
-- Time-independent: the sweep is called with a fixed time 30 days ahead.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ubr uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  lt uuid;
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; kitchen uuid; bar uuid;
  mo uuid; mm uuid; mk uuid; mb uuid; mk2 uuid; mbb uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid;
  t0 timestamptz := date_trunc('hour', now()) + interval '30 days';
  n int; ok boolean; passed int := 0;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'srem-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ubr, ub, uk2]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Reminders A', 'srem-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Reminders B', 'srem-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant every available module, then switch on staff, rota and clocking (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'rota', 'time_attendance']) with ordinality m(m, i)
  order by i
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member'), (ubr, 'team_member'), (uk2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ubr;
  select id into mk2 from public.memberships where organisation_id = org_a and user_id = uk2;
  select id into mbb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen), (org_a, mb, loc, bar), (org_a, mk2, loc, kitchen);

  -- Shifts (inserted as drafts, then published):
  --   s1 Kitchen person, starts in 90 minutes (inside the default 2 hours)
  --   s2 Bar person, starts in 5 hours (outside the window)
  --   s3 open Kitchen shift in 60 minutes; s4 Kitchen person 2, draft in 60 minutes
  --   s5 org B person in 60 minutes
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0 + interval '90 minutes', t0 + interval '6 hours') returning id into s1;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, bar, mb, t0 + interval '5 hours', t0 + interval '10 hours') returning id into s2;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, null, t0 + interval '60 minutes', t0 + interval '5 hours') returning id into s3;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk2, t0 + interval '60 minutes', t0 + interval '5 hours') returning id into s4;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_b, loc_b, mbb, t0 + interval '60 minutes', t0 + interval '5 hours') returning id into s5;
  -- Publish as publish_rota does: the published version is recorded.
  perform set_config('fbhub.rota_quiet', 'on', true);
  update public.shifts set status = 'published', published_at = now() where id in (s1, s2, s3, s5);
  perform set_config('fbhub.rota_quiet', '', true);
  delete from public.notifications where organisation_id in (org_a, org_b);

  -- R1 The sweep reminds the Kitchen person only (not the far shift, the open one or the draft)
  perform private.shift_notice_sweep(t0);
  select count(*) into n from public.notifications where organisation_id = org_a and kind = 'rota.reminder';
  if n <> 1 or not exists (select 1 from public.notifications where recipient_id = uk and kind = 'rota.reminder' and link like '%/rota/me') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R1 expected one reminder for the Kitchen person, got %', n;
  end if;
  passed := passed + 1;

  -- R2 Running again sends nothing new
  perform private.shift_notice_sweep(t0 + interval '10 minutes');
  select count(*) into n from public.notifications where organisation_id = org_a and kind = 'rota.reminder';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: R2 duplicate reminders (%)', n; end if;
  passed := passed + 1;

  -- R3 An unannounced change keeps the published time; once announced, one new reminder for the new time
  update public.shifts set starts_at = t0 + interval '100 minutes' where id = s1;
  perform private.shift_notice_sweep(t0 + interval '20 minutes');
  select count(*) into n from public.notifications where recipient_id = uk and kind = 'rota.reminder';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: R3 reminded before the change was published (%)', n; end if;
  perform set_config('fbhub.rota_quiet', 'on', true);
  update public.shifts set notes = 'moved' where id = s1;
  perform set_config('fbhub.rota_quiet', '', true);
  perform private.shift_notice_sweep(t0 + interval '20 minutes');
  perform private.shift_notice_sweep(t0 + interval '30 minutes');
  select count(*) into n from public.notifications where recipient_id = uk and kind = 'rota.reminder';
  if n <> 2 then raise exception 'SHIFT REMINDERS TEST FAILED: R3 moved shift gave % reminders, expected 2', n; end if;
  passed := passed + 1;

  -- R4 Business setting: 12 hours reaches the Bar shift; Off sends nothing
  insert into public.rota_settings (organisation_id, reminder_hours) values (org_a, 12)
  on conflict (organisation_id) do update set reminder_hours = 12;
  perform private.shift_notice_sweep(t0 + interval '30 minutes');
  if not exists (select 1 from public.notifications where recipient_id = ubr and kind = 'rota.reminder') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R4 12-hour setting did not reach the Bar shift';
  end if;
  update public.rota_settings set reminder_hours = 0 where organisation_id = org_a;
  perform set_config('fbhub.rota_quiet', 'on', true);
  update public.shifts set status = 'published', published_at = now() where id = s4;
  perform set_config('fbhub.rota_quiet', '', true);
  perform private.shift_notice_sweep(t0 + interval '30 minutes');
  if exists (select 1 from public.notifications where recipient_id = uk2 and kind = 'rota.reminder') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R4 reminder sent while reminders are off';
  end if;
  update public.rota_settings set reminder_hours = 2 where organisation_id = org_a;
  passed := passed + 1;

  -- R5 Personal switch: only through the function, own row only; off means no reminder
  perform set_config('request.jwt.claims', json_build_object('sub', uk2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  ok := false;
  begin insert into public.member_notification_settings (membership_id, organisation_id, shift_reminders) values (mk2, org_a, false);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'SHIFT REMINDERS TEST FAILED: R5 direct write to the switch'; end if;
  perform public.set_my_shift_reminders(org_a, false);
  select count(*) into n from public.member_notification_settings;
  reset role;
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: R5 person sees % switch rows', n; end if;
  perform private.shift_notice_sweep(t0 + interval '30 minutes');
  if exists (select 1 from public.notifications where recipient_id = uk2 and kind = 'rota.reminder') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R5 reminder sent although switched off';
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.member_notification_settings;
  reset role;
  if n <> 0 then raise exception 'SHIFT REMINDERS TEST FAILED: R5 another person sees the switch (%)', n; end if;
  passed := passed + 1;

  -- R6 Approved leave on the shift day: no reminder
  delete from public.notifications where organisation_id = org_a;
  delete from private.shift_notices_sent where shift_id in (s1, s2, s3, s4);
  insert into public.leave_types (organisation_id, name, needs_approval) values (org_a, 'Test leave', false) returning id into lt;
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, status)
  values (org_a, mk, lt, (t0 at time zone 'Europe/London')::date, (t0 at time zone 'Europe/London')::date + 1, 'approved');
  if not exists (select 1 from public.leave_requests where membership_id = mk and status = 'approved') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R6 fixture leave is not approved';
  end if;
  perform private.shift_notice_sweep(t0 + interval '30 minutes');
  if exists (select 1 from public.notifications where recipient_id = uk and kind = 'rota.reminder') then
    raise exception 'SHIFT REMINDERS TEST FAILED: R6 reminder sent to a person on approved leave';
  end if;
  delete from public.leave_requests where membership_id = mk;
  passed := passed + 1;

  -- L1 Not clocked in 15 minutes after the start: the person and the Kitchen manager, once; not the Bar
  delete from public.notifications where organisation_id = org_a;
  perform private.shift_notice_sweep(t0 + interval '100 minutes' + interval '16 minutes');
  perform private.shift_notice_sweep(t0 + interval '100 minutes' + interval '26 minutes');
  select count(*) into n from public.notifications where recipient_id = uk and kind = 'rota.late';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: L1 person got % late notices', n; end if;
  select count(*) into n from public.notifications where recipient_id = um and kind = 'rota.late_manager' and link like '%/rota/timesheets'
    and body like '%' || to_char((t0 + interval '100 minutes') at time zone 'Europe/London', 'HH24:MI') || '%';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: L1 Kitchen manager got % late alerts', n; end if;
  passed := passed + 1;

  -- L2 The Kitchen manager is not told about the Bar shift; the owner (all departments) is
  perform private.shift_notice_sweep(t0 + interval '5 hours' + interval '20 minutes');
  if exists (select 1 from public.notifications n2 where n2.recipient_id = um and n2.kind = 'rota.late_manager' and n2.body like '%Bar%') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L2 Kitchen manager told about a Bar shift';
  end if;
  if not exists (select 1 from public.notifications where recipient_id = uo and kind = 'rota.late_manager' and body like '%Bar%') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L2 owner not told about the Bar shift';
  end if;
  passed := passed + 1;

  -- L3 A clock-in (even a little early) means no alert; the switched-off person gets none but managers do
  delete from public.notifications where organisation_id = org_a;
  delete from private.shift_notices_sent where shift_id in (s1, s4);
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method)
  values (org_a, loc, mk, s1, t0 + interval '95 minutes', 'manager');
  perform private.shift_notice_sweep(t0 + interval '100 minutes' + interval '20 minutes');
  if exists (select 1 from private.shift_notices_sent where shift_id = s1 and kind = 'late') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L3 alert for a person who clocked in';
  end if;
  if exists (select 1 from public.notifications where recipient_id = uk and kind = 'rota.late') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L3 late notice although clocked in';
  end if;
  if exists (select 1 from public.notifications where recipient_id = uk2 and kind = 'rota.late') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L3 switched-off person got a late notice';
  end if;
  select count(*) into n from private.shift_notices_sent where shift_id = s4 and kind = 'late';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: L3 switched-off person''s shift not handled for managers (%)', n; end if;
  -- Still on the clock from an earlier shift (clocked in 3 hours before this one): no alert
  delete from private.shift_notices_sent where shift_id = s2;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, method)
  values (org_a, loc, mb, t0 + interval '2 hours', 'manager');
  perform private.shift_notice_sweep(t0 + interval '5 hours' + interval '20 minutes');
  if exists (select 1 from private.shift_notices_sent where shift_id = s2 and kind = 'late') then
    raise exception 'SHIFT REMINDERS TEST FAILED: L3 alert for a person still clocked in from earlier';
  end if;
  delete from public.time_entries where membership_id = mb;
  passed := passed + 1;

  -- L4 Off, Time & Attendance off, or more than 6 hours late: nothing
  delete from public.notifications where organisation_id = org_a;
  delete from private.shift_notices_sent where shift_id in (s1, s2, s3, s4);
  update public.rota_settings set late_alert_minutes = 0 where organisation_id = org_a;
  perform private.shift_notice_sweep(t0 + interval '90 minutes');
  update public.rota_settings set late_alert_minutes = 15 where organisation_id = org_a;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'time_attendance';
  perform private.shift_notice_sweep(t0 + interval '90 minutes');
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'time_attendance');
  perform private.shift_notice_sweep(t0 + interval '12 hours');
  select count(*) into n from public.notifications where organisation_id = org_a and kind like 'rota.late%';
  if n <> 0 then raise exception 'SHIFT REMINDERS TEST FAILED: L4 % late alerts while off or too late', n; end if;
  passed := passed + 1;

  -- I1 Isolation: business B's person got their reminder; nobody in A sees B's notices or switch rows
  if not exists (select 1 from public.notifications where recipient_id = ub and kind = 'rota.reminder' and organisation_id = org_b) then
    raise exception 'SHIFT REMINDERS TEST FAILED: I1 business B reminder missing';
  end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.member_notification_settings;
  ok := false;
  begin perform public.set_my_shift_reminders(org_a, false);
  exception when others then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'SHIFT REMINDERS TEST FAILED: I1 cross-business switch (rows %, refused %)', n, ok; end if;
  passed := passed + 1;

  -- I2 Anonymous and signed-in users cannot touch the sent log or run the sweep
  select count(*) into n from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'member_notification_settings' and grantee = 'anon';
  if n <> 0 or has_function_privilege('authenticated', 'private.shift_notice_sweep(timestamptz)', 'execute')
     or has_table_privilege('authenticated', 'private.shift_notices_sent', 'select') then
    raise exception 'SHIFT REMINDERS TEST FAILED: I2 grants too wide';
  end if;
  passed := passed + 1;

  -- I3 The sweep is scheduled every 10 minutes (from :06)
  select count(*) into n from cron.job where jobname = 'shift-notices' and schedule = '6,16,26,36,46,56 * * * *';
  if n <> 1 then raise exception 'SHIFT REMINDERS TEST FAILED: I3 cron job missing'; end if;
  passed := passed + 1;

  raise exception 'SHIFT REMINDERS TESTS PASSED (%/13)', passed;
end
$t$;
