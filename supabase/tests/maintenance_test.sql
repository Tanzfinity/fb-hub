-- Taventra Hub · Phase 7A tests: equipment and maintenance. Module gating, who can
-- report faults and keep the register, property scoping, no direct changes to jobs,
-- manager and assignee rights, the immutable timeline, services moving the service
-- date on, notifications, the Action Centre, importing food-safety equipment and
-- isolation between organisations.
-- Self-rolling-back. success → "MAINTENANCE TESTS PASSED". Development database only.
do $t$
declare
  -- um: manager at both sites; us: team member at site 1 only; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  oven uuid; boiler uuid; job1 uuid; job2 uuid; svc uuid; fridge uuid;
  n int; ok boolean; v_status text; passed int := 0; d date; today date;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mt-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MT Org A', 'mt-a-' || sfx, '{restaurant}', 'Site A');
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
  select id into org_b from public.create_organisation('MT Org B', 'mt-b-' || sfx, '{restaurant}', 'Site B');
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
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'maintenance';
  today := private.org_today(org_a);

  -- M1 With the module off nobody can report a fault
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.mt_jobs (organisation_id, location_id, title) values (org_a, loc, 'Oven door broken');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M1 fault reported with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'maintenance' from unnest(array[org_a, org_b]) o on conflict do nothing;
  passed := passed + 1;

  -- M2 Managers keep the register; team members cannot add or change equipment
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.mt_assets (organisation_id, location_id, name, category, purchased_on, service_interval_months)
  values (org_a, loc, 'Combi oven', 'kitchen', today - 400, 12) returning id into oven;
  insert into public.mt_assets (organisation_id, location_id, name, category)
  values (org_a, loc2, 'Boiler', 'hvac') returning id into boiler;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.mt_assets (organisation_id, location_id, name) values (org_a, loc, 'Dishwasher');
  exception when insufficient_privilege then ok := true; end;
  update public.mt_assets set name = 'Changed' where id = oven;
  get diagnostics n = row_count;
  reset role;
  if not ok or n <> 0 then raise exception 'MAINTENANCE TEST FAILED: M2 team member changed the register'; end if;
  passed := passed + 1;

  -- M3 A team member reports a fault at their property: server sets the reporter and
  -- status, drops a due date, and managers are told. Not at another property; no services.
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title, priority, due_on)
  values (org_a, loc, oven, 'Oven door will not close', 'urgent', today + 1) returning id into job1;
  ok := false;
  begin insert into public.mt_jobs (organisation_id, location_id, title) values (org_a, loc2, 'Leak at site 2');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M3 fault reported at another property'; end if;
  ok := false;
  begin insert into public.mt_jobs (organisation_id, location_id, kind, title) values (org_a, loc, 'service', 'Annual service');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M3 team member planned a service'; end if;
  ok := false;
  begin insert into public.mt_jobs (organisation_id, location_id, asset_id, title) values (org_a, loc, boiler, 'Wrong site asset');
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M3 job linked to equipment at another property'; end if;
  if not exists (select 1 from public.mt_jobs where id = job1 and reported_by = us and status = 'reported' and due_on is null)
     or not exists (select 1 from public.notifications where recipient_id = um and kind = 'maintenance.reported_urgent'
                    and link like '%' || job1::text)
     or exists (select 1 from public.notifications where recipient_id = us and kind like 'maintenance.%') then
    raise exception 'MAINTENANCE TEST FAILED: M3 server fields or manager notification wrong';
  end if;
  passed := passed + 1;

  -- M4 Nobody changes a job directly; only the functions do
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.mt_jobs set status = 'fixed' where id = job1;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M4 direct update allowed'; end if;
  passed := passed + 1;

  -- M5 Only a manager assigns; assigning starts the job, tells the person and logs it
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.mt_manage_job(job1, 'low', us, null, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M5 team member managed a job'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.mt_manage_job(job1, 'urgent', us, 'Acme Catering Repairs', today + 2);
  reset role;
  if not exists (select 1 from public.mt_jobs where id = job1 and status = 'assigned' and assigned_to = us
                   and contractor = 'Acme Catering Repairs' and due_on = today + 2)
     or not exists (select 1 from public.notifications where recipient_id = us and kind = 'maintenance.assigned')
     or (select count(*) from public.mt_job_notes where job_id = job1 and kind in ('assigned', 'due')) <> 2 then
    raise exception 'MAINTENANCE TEST FAILED: M5 assignment not applied, notified or logged';
  end if;
  passed := passed + 1;

  -- M6 The person assigned can mark waiting and fixed (with what was done), not cancel
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.mt_set_job_status(job1, 'waiting', 'Part ordered');
  ok := false;
  begin perform public.mt_set_job_status(job1, 'cancelled', 'Not needed');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M6 assignee cancelled a job'; end if;
  ok := false;
  begin perform public.mt_set_job_status(job1, 'fixed', '');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M6 fixed without saying what was done'; end if;
  perform public.mt_set_job_status(job1, 'fixed', 'Hinge replaced', 8500);
  ok := false;
  begin perform public.mt_set_job_status(job1, 'assigned');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.mt_jobs where id = job1 and status = 'fixed' and fixed_by = us
                             and cost_pence is null and resolution = 'Hinge replaced')
     -- What it cost is kept apart from the job, so that only the people who manage repairs read it.
     or not exists (select 1 from public.mt_job_costs where job_id = job1 and note_id is null and cost_pence = 8500) then
    raise exception 'MAINTENANCE TEST FAILED: M6 assignee status rules wrong';
  end if;
  passed := passed + 1;

  -- M7 Finishing a planned service moves the equipment's service date on
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select next_service_on into d from public.mt_assets where id = oven;
  insert into public.mt_jobs (organisation_id, location_id, asset_id, kind, title, due_on)
  values (org_a, loc, oven, 'service', 'Annual oven service', today) returning id into svc;
  perform public.mt_set_job_status(svc, 'fixed', 'Serviced by engineer');
  reset role;
  if d <> (today - 400 + interval '12 months')::date
     or not exists (select 1 from public.mt_assets where id = oven and last_serviced_on = today
                      and next_service_on = (today + interval '12 months')::date) then
    raise exception 'MAINTENANCE TEST FAILED: M7 service date not moved on';
  end if;
  passed := passed + 1;

  -- M8 Notes: anyone who can see the job adds one; automatic entries and edits are refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.mt_job_notes (organisation_id, job_id, body) values (org_a, job1, 'Works fine now');
  ok := false;
  begin insert into public.mt_job_notes (organisation_id, job_id, kind, body) values (org_a, job1, 'status', 'fake');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M8 automatic entry written by a user'; end if;
  ok := false;
  begin update public.mt_job_notes set body = 'edited' where job_id = job1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M8 note edited'; end if;
  ok := false;
  begin delete from public.mt_job_notes where job_id = job1;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.mt_job_notes where job_id = job1 and kind = 'note' and author_id = us) then
    raise exception 'MAINTENANCE TEST FAILED: M8 note rules wrong';
  end if;
  passed := passed + 1;

  -- M9 Property scoping: the team member does not see site 2 jobs or equipment
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title) values (org_a, loc2, boiler, 'Boiler pressure low')
  returning id into job2;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.mt_jobs where id = job2;
  if n <> 0 then reset role; raise exception 'MAINTENANCE TEST FAILED: M9 job at another property visible'; end if;
  select count(*) into n from public.mt_assets where id = boiler;
  if n <> 0 then reset role; raise exception 'MAINTENANCE TEST FAILED: M9 equipment at another property visible'; end if;
  ok := false;
  begin insert into public.mt_job_notes (organisation_id, job_id, body) values (org_a, job2, 'hello');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M9 note added to a job at another property'; end if;
  passed := passed + 1;

  -- M10 Another organisation sees nothing and cannot change anything
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.mt_jobs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'MAINTENANCE TEST FAILED: M10 jobs visible across organisations'; end if;
  select count(*) into n from public.mt_assets where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'MAINTENANCE TEST FAILED: M10 equipment visible across organisations'; end if;
  select count(*) into n from public.mt_job_notes where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'MAINTENANCE TEST FAILED: M10 notes visible across organisations'; end if;
  ok := false;
  begin perform public.mt_set_job_status(job2, 'cancelled', 'Hijack');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'MAINTENANCE TEST FAILED: M10 job changed from another organisation'; end if;
  ok := false;
  begin perform public.mt_manage_job(job2, 'low', ub, null, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MAINTENANCE TEST FAILED: M10 job managed from another organisation'; end if;
  passed := passed + 1;

  -- M11 Action Centre: urgent jobs and services due for managers; nothing for the other org
  update public.mt_assets set last_serviced_on = today - 370 where id = oven;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.mt_jobs (organisation_id, location_id, title, priority) values (org_a, loc2, 'Walk-in door seal', 'urgent');
  select count(*) into n from public.action_items(org_a)
    where kind in ('maintenance_urgent', 'service_due');
  reset role;
  if n < 2 then raise exception 'MAINTENANCE TEST FAILED: M11 maintenance items missing (%)', n; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind like 'maintenance%' or kind = 'service_due';
  reset role;
  if n <> 0 then raise exception 'MAINTENANCE TEST FAILED: M11 items shown to another organisation'; end if;
  passed := passed + 1;

  -- M12 Importing food-safety equipment adds each fridge once
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'food_safety') on conflict do nothing;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc, 'Walk-in fridge', 'fridge', 5) returning id into fridge;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := public.mt_import_fs_equipment(org_a);
  if n <> 1 then reset role; raise exception 'MAINTENANCE TEST FAILED: M12 import added % items', n; end if;
  n := public.mt_import_fs_equipment(org_a);
  reset role;
  if n <> 0 or not exists (select 1 from public.mt_assets where fs_equipment_id = fridge and category = 'refrigeration') then
    raise exception 'MAINTENANCE TEST FAILED: M12 import repeated or wrong';
  end if;
  passed := passed + 1;

  -- M13 A job nobody is assigned to is changed by managers only: not by staff at the property, and
  -- not by staff at another property (the check used to be skipped when assigned_to was empty)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.mt_jobs (organisation_id, location_id, title, priority)
  values (org_a, loc, 'Extractor fan sparking', 'urgent') returning id into job1;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  foreach job2 in array array[job1, job2] loop
    foreach v_status in array array['fixed', 'waiting', 'cancelled'] loop
      ok := false;
      begin perform public.mt_set_job_status(job2, v_status, 'Closed by a team member', 999);
      exception when insufficient_privilege then ok := true; end;
      if not ok then
        reset role;
        raise exception 'MAINTENANCE TEST FAILED: M13 unassigned job set to % by a team member', v_status;
      end if;
    end loop;
  end loop;
  reset role;
  if exists (select 1 from public.mt_jobs where organisation_id = org_a and resolution = 'Closed by a team member')
     or exists (select 1 from public.mt_job_notes where organisation_id = org_a and body = 'Closed by a team member') then
    raise exception 'MAINTENANCE TEST FAILED: M13 refused change left something behind';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.mt_set_job_status(job1, 'fixed', 'Fan replaced', 4500);
  reset role;
  if not exists (select 1 from public.mt_jobs where id = job1 and status = 'fixed' and fixed_by = um) then
    raise exception 'MAINTENANCE TEST FAILED: M13 manager could not finish an unassigned job';
  end if;
  passed := passed + 1;

  raise exception 'MAINTENANCE TESTS PASSED (%/13)', passed;
end;
$t$;
