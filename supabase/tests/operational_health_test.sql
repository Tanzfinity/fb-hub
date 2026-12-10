-- Taventra Hub · Operational Health score tests: public.operational_health
-- (docs/superpowers/specs/2026-12-08-operational-health-score.md, approved 09/12/2026).
-- Four areas over a rolling 7 days and the 7 days before: temperature readings by 12:00,
-- cleaning signed off, shifts covered and started on time (5-minute grace), maintenance jobs
-- not overdue. No data gives a null score (never 0), fewer than 5 due items gives null, an
-- area whose module is off (or that the person cannot see) is left out, other businesses
-- and other properties never count, and anon has nothing.
-- Self-rolling-back. success → "OPERATIONAL HEALTH TESTS PASSED (12/12)". Development database only.
do $t$
declare
  -- uo: owner of A; um: manager at Site A1 only; us: team member at Site A1;
  -- ux: owner of business B (signed in, not a member of A)
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid; loc2 uuid; loc_b uuid; mm uuid; ms uuid;
  f1 uuid; f2 uuid; fb uuid; d1 uuid; d2 uuid; id_tmp uuid; tz text := 'Europe/London'; past_noon boolean;
  today date; d date; i int; ok boolean; passed int := 0;
  r record; areas text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'oh-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('OH Org A', 'oh-a-' || sfx, '{restaurant}', 'Site A1');
  select id into loc1 from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('OH Org B', 'oh-b-' || sfx, '{restaurant}', 'Site B1');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;

  -- Module plans: grants first (fixture only), then switch the modules on.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m, 'manual'
  from unnest(array[org_a, org_b]) o,
       unnest(array['food_safety', 'reporting', 'rota', 'time_attendance', 'maintenance']) m;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m
  from unnest(array[org_a, org_b]) o,
       unnest(array['food_safety', 'reporting', 'rota', 'time_attendance', 'maintenance']) m
  on conflict do nothing;
  update public.organisations set timezone = tz where id in (org_a, org_b);

  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'manager';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member';
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc1), (org_a, ms, loc1);
  update public.locations set created_at = now() - interval '30 days' where organisation_id in (org_a, org_b);

  today := private.org_today(org_a);

  -- Fixtures are made through the normal triggers, then moved into the past (the triggers
  -- only accept device times up to 72 hours old). Owner-level writes, as the app's setup.
  perform set_config('request.jwt.claims', c_o, true);

  -- Food safety: fridge F1 at Site A1, F2 at Site A2 (no readings), FB in business B.
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc1, 'Fridge 1', 'fridge', 5) returning id into f1;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc2, 'Fridge 2', 'fridge', 5) returning id into f2;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_b, loc_b, 'Fridge B', 'fridge', 5) returning id into fb;
  update public.fs_equipment set created_at = now() - interval '30 days' where id in (f1, f2, fb);
  -- This week: today (00:01) and days -1..-4 by 08:00 (on time), day -5 at 13:00 (late),
  -- day -6 none. Last week (days -7..-13): every day at 07:30. Business B: every day.
  foreach d in array array[today, today - 1, today - 2, today - 3, today - 4, today - 5,
                           today - 7, today - 8, today - 9, today - 10, today - 11, today - 12, today - 13] loop
    insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c)
    values (org_a, f1, 3) returning id into id_tmp;
    update public.fs_temperature_logs
    set recorded_at = (d + case when d = today then time '00:01' when d = today - 5 then time '13:00'
                                 when d >= today - 4 then time '08:00' else time '07:30' end) at time zone tz
    where id = id_tmp;
  end loop;
  for i in 0..13 loop
    insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c)
    values (org_b, fb, 3) returning id into id_tmp;
    update public.fs_temperature_logs set recorded_at = ((today - i) + time '07:30') at time zone tz where id = id_tmp;
  end loop;

  -- Cleaning: a daily task from day -6. Signed -6..-3, -2 signed late, -1 not, today not.
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency, starts_on)
  values (org_a, loc1, 'Clean the slicer', 'daily', today - 6) returning id into d1;
  for i in 2..6 loop
    insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, note)
    values (org_a, d1, today - 1, 'Fixture') returning id into id_tmp;
    update public.fs_cleaning_signoffs
    set period_start = today - i, late = (i = 2),
        signed_at = case when i = 2 then ((today - 1) + time '08:00') else ((today - i) + time '21:00') end at time zone tz
    where id = id_tmp;
  end loop;
  -- A second daily task at Site A2 from day -3: periods -3..-1 due, only -3 signed.
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency, starts_on)
  values (org_a, loc2, 'Clean the bar fridge', 'daily', today - 3) returning id into d2;
  insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, note)
  values (org_a, d2, today - 1, 'Fixture') returning id into id_tmp;
  update public.fs_cleaning_signoffs
  set period_start = today - 3, late = false, signed_at = ((today - 3) + time '21:00') at time zone tz
  where id = id_tmp;

  -- Staffing at Site A1, 09:00–17:00, published (as a rota restore keeps them), the shift on
  -- day -5 open (nobody assigned).
  perform set_config('fbhub.rota_restore', 'on', true);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status, published_at)
  select org_a, loc1, case when k = 5 then null else mm end,
         ((today - k) + time '09:00') at time zone tz, ((today - k) + time '17:00') at time zone tz,
         'published', now() - interval '20 days'
  from generate_series(1, 6) k;
  -- A draft and a future shift never count.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status)
  values (org_a, loc1, mm, ((today - 1) + time '18:00') at time zone tz, ((today - 1) + time '22:00') at time zone tz, 'draft');
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status, published_at)
  values (org_a, loc1, mm, ((today + 1) + time '09:00') at time zone tz, ((today + 1) + time '17:00') at time zone tz,
          'published', now());
  perform set_config('fbhub.rota_restore', '', true);
  -- Clock-ins: day -1 at 09:05 (on time, the edge), -2 at 09:06 (late), -3 at 08:50,
  -- -4 none, -6 at 09:00 linked to the shift.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  values (org_a, loc1, mm, ((today - 1) + time '09:05') at time zone tz, ((today - 1) + time '17:00') at time zone tz, 'qr', 'completed'),
         (org_a, loc1, mm, ((today - 2) + time '09:06') at time zone tz, ((today - 2) + time '17:00') at time zone tz, 'qr', 'completed'),
         (org_a, loc1, mm, ((today - 3) + time '08:50') at time zone tz, ((today - 3) + time '17:00') at time zone tz, 'qr', 'completed');
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc1, mm, s.id, s.starts_at, s.ends_at, 'qr', 'completed'
  from public.shifts s where s.organisation_id = org_a and s.starts_at = ((today - 6) + time '09:00') at time zone tz;

  -- Maintenance at Site A1, all reported 30 days ago.
  insert into public.mt_jobs (organisation_id, location_id, title, due_on)
  values (org_a, loc1, 'Due today', today), (org_a, loc1, 'Due tomorrow', today + 1),
         (org_a, loc1, 'Due yesterday', today - 1), (org_a, loc1, 'Due in five days', today + 5),
         (org_a, loc1, 'Due three days ago', today - 3), (org_a, loc1, 'No due date', null),
         (org_a, loc1, 'Cancelled job', today - 1), (org_a, loc1, 'Fixed yesterday', today - 1);
  update public.mt_jobs set reported_at = now() - interval '30 days',
    due_on = case when title = 'No due date' then null else due_on end
  where organisation_id = org_a;
  update public.mt_jobs set status = 'assigned' where organisation_id = org_a and title = 'Due tomorrow';
  update public.mt_jobs set status = 'waiting' where organisation_id = org_a and title = 'Due yesterday';
  update public.mt_jobs set status = 'cancelled' where organisation_id = org_a and title = 'Cancelled job';
  update public.mt_jobs set status = 'fixed', fixed_at = now() - interval '1 day'
  where organisation_id = org_a and title = 'Fixed yesterday';

  -- OH1 The owner sees all four areas, in order, with this week's and last week's counts.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select string_agg(h.area, ',') into areas from public.operational_health(org_a, loc1) h;
  if areas is distinct from 'food_safety,cleaning,staffing,maintenance' then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH1 areas %', areas;
  end if;
  passed := passed + 1;

  -- OH2 Food safety: due once a day per fridge by 12:00. 5 of 7 this week (71), 7 of 7 last week.
  select * into r from public.operational_health(org_a, loc1) h where h.area = 'food_safety';
  if (r.due, r.done, r.score, r.prev_due, r.prev_done, r.prev_score) is distinct from (7, 5, 71, 7, 7, 100) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH2 food safety %', r;
  end if;
  passed := passed + 1;

  -- OH3 Cleaning: periods ended this week (today's still open is not due): 5 of 6 signed off (83).
  -- The task started this week, so last week has no data: null, never 0.
  select * into r from public.operational_health(org_a, loc1) h where h.area = 'cleaning';
  if (r.due, r.done, r.score, r.prev_due, r.prev_done) is distinct from (6, 5, 83, 0, 0) or r.prev_score is not null then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH3 cleaning %', r;
  end if;
  passed := passed + 1;

  -- OH4 Staffing: 6 published shifts started; covered and clocked in by +5 minutes: 3 (50).
  -- 09:05 counts, 09:06 does not; the open shift and the missing clock-in do not; the draft
  -- and tomorrow's shift are not due.
  select * into r from public.operational_health(org_a, loc1) h where h.area = 'staffing';
  if (r.due, r.done, r.score) is distinct from (6, 3, 50) or r.prev_score is not null then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH4 staffing %', r;
  end if;
  passed := passed + 1;

  -- OH5 Maintenance as at now: 5 open jobs with a due date, 3 not overdue (60; due today is
  -- not overdue). No due date, cancelled and fixed are left out. A week ago the fixed job was
  -- still open and none was overdue: 6 of 6.
  select * into r from public.operational_health(org_a, loc1) h where h.area = 'maintenance';
  if (r.due, r.done, r.score, r.prev_due, r.prev_done, r.prev_score) is distinct from (5, 3, 60, 6, 6, 100) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH5 maintenance %', r;
  end if;
  passed := passed + 1;

  -- OH6 All properties: Fridge 2 at Site A2 has no readings, so 5 of 14 this week (36).
  -- Fridge 2's reading for today only falls due at 12:00 (it has none in), so before noon
  -- (London) it is 5 of 13 (38). The suite must pass whatever the time of day it runs.
  past_noon := now() >= ((today + time '12:00') at time zone tz);
  select * into r from public.operational_health(org_a, null) h where h.area = 'food_safety';
  if (r.due, r.done, r.score) is distinct from
     (case when past_noon then 14 else 13 end, 5, case when past_noon then 36 else 38 end) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH6 all properties %', r;
  end if;
  -- Site A2 alone: 7 readings due this week (6 before noon), none made (0: a real score,
  -- not "no data"); maintenance with no jobs there is null with nothing due.
  select * into r from public.operational_health(org_a, loc2) h where h.area = 'food_safety';
  if (r.due, r.done, r.score) is distinct from (case when past_noon then 7 else 6 end, 0, 0) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH6 Site A2 %', r;
  end if;
  select * into r from public.operational_health(org_a, loc2) h where h.area = 'maintenance';
  if r.due <> 0 or r.score is not null or r.prev_score is not null then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH6 no jobs %', r;
  end if;
  passed := passed + 1;

  -- OH7 Fewer than 5 due items gives no score: the Site A2 task, periods -3..-1 due, 1 done.
  select * into r from public.operational_health(org_a, loc2) h where h.area = 'cleaning';
  if r.due <> 3 or r.done <> 1 or r.score is not null then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH7 minimum %', r;
  end if;
  reset role;
  passed := passed + 1;

  -- OH8 Time & Attendance off: a shift counts when someone was assigned (5 of 6, 83).
  -- Maintenance off: the area is left out.
  delete from public.organisation_modules where organisation_id = org_a and module_key in ('time_attendance', 'maintenance');
  set local role authenticated;
  select * into r from public.operational_health(org_a, loc1) h where h.area = 'staffing';
  if (r.due, r.done, r.score) is distinct from (6, 5, 83) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH8 no clocking %', r;
  end if;
  select string_agg(h.area, ',') into areas from public.operational_health(org_a, loc1) h;
  if areas is distinct from 'food_safety,cleaning,staffing' then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH8 module off %', areas;
  end if;
  reset role;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'time_attendance'), (org_a, 'maintenance') on conflict do nothing;
  passed := passed + 1;

  -- OH9 A manager limited to Site A1 sees only what they can see, even for all properties.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into r from public.operational_health(org_a, null) h where h.area = 'food_safety';
  if (r.due, r.done, r.score) is distinct from (7, 5, 71) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH9 property-limited manager %', r;
  end if;
  reset role;
  passed := passed + 1;

  -- OH10 Without reports.view (a team member), food safety and cleaning are left out.
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select string_agg(h.area, ',') into areas from public.operational_health(org_a, loc1) h;
  if areas ~ 'food_safety|cleaning' then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH10 team member sees %', areas;
  end if;
  reset role;
  passed := passed + 1;

  -- OH11 Another business's owner is refused, and B's figures are B's alone.
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin
    perform * from public.operational_health(org_a, null);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH11 outsider not refused'; end if;
  select * into r from public.operational_health(org_b, null) h where h.area = 'food_safety';
  if (r.due, r.done, r.score) is distinct from (7, 7, 100) then
    reset role; raise exception 'OPERATIONAL HEALTH TEST FAILED: OH11 business B %', r;
  end if;
  reset role;
  passed := passed + 1;

  -- OH12 Anon cannot run it.
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  ok := false;
  begin
    perform * from public.operational_health(org_a, null);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'OPERATIONAL HEALTH TEST FAILED: OH12 anon can run it'; end if;
  passed := passed + 1;

  raise exception 'OPERATIONAL HEALTH TESTS PASSED (%/12)', passed;
end;
$t$;
