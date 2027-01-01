-- Taventra Hub · Business event spine and job queue (09/12/2026).
-- Triggers write events in the same transaction; reading follows tenant, property, department
-- and sensitivity rules; nobody writes events or jobs directly; partitions are private; the queue
-- is idempotent, retries with back-off and dead-letters after its last attempt. Each kind is read
-- under its source record's rules (same module and permission, as the record was); unpublished
-- shifts and cancelled leave are recorded; a purged person's personal events go and their links
-- are removed from the rest.
-- Self-rolling-back. success → "BUSINESS EVENTS TESTS PASSED (14/14)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); udk uuid := gen_random_uuid(); ukm uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  usv uuid := gen_random_uuid(); sh2 uuid; inc_m uuid; ev_r uuid;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; db uuid; tpl uuid; ver uuid; run uuid; task uuid; fridge uuid;
  inc_k uuid; inc_b uuid; sh uuid; lr uuid; m_owner uuid; m_km uuid; ev uuid;
  j1 bigint; j2 bigint; st text; rec record; n int; ok boolean; passed int := 0; part text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_dk text := json_build_object('sub', udk, 'role', 'authenticated')::text;
  c_km text := json_build_object('sub', ukm, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_sv text := json_build_object('sub', usv, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'be-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, udk, ukm, ub, usv]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('BE Org A', 'be-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('BE Org B', 'be-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module and switch them on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m cross join unnest(array[org_a, org_b]) o where m.status = 'available'
  on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into db;
  -- udk: Kitchen department manager; ukm: Kitchen team member; usv: Kitchen supervisor
  -- (people.view and rota.view, no rota.manage)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (udk, 'department_manager'), (ukm, 'team_member'), (usv, 'supervisor')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, dk from public.memberships m where m.organisation_id = org_a and m.user_id in (udk, ukm, usv);
  select id into m_owner from public.memberships where organisation_id = org_a and user_id = ua;
  select id into m_km from public.memberships where organisation_id = org_a and user_id = ukm;
  -- Outbox consumer for completed tasks (fixture only)
  insert into private.event_handlers (event_kind, job_kind) values ('task.completed', 'test.on_task_done');

  -- What the monthly job does: this month has its partition, also in a database that stood for months.
  perform private.business_events_ensure_partitions(0);

  -- E1 Each source writes one event of its kind, in the same transaction, with the actor and
  --    only the listed payload fields (no titles or notes); an in-range reading writes none
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, due_at)
  values (org_a, loc, 'Descale the glasswasher', now() + interval '1 hour') returning id into task;
  update public.tasks set status = 'done' where id = task;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, description)
  values (org_a, loc, dk, 'maintenance', 'high', 'Oven door hinge', 'Secret detail') returning id into inc_k;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title)
  values (org_a, loc, db, 'stock', 'low', 'Tonic short') returning id into inc_b;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc, 'Fridge 1', 'fridge', 5) returning id into fridge;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge, 3);
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, action_taken)
  values (org_a, fridge, 9.0, 'Moved stock');
  tpl := public.save_checklist_template(org_a, null, loc, 'Opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', null, '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"°C"}]'::jsonb);
  select current_version_id into ver from public.checklist_templates where id = tpl;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc, tpl, ver, private.org_today(org_a)) returning id into run;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number)
  select gen_random_uuid(), org_a, run, id, 9 from public.checklist_items where version_id = ver;
  update public.checklist_runs set status = 'completed' where id = run;
  reset role;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, created_by)
  values (org_a, loc, dk, m_km, now() + interval '1 day', now() + interval '1 day 8 hours', ua) returning id into sh;
  update public.shifts set status = 'published', published_at = now() where id = sh;
  perform set_config('request.jwt.claims', c_km, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  select org_a, lt.id, current_date + 20, current_date + 21
  from public.leave_types lt where lt.organisation_id = org_a and lt.system_key = 'holiday'
  returning id into lr;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.decide_request('leave', lr, true);
  reset role;
  select count(*) into n from public.business_events where organisation_id = org_a and (
       (kind = 'task.completed' and entity_id = task and actor_membership_id = m_owner
        and (payload ->> 'on_time')::boolean and payload ->> 'priority' = 'normal')
    or (kind = 'incident.reported' and entity_id = inc_k and department_id = dk and payload ->> 'severity' = 'high')
    or (kind = 'incident.reported' and entity_id = inc_b)
    or (kind = 'temperature.out_of_range' and (payload ->> 'reading_c')::numeric = 9.0 and location_id = loc)
    or (kind = 'checklist.completed' and entity_id = run and (payload ->> 'out_of_range')::int = 1)
    or (kind = 'shift.published' and entity_id = sh and subject_membership_id = m_km
        and sensitivity = 'operational')
    or (kind = 'leave.approved' and entity_id = lr and subject_membership_id = m_km and sensitivity = 'personal'
        and (payload ->> 'days')::int = 2));
  if n <> 7 then raise exception 'BUSINESS EVENTS TEST FAILED: E1 % of 7 events', n; end if;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 7 then raise exception 'BUSINESS EVENTS TEST FAILED: E1 % events in all (in-range reading wrote one?)', n; end if;
  if exists (select 1 from public.business_events where organisation_id = org_a
             and (payload::text ~* '(glasswasher|oven door|secret|tonic|moved stock|opening checks)'
                  or payload ? 'title' or payload ? 'note' or payload ? 'leave_type_id')) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E1 a payload copies free text';
  end if;
  passed := passed + 1;

  -- E2 Another business reads none of them; the owner reads all seven
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 0 then raise exception 'BUSINESS EVENTS TEST FAILED: E2 other business read % events', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 7 then raise exception 'BUSINESS EVENTS TEST FAILED: E2 owner reads % of 7', n; end if;
  reset role;
  passed := passed + 1;

  -- E3 Department scope: the Kitchen manager reads the Kitchen issue but not the Bar issue, the
  --    task (tasks.manage), the Kitchen shift and the team member's leave (rota.manage over them)
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a and entity_id = inc_k;
  if n <> 1 then raise exception 'BUSINESS EVENTS TEST FAILED: E3 Kitchen manager misses the Kitchen issue'; end if;
  select count(*) into n from public.business_events where organisation_id = org_a and entity_id = inc_b;
  if n <> 0 then raise exception 'BUSINESS EVENTS TEST FAILED: E3 Kitchen manager reads the Bar issue'; end if;
  select count(*) into n from public.business_events where organisation_id = org_a and entity_id in (task, lr, sh);
  if n <> 3 then raise exception 'BUSINESS EVENTS TEST FAILED: E3 Kitchen manager reads % of 3 (task, leave, shift)', n; end if;
  reset role;
  passed := passed + 1;

  -- E4 Per-kind rules: the team member reads what they could read at the source (the checklist and
  --    temperature at their site, their own shift and leave) and not issues they did not report or
  --    tasks (no tasks.manage); the supervisor reads the Kitchen shift (rota.view) but not
  --    someone else's leave (no rota.manage); a restricted event is read by nobody directly
  perform set_config('request.jwt.claims', c_km, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 4 or exists (select 1 from public.business_events where kind in ('incident.reported', 'task.completed'))
     or not exists (select 1 from public.business_events where entity_id = lr) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E4 team member reads % events', n;
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_sv, true);
  set local role authenticated;
  if exists (select 1 from public.business_events where kind like 'leave.%')
     or not exists (select 1 from public.business_events where entity_id = sh) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E4 supervisor reads another person''s leave or misses the shift';
  end if;
  reset role;
  ev_r := private.emit_business_event(org_a, 'test.restricted', 'test', null, loc, null, null, '{}'::jsonb, 'restricted', m_km);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.business_events where id = ev_r;
  if n <> 0 then raise exception 'BUSINESS EVENTS TEST FAILED: E4 owner reads a restricted event'; end if;
  reset role;
  passed := passed + 1;

  -- E5 Anonymous visitors have nothing: no table, partition or function privilege
  if has_table_privilege('anon', 'public.business_events', 'select,insert,update,delete')
     or has_table_privilege('anon', 'private.jobs', 'select,insert,update,delete')
     or has_function_privilege('anon', 'private.emit_business_event(uuid, text, text, uuid, uuid, uuid, timestamptz, jsonb, text, uuid)', 'execute')
     or has_function_privilege('anon', 'private.claim_jobs(text, integer, text[], interval)', 'execute') then
    raise exception 'BUSINESS EVENTS TEST FAILED: E5 anon has a privilege';
  end if;
  ok := false;
  set local role anon;
  begin perform 1 from public.business_events limit 1; exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'BUSINESS EVENTS TEST FAILED: E5 anon read events'; end if;
  passed := passed + 1;

  -- E6 No direct writes by signed-in users: insert, update and delete on events, the emit
  --    function, the queue and its functions are all refused
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  n := 0;
  begin insert into public.business_events (organisation_id, kind, entity_type) values (org_a, 'task.completed', 'task');
  exception when insufficient_privilege then n := n + 1; end;
  begin update public.business_events set payload = '{}'::jsonb where organisation_id = org_a;
  exception when insufficient_privilege then n := n + 1; end;
  begin delete from public.business_events where organisation_id = org_a;
  exception when insufficient_privilege then n := n + 1; end;
  begin perform private.emit_business_event(org_a, 'task.completed', 'task', null);
  exception when insufficient_privilege then n := n + 1; end;
  begin insert into private.jobs (kind) values ('test.forged');
  exception when insufficient_privilege then n := n + 1; end;
  begin perform private.enqueue_job('test.forged');
  exception when insufficient_privilege then n := n + 1; end;
  begin perform private.claim_jobs('me');
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 7 then raise exception 'BUSINESS EVENTS TEST FAILED: E6 % of 7 writes refused', n; end if;
  passed := passed + 1;

  -- E7 Partitions: this month's events sit in a private monthly partition no signed-in user can
  --    read directly; a back-dated event lands in the default partition; creating that month
  --    moves it out of the default partition
  select c.relname into part from public.business_events e join pg_class c on c.oid = e.tableoid where e.id = (
    select id from public.business_events where entity_id = task);
  if part is distinct from 'business_events_p' || to_char(now() at time zone 'UTC', 'YYYYMM') then
    raise exception 'BUSINESS EVENTS TEST FAILED: E7 event stored in %', part;
  end if;
  if has_table_privilege('authenticated', 'private.' || part, 'select')
     or has_table_privilege('authenticated', 'private.business_events_default', 'select') then
    raise exception 'BUSINESS EVENTS TEST FAILED: E7 a partition is readable directly';
  end if;
  ev := private.emit_business_event(org_a, 'test.future', 'test', null, loc, null, now() + interval '7 months');
  select c.relname into part from public.business_events e join pg_class c on c.oid = e.tableoid where e.id = ev;
  if part <> 'business_events_default' then raise exception 'BUSINESS EVENTS TEST FAILED: E7 future event in %', part; end if;
  perform private.business_events_ensure_partitions(8);
  select c.relname into part from public.business_events e join pg_class c on c.oid = e.tableoid where e.id = ev;
  if part is distinct from 'business_events_p' || to_char((now() + interval '7 months') at time zone 'UTC', 'YYYYMM') then
    raise exception 'BUSINESS EVENTS TEST FAILED: E7 future event not moved (in %)', part;
  end if;
  passed := passed + 1;

  -- E8 Idempotency: the same key gives the same job; the outbox queued exactly one consumer job
  --    for the completed task, keyed by the event
  j1 := private.enqueue_job('test.send', '{"n":1}'::jsonb, 'key-' || sfx, org_a);
  j2 := private.enqueue_job('test.send', '{"n":2}'::jsonb, 'key-' || sfx, org_a);
  select count(*) into n from private.jobs where idempotency_key = 'key-' || sfx;
  if j1 is distinct from j2 or n <> 1 or (select payload ->> 'n' from private.jobs where id = j1) <> '1' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E8 enqueue not idempotent (% %, % rows)', j1, j2, n;
  end if;
  select count(*) into n from private.jobs j join public.business_events e
    on j.idempotency_key = 'event:' || e.id || ':test.on_task_done'
   where e.entity_id = task and j.kind = 'test.on_task_done' and j.payload ->> 'event_kind' = 'task.completed';
  if n <> 1 then raise exception 'BUSINESS EVENTS TEST FAILED: E8 outbox queued % jobs', n; end if;
  passed := passed + 1;

  -- E9 Claiming and back-off: a claim takes the job once (attempt 1); another worker cannot
  --    complete it; a failure re-queues it after 30 s, then 60 s; the delay stops at an hour
  update private.jobs set run_after = now() - interval '1 year' where id = j1;  -- first in line
  select * into rec from private.claim_jobs('worker-a', 1, array['test.send']);
  if rec.id is distinct from j1 or rec.status <> 'running' or rec.attempts <> 1 then
    raise exception 'BUSINESS EVENTS TEST FAILED: E9 claim returned % (%/%)', rec.id, rec.status, rec.attempts;
  end if;
  select count(*) into n from private.claim_jobs('worker-b', 10, array['test.send']);
  if n <> 0 then raise exception 'BUSINESS EVENTS TEST FAILED: E9 a held job was claimed again'; end if;
  if private.complete_job(j1, 'worker-b') then raise exception 'BUSINESS EVENTS TEST FAILED: E9 wrong worker completed'; end if;
  st := private.fail_job(j1, 'worker-a', 'timeout');
  select * into rec from private.jobs where id = j1;
  if st <> 'queued' or rec.run_after <> now() + interval '30 seconds' or rec.last_error <> 'timeout' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E9 first retry % at %', st, rec.run_after;
  end if;
  select count(*) into n from private.claim_jobs('worker-a', 10, array['test.send']);
  if n <> 0 then raise exception 'BUSINESS EVENTS TEST FAILED: E9 claimed before its back-off'; end if;
  update private.jobs set run_after = now() - interval '1 second' where id = j1;
  perform private.claim_jobs('worker-a', 1, array['test.send']);
  st := private.fail_job(j1, 'worker-a', 'timeout again');
  if st <> 'queued' or (select run_after from private.jobs where id = j1) <> now() + interval '60 seconds'
     or private.job_backoff(12) <> interval '1 hour' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E9 second retry or cap';
  end if;
  update private.jobs set run_after = now() - interval '1 second' where id = j1;
  perform private.claim_jobs('worker-a', 1, array['test.send']);
  ok := private.complete_job(j1, 'worker-a');  -- (a check in the same statement would not see the update)
  if not ok or (select status from private.jobs where id = j1) <> 'done' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E9 completion';
  end if;
  passed := passed + 1;

  -- E10 Dead letters: after its last attempt a failure is final; a lease that runs out on the
  --     last attempt is final too; a dead job can be put back by the platform team
  j2 := private.enqueue_job('test.dead', '{}'::jsonb, 'dead-' || sfx, org_a, now() - interval '1 second', 2);
  perform private.claim_jobs('w', 1, array['test.dead']);
  st := private.fail_job(j2, 'w', 'boom');
  update private.jobs set run_after = now() - interval '1 second' where id = j2;
  perform private.claim_jobs('w', 1, array['test.dead']);
  st := private.fail_job(j2, 'w', 'boom twice');
  select count(*) into n from private.claim_jobs('w', 10, array['test.dead']);
  if st <> 'dead' or n <> 0 or (select finished_at from private.jobs where id = j2) is null then
    raise exception 'BUSINESS EVENTS TEST FAILED: E10 not dead-lettered (%)', st;
  end if;
  ok := private.requeue_job(j2);
  if not ok or (select status || attempts from private.jobs where id = j2) <> 'queued0' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E10 requeue';
  end if;
  j1 := private.enqueue_job('test.lease', '{}'::jsonb, 'lease-' || sfx, org_a, now() - interval '1 second', 1);
  perform private.claim_jobs('w', 1, array['test.lease']);
  update private.jobs set locked_until = now() - interval '1 second' where id = j1;
  select count(*) into n from private.claim_jobs('w2', 10, array['test.lease']);
  if n <> 0 or (select status from private.jobs where id = j1) <> 'dead' then
    raise exception 'BUSINESS EVENTS TEST FAILED: E10 expired lease on the last attempt was claimed again';
  end if;
  passed := passed + 1;

  -- E11 Module off => no events of its kinds: with Incidents, Tasks and Rota switched off the
  --     owner reads none of their events (checklist and temperature still read); back on, all 7
  update public.organisation_modules set disabled_at = now()
   where organisation_id = org_a and module_key = 'time_attendance';  -- depends on Rota
  update public.organisation_modules set disabled_at = now()
   where organisation_id = org_a and module_key in ('incidents', 'tasks', 'rota');
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 2 or exists (select 1 from public.business_events
                       where kind in ('incident.reported', 'task.completed', 'shift.published', 'leave.approved')) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E11 owner reads % events with modules off', n;
  end if;
  reset role;
  update public.organisation_modules set disabled_at = null
   where organisation_id = org_a and module_key in ('incidents', 'tasks', 'rota');
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'time_attendance';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.business_events where organisation_id = org_a;
  if n <> 7 then raise exception 'BUSINESS EVENTS TEST FAILED: E11 owner reads % of 7 with modules on', n; end if;
  reset role;
  passed := passed + 1;

  -- E12 Unpublishing a shift, deleting a published one and cancelling approved leave each write
  --     one event (and nothing for an unrelated update or deleting a draft)
  perform set_config('request.jwt.claims', c_a, true);
  update public.shifts set status = 'draft' where id = sh;
  update public.shifts set ends_at = ends_at where id = sh;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, created_by)
  values (org_a, loc, dk, m_km, now() + interval '2 days', now() + interval '2 days 6 hours', ua) returning id into sh2;
  update public.shifts set status = 'published', published_at = now() where id = sh2;
  delete from public.shifts where id = sh2;
  perform public.cancel_leave(lr);
  select count(*) into n from public.business_events where organisation_id = org_a and (
       (kind = 'shift.unpublished' and entity_id = sh and not (payload ->> 'deleted')::boolean
        and subject_membership_id = m_km)
    or (kind = 'shift.unpublished' and entity_id = sh2 and (payload ->> 'deleted')::boolean)
    or (kind = 'leave.cancelled' and entity_id = lr and sensitivity = 'personal' and subject_membership_id = m_km));
  if n <> 3 or (select count(*) from public.business_events
                where organisation_id = org_a and kind in ('shift.unpublished', 'leave.cancelled')) <> 3
     or (select count(*) from public.business_events where organisation_id = org_a and kind = 'shift.published') <> 2 then
    raise exception 'BUSINESS EVENTS TEST FAILED: E12 % of 3 cancel/unpublish events (%)', n,
      (select string_agg(kind || ':' || (entity_id = sh) || ':' || payload::text || ':' || coalesce((subject_membership_id = m_km)::text, 'null'), '; ')
         from public.business_events where organisation_id = org_a and kind in ('shift.unpublished', 'leave.cancelled'));
  end if;
  -- the supervisor reads the unpublished shift but still not the cancelled leave
  perform set_config('request.jwt.claims', c_sv, true);
  set local role authenticated;
  if exists (select 1 from public.business_events where kind like 'leave.%')
     or not exists (select 1 from public.business_events where kind = 'shift.unpublished' and entity_id = sh) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E12 supervisor visibility';
  end if;
  reset role;
  passed := passed + 1;

  -- E13 Deleted-people rules: when a deleted person's membership is purged, their personal and
  --     restricted events are deleted and other events keep the fact but lose the link to them
  perform set_config('request.jwt.claims', c_km, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title)
  values (org_a, loc, dk, 'maintenance', 'low', 'Door sticks') returning id into inc_m;
  reset role;
  if not exists (select 1 from public.business_events where entity_id = inc_m and actor_membership_id = m_km) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E13 fixture: the reporter is not the actor';
  end if;
  delete from public.memberships where id = m_km;
  if exists (select 1 from public.business_events where entity_id = lr or id = ev_r)
     or exists (select 1 from public.business_events
                where organisation_id = org_a and (subject_membership_id = m_km or actor_membership_id = m_km))
     or (select count(*) from public.business_events
         where organisation_id = org_a and kind like 'shift.%' and subject_membership_id is null) <> 4
     or not exists (select 1 from public.business_events where entity_id = inc_m and actor_membership_id is null) then
    raise exception 'BUSINESS EVENTS TEST FAILED: E13 a purged person''s events were not removed or unlinked';
  end if;
  passed := passed + 1;

  -- E14 Claiming reads the queue through its partial indexes: expired leases by (locked_until, id)
  --     among running jobs, due jobs by (run_after, id) among queued ones
  if not exists (select 1 from pg_indexes where schemaname = 'private' and indexname = 'jobs_lease_idx'
                 and indexdef like '%(locked_until, id)%running%')
     or not exists (select 1 from pg_indexes where schemaname = 'private' and indexname = 'jobs_ready_idx'
                    and indexdef like '%(run_after, id)%queued%') then
    raise exception 'BUSINESS EVENTS TEST FAILED: E14 queue indexes';
  end if;
  passed := passed + 1;

  raise exception 'BUSINESS EVENTS TESTS PASSED (%/14)', passed;
end;
$t$;
