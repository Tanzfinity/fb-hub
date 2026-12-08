-- Taventra Hub · Daily metrics rollups (09/12/2026).
-- private.metrics_refresh() matches the live report figures; reading follows tenant, Reports
-- module, reports.view, the properties a person can access and whole-property scope; nobody
-- writes rollups directly; business events keep today's figures fresh through the job queue;
-- refreshes of one business are serialised and the nightly run survives one business failing.
-- Self-rolling-back. success → "METRICS DAILY TESTS PASSED (8/8)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); udk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ugm uuid := gen_random_uuid(); loc2 uuid; k bigint;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; fridge uuid; task uuid; today date; r jsonb; fs jsonb;
  n int; v numeric; h1 text; h2 text; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_dk text := json_build_object('sub', udk, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_gm text := json_build_object('sub', ugm, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'md-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, udk, ub, ugm]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MD Org A', 'md-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('MD Org B', 'md-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m cross join unnest(array[org_a, org_b]) o where m.status = 'available'
  on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, udk, r.id from public.roles r where r.organisation_id = org_a and r.key = 'department_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, dk from public.memberships m where m.organisation_id = org_a and m.user_id = udk;
  today := private.org_today(org_a);

  -- Records today: 3 readings (1 out of range), 2 tasks done (1 on time), 1 open task, 1 issue
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc, 'Fridge 1', 'fridge', 5) returning id into fridge;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge, 3), (org_a, fridge, 4);
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, action_taken)
  values (org_a, fridge, 9, 'Moved stock');
  insert into public.tasks (organisation_id, location_id, title, due_at) values
    (org_a, loc, 'On time', now() + interval '1 hour'), (org_a, loc, 'Late', now() - interval '1 hour'),
    (org_a, loc, 'Still open', now() + interval '1 hour');
  update public.tasks set status = 'done' where organisation_id = org_a and title in ('On time', 'Late');
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title)
  values (org_a, loc, dk, 'maintenance', 'high', 'Oven door');
  reset role;

  -- M1 The rollup matches the live reports for the same day
  perform private.metrics_refresh(org_a, today - 1, today);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  r := public.report_operations(org_a, today, today);
  h1 := (public.report_food_safety(org_a, today, today) -> 0 ->> 'readings') || '/'
        || (public.report_food_safety(org_a, today, today) -> 0 ->> 'out_of_range') || '/'
        || (r -> 'tasks' ->> 'completed') || '/' || (r -> 'tasks' ->> 'completed_on_time') || '/'
        || (r -> 'issues' ->> 'reported');
  select jsonb_object_agg(metric, value) into fs
  from public.metrics_daily where organisation_id = org_a and location_id = loc and day = today;
  reset role;
  h2 := coalesce(fs ->> 'temperature.readings', '0') || '/' || coalesce(fs ->> 'temperature.out_of_range', '0') || '/'
        || coalesce(fs ->> 'tasks.completed', '0') || '/' || coalesce(fs ->> 'tasks.completed_on_time', '0') || '/'
        || coalesce(fs ->> 'incidents.reported', '0');
  if h1 <> h2 or h2 <> '3/1/2/1/1' then
    raise exception 'METRICS DAILY TEST FAILED: M1 live % rollup %', h1, h2;
  end if;
  passed := passed + 1;

  -- M2 Refreshing again gives the same rows; a period over 400 days is refused
  select md5(string_agg(metric || value, ',' order by metric)) into h1 from public.metrics_daily where organisation_id = org_a;
  perform private.metrics_refresh(org_a, today - 1, today);
  select md5(string_agg(metric || value, ',' order by metric)) into h2 from public.metrics_daily where organisation_id = org_a;
  ok := false;
  begin perform private.metrics_refresh(org_a, today - 500, today); exception when invalid_parameter_value then ok := true; end;
  if h1 <> h2 or not ok then raise exception 'METRICS DAILY TEST FAILED: M2 refresh not repeatable or range unchecked'; end if;
  passed := passed + 1;

  -- M3 Another business reads nothing; the owner reads its rows; a department-only manager
  --    reads no property totals
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.metrics_daily where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'METRICS DAILY TEST FAILED: M3 other business read % rows', n; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.metrics_daily where organisation_id = org_a;
  reset role;
  if n = 0 then raise exception 'METRICS DAILY TEST FAILED: M3 owner reads nothing'; end if;
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.metrics_daily where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'METRICS DAILY TEST FAILED: M3 department manager reads property totals'; end if;
  passed := passed + 1;

  -- M4 Reports switched off hides the rollups
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'reporting';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.metrics_daily where organisation_id = org_a;
  reset role;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'reporting';
  if n <> 0 then raise exception 'METRICS DAILY TEST FAILED: M4 rollups visible with Reports off'; end if;
  passed := passed + 1;

  -- M5 No direct writes and nothing for anonymous visitors
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  n := 0;
  begin insert into public.metrics_daily (organisation_id, location_id, day, metric, value) values (org_a, loc, today, 'tasks.completed', 99);
  exception when insufficient_privilege then n := n + 1; end;
  begin update public.metrics_daily set value = 99 where organisation_id = org_a;
  exception when insufficient_privilege then n := n + 1; end;
  begin delete from public.metrics_daily where organisation_id = org_a;
  exception when insufficient_privilege then n := n + 1; end;
  begin perform private.metrics_refresh(org_a, today, today);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 4 or has_table_privilege('anon', 'public.metrics_daily', 'select,insert,update,delete') then
    raise exception 'METRICS DAILY TEST FAILED: M5 % of 4 writes refused, or anon has a privilege', n;
  end if;
  passed := passed + 1;

  -- M6 Events keep today fresh: a completed task queues a refresh job; the worker recomputes the
  --    day once and finishes the job; a second run finds nothing to do
  delete from public.metrics_daily where organisation_id = org_a;
  update private.jobs set status = 'done', finished_at = now() where kind = 'metrics.refresh_day' and status = 'queued'
     and organisation_id <> org_a;  -- leave other businesses' work out of this test's counts
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, due_at)
  values (org_a, loc, 'Third one', now() + interval '2 hours') returning id into task;
  update public.tasks set status = 'done' where id = task;
  reset role;
  select count(*) into n from private.jobs where organisation_id = org_a and kind = 'metrics.refresh_day' and status = 'queued';
  if n < 1 then raise exception 'METRICS DAILY TEST FAILED: M6 no refresh job queued'; end if;
  perform private.metrics_run_jobs(1000);
  select value into v from public.metrics_daily
   where organisation_id = org_a and location_id = loc and day = today and metric = 'tasks.completed';
  select count(*) into n from private.jobs where organisation_id = org_a and kind = 'metrics.refresh_day' and status <> 'done';
  if v is distinct from 3 or n <> 0 then
    raise exception 'METRICS DAILY TEST FAILED: M6 tasks.completed % with % unfinished jobs', v, n;
  end if;
  if private.metrics_run_jobs(1000) <> 0 then raise exception 'METRICS DAILY TEST FAILED: M6 second run found work'; end if;
  passed := passed + 1;

  -- M7 Property scope: a General Manager (all departments) assigned to one of two sites reads
  --    that site's rollups and none of the other's; the owner reads both
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ugm, r.id from public.roles r where r.organisation_id = org_a and r.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc from public.memberships m where m.organisation_id = org_a and m.user_id = ugm;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, due_at)
  values (org_a, loc2, 'Site two task', now() + interval '2 hours') returning id into task;
  update public.tasks set status = 'done' where id = task;
  reset role;
  perform private.metrics_refresh(org_a, today, today);
  perform set_config('request.jwt.claims', c_gm, true);
  set local role authenticated;
  select count(*) filter (where location_id = loc), count(*) filter (where location_id = loc2) into n, k
  from public.metrics_daily where organisation_id = org_a;
  reset role;
  if n = 0 or k <> 0 then
    raise exception 'METRICS DAILY TEST FAILED: M7 General Manager reads % rows at their site and % at the other', n, k;
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.metrics_daily where organisation_id = org_a and location_id = loc2;
  reset role;
  if n = 0 then raise exception 'METRICS DAILY TEST FAILED: M7 owner misses the second site'; end if;
  passed := passed + 1;

  -- M8 Two refreshes of one business in a row give the same rows and hold that business's
  --    advisory lock until the transaction ends (a concurrent refresh waits for it); the nightly
  --    run carries on past a business whose refresh fails
  select md5(string_agg(location_id::text || metric || value, ',' order by location_id, metric)) into h1
  from public.metrics_daily where organisation_id = org_a and day = today;
  perform private.metrics_refresh(org_a, today, today);
  perform private.metrics_refresh(org_a, today, today);
  select md5(string_agg(location_id::text || metric || value, ',' order by location_id, metric)) into h2
  from public.metrics_daily where organisation_id = org_a and day = today;
  k := hashtextextended('metrics_daily:' || org_a::text, 0);
  if h1 <> h2 or not exists (
       select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
         and classid = ((k >> 32) & 4294967295)::oid and objid = (k & 4294967295)::oid) then
    raise exception 'METRICS DAILY TEST FAILED: M8 repeated refresh changed rows or took no lock';
  end if;
  update public.organisations set timezone = 'Not/AZone' where id = org_b;
  ok := false;
  begin perform private.metrics_refresh(org_b, today, today); exception when others then ok := true; end;
  if not ok then raise exception 'METRICS DAILY TEST FAILED: M8 fixture: the broken business refreshed'; end if;
  delete from public.metrics_daily where organisation_id = org_a;
  n := private.metrics_nightly();
  if n < 1 or not exists (select 1 from public.metrics_daily where organisation_id = org_a and day = today)
     or exists (select 1 from public.metrics_daily where organisation_id = org_b) then
    raise exception 'METRICS DAILY TEST FAILED: M8 nightly run stopped at a failing business (% done)', n;
  end if;
  passed := passed + 1;

  raise exception 'METRICS DAILY TESTS PASSED (%/8)', passed;
end;
$t$;
