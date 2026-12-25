-- F&B Hub · Phase 5b tests: food safety records. Module gating, who can set up
-- equipment and cleaning, temperature logging with limits snapshotted and
-- corrective actions for out-of-range readings, immutable records, property
-- scoping, deliveries, cleaning periods (due / done / late / missed), the
-- food-safety category on issues, the Action Centre and isolation between
-- organisations.
-- Self-rolling-back. success → "FOOD SAFETY TESTS PASSED". Development database only.
do $t$
declare
  -- um: Manager; us: team member at site 1 only; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  fridge uuid; fridge2 uuid; log1 uuid; log2 uuid; task uuid; task_old uuid; deliv uuid;
  today date; n int; ok boolean; passed int := 0; rec record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('FS Org A', 'fs-a-' || sfx, '{restaurant}', 'Site A');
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
  select id into org_b from public.create_organisation('FS Org B', 'fs-b-' || sfx, '{restaurant}', 'Site B');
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
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, ms, loc);
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'food_safety';
  today := private.org_today(org_a);

  -- F1 With the module off nobody can add or see equipment
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org_a, loc, 'Fridge 1', 'fridge', 5);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FOOD SAFETY TEST FAILED: F1 equipment added with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'food_safety' from unnest(array[org_a, org_b]) o on conflict do nothing;
  passed := passed + 1;

  -- F2 Managers set up equipment; team members cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org_a, loc, 'Fridge 1', 'fridge', 5) returning id into fridge;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org_a, loc2, 'Fridge 2', 'fridge', 5) returning id into fridge2;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org_a, loc, 'Fridge X', 'fridge', 5);
  exception when insufficient_privilege then ok := true; end;
  update public.fs_equipment set max_c = 20 where id = fridge;
  get diagnostics n = row_count;
  reset role;
  if not ok or n <> 0 then raise exception 'FOOD SAFETY TEST FAILED: F2 team member set up or changed equipment'; end if;
  passed := passed + 1;

  -- F3 An in-range reading: no action, limits copied, who and when set by the server
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge, 3.5) returning id into log1;
  reset role;
  select * into rec from public.fs_temperature_logs where id = log1;
  if not rec.in_range or rec.corrective_action_id is not null or rec.max_c <> 5 or rec.recorded_by <> us
     or rec.location_id <> loc then
    raise exception 'FOOD SAFETY TEST FAILED: F3 in-range reading stored wrongly';
  end if;
  passed := passed + 1;

  -- F4 Out of range: a corrective action is opened and managers are told; changing the
  --    limits later does not rewrite the record
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, action_taken)
  values (org_a, fridge, 9.0, 'Moved stock to the walk-in') returning id into log2;
  reset role;
  select * into rec from public.fs_temperature_logs where id = log2;
  if rec.in_range or rec.corrective_action_id is null then
    raise exception 'FOOD SAFETY TEST FAILED: F4 out-of-range reading did not open an action';
  end if;
  select count(*) into n from public.corrective_actions
  where id = rec.corrective_action_id and source_type = 'temperature' and source_id = log2 and status = 'open';
  if n <> 1 then raise exception 'FOOD SAFETY TEST FAILED: F4 action not linked'; end if;
  select count(*) into n from public.notifications where recipient_id = um and organisation_id = org_a and kind = 'corrective_action.created';
  if n < 1 then raise exception 'FOOD SAFETY TEST FAILED: F4 manager not notified'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.fs_equipment set max_c = 10 where id = fridge;
  reset role;
  if (select max_c from public.fs_temperature_logs where id = log2) <> 5 then
    raise exception 'FOOD SAFETY TEST FAILED: F4 old record changed with the limits';
  end if;
  passed := passed + 1;

  -- F5 Records are immutable, even for managers and owners
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin update public.fs_temperature_logs set reading_c = 4 where id = log2; exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin delete from public.fs_temperature_logs where id = log2; exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok or (select reading_c from public.fs_temperature_logs where id = log2) <> 9.0 then
    raise exception 'FOOD SAFETY TEST FAILED: F5 a temperature record was changed or removed';
  end if;
  passed := passed + 1;

  -- F6 Staff only see and record at their own property
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.fs_equipment where organisation_id = org_a;
  ok := false;
  begin insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge2, 3);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 1 or not ok then raise exception 'FOOD SAFETY TEST FAILED: F6 staff saw % items or logged at another property', n; end if;
  passed := passed + 1;

  -- F7 Deliveries: an issue is needed to reject; rejecting opens an action; accepting does not
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome)
        values (org_a, loc, 'Fresh Co', true, true, 'rejected');
  exception when check_violation then ok := true; end;
  insert into public.fs_deliveries (organisation_id, location_id, supplier_name, chilled_temp_c, packaging_ok, dates_ok, outcome, issue)
  values (org_a, loc, 'Fresh Co', 11.0, true, true, 'rejected', 'Chilled goods arrived warm') returning id into deliv;
  insert into public.fs_deliveries (organisation_id, location_id, supplier_name, chilled_temp_c, packaging_ok, dates_ok, outcome)
  values (org_a, loc, 'Dairy Ltd', 4.0, true, true, 'accepted');
  reset role;
  select count(*) into n from public.fs_deliveries d join public.corrective_actions ca on ca.id = d.corrective_action_id
  where d.organisation_id = org_a and ca.source_type = 'delivery' and ca.source_id = deliv;
  if not ok or n <> 1 or exists (select 1 from public.fs_deliveries where organisation_id = org_a and outcome = 'accepted' and corrective_action_id is not null) then
    raise exception 'FOOD SAFETY TEST FAILED: F7 delivery rules';
  end if;
  passed := passed + 1;

  -- F8 Cleaning: sign off this period once; nothing in the future
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, area, frequency, chemicals)
  values (org_a, loc, 'Clean the slicer', 'Prep', 'daily', 'Sanitiser D10') returning id into task;
  reset role;
  if (select starts_on from public.fs_cleaning_tasks where id = task) <> today then
    raise exception 'FOOD SAFETY TEST FAILED: F8 task did not start today';
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency) values (org_a, loc, 'Staff task', 'daily');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F8 team member created a cleaning task'; end if;
  insert into public.fs_cleaning_signoffs (organisation_id, task_id) values (org_a, task);
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id) values (org_a, task);
  exception when unique_violation then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F8 signed off twice'; end if;
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start) values (org_a, task, today + 1);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F8 signed off a future day'; end if;
  select status into rec from public.fs_cleaning_schedule(org_a, today, today) where task_id = task;
  reset role;
  if rec.status <> 'done' then raise exception 'FOOD SAFETY TEST FAILED: F8 schedule shows %', rec.status; end if;
  passed := passed + 1;

  -- F9 Missed and late: a task that started 10 days ago (trusted insert) shows missed
  --    days; a late sign-off needs a note; more than 7 days late is refused
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency, starts_on)
  values (org_a, loc, 'Mop the cold room', 'daily', today - 10) returning id into task_old;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.fs_cleaning_schedule(org_a, today - 10, today) where task_id = task_old and status = 'missed';
  if n <> 10 then reset role; raise exception 'FOOD SAFETY TEST FAILED: F9 expected 10 missed days, got %', n; end if;
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start) values (org_a, task_old, today - 2);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F9 late sign-off without a note'; end if;
  insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, note) values (org_a, task_old, today - 2, 'Done at close, forgot to sign');
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, note) values (org_a, task_old, today - 9, 'Too late');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F9 signed off 9 days late'; end if;
  select status into rec from public.fs_cleaning_schedule(org_a, today - 2, today - 2) where task_id = task_old;
  if rec.status <> 'late' then reset role; raise exception 'FOOD SAFETY TEST FAILED: F9 late sign-off shows %', rec.status; end if;
  -- One line per missed period (ref_id = md5 of task and period since bugfix_action_centre_items).
  select count(*) into n from public.action_items(org_a) where kind = 'cleaning_missed'
    and ref_id in (select md5('cleaning_missed:' || task_old || ':' || d::date)::uuid
                   from generate_series(today - 7, today, interval '1 day') d);
  reset role;
  if n < 1 then raise exception 'FOOD SAFETY TEST FAILED: F9 missed cleaning not in the Action Centre'; end if;
  -- Weekly and monthly periods
  if private.fs_period_start('weekly', date '2026-12-03') <> date '2026-11-30'
     or private.fs_period_end('weekly', date '2026-11-30') <> date '2026-12-06'
     or private.fs_period_start('monthly', date '2026-02-14') <> date '2026-02-01'
     or private.fs_period_end('monthly', date '2026-02-01') <> date '2026-02-28' then
    raise exception 'FOOD SAFETY TEST FAILED: F9 weekly or monthly periods wrong';
  end if;
  passed := passed + 1;

  -- F10 Archived tasks and equipment take no new records; frequency cannot be changed
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.fs_cleaning_tasks set frequency = 'weekly' where id = task;
  exception when insufficient_privilege or raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F10 frequency changed'; end if;
  update public.fs_cleaning_tasks set archived_at = now() where id = task_old;
  update public.fs_equipment set archived_at = now() where id = fridge;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge, 3);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F10 logged against archived equipment'; end if;
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, note) values (org_a, task_old, today - 1, 'late');
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'FOOD SAFETY TEST FAILED: F10 signed off an archived task'; end if;
  passed := passed + 1;

  -- F11 Issues: food safety issues need a category; other kinds cannot have one
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.incident_reports (organisation_id, location_id, kind, title) values (org_a, loc, 'food_safety', 'Mouse droppings');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F11 food safety issue without a category'; end if;
  ok := false;
  begin insert into public.incident_reports (organisation_id, location_id, kind, title, food_category) values (org_a, loc, 'maintenance', 'Leaking tap', 'pest');
  exception when check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY TEST FAILED: F11 category on a maintenance issue'; end if;
  insert into public.incident_reports (organisation_id, location_id, kind, title, food_category) values (org_a, loc, 'food_safety', 'Mouse droppings', 'pest');
  reset role;
  passed := passed + 1;

  -- F12 Another organisation sees and writes nothing in organisation A
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.fs_equipment where organisation_id = org_a)
       + (select count(*) from public.fs_temperature_logs where organisation_id = org_a)
       + (select count(*) from public.fs_deliveries where organisation_id = org_a)
       + (select count(*) from public.fs_cleaning_tasks where organisation_id = org_a)
       + (select count(*) from public.fs_cleaning_signoffs where organisation_id = org_a)
       + (select count(*) from public.fs_cleaning_schedule(org_a, today - 7, today))
    into n;
  ok := false;
  begin insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome)
        values (org_a, loc, 'Intruder', true, true, 'accepted');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'FOOD SAFETY TEST FAILED: F12 another organisation reached org A (% rows)', n; end if;
  passed := passed + 1;

  -- F13 Today's midday check: due for equipment that was there at midday, never for equipment added after it
  --     (before midday nobody is told about either)
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c, created_at)
  values (org_a, loc, 'F13 there at midday', 'fridge', 5, now() - interval '2 days'),
         (org_a, loc, 'F13 added later', 'fridge', 5,
          (private.org_today(org_a) + time '12:00') at time zone 'Europe/London' + interval '1 minute');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) filter (where title = 'F13 there at midday'), bool_or(title = 'F13 added later') into n, ok
  from public.action_items(org_a) where kind = 'temperature_missing';
  reset role;
  if ok or n <> (case when (now() at time zone 'Europe/London')::time >= time '12:00' then 1 else 0 end) then
    raise exception 'FOOD SAFETY TEST FAILED: F13 midday check: there at midday %, added later %', n, ok;
  end if;
  passed := passed + 1;

  raise exception 'FOOD SAFETY TESTS PASSED (%/13)', passed;
end;
$t$;
