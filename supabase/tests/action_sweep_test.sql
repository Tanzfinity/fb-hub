-- Taventra Hub · Faster Action Centre and escalation sweep (07/12/2026).
-- private.action_items_for / action_centre_for with a list of kinds must return exactly the
-- matching rows of the full Action Centre, in the same order, under the caller's own rules;
-- asking for any one kind gives exactly that kind's rows of the full list (every kind the
-- function lists, read from its source); the sweep reads only the operational kinds and still
-- alerts once.
-- Self-rolling-back. success → "ACTION SWEEP TESTS PASSED (6/6)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ms uuid; task_old uuid; lr uuid; sh uuid;
  n int; passed int := 0; h_full text; h_part text; c text; k text; kinds text[];
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  ops text[] := private.action_operational_kinds();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'as-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AS Org A', 'as-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AS Org B', 'as-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module and switch them on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m cross join unnest(array[org_a, org_b]) o where m.status = 'available'
  on conflict do nothing;
  -- um: a manager; us: a team member
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r.id from public.roles r where r.organisation_id = org_a and r.key = 'manager';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc from public.memberships m where m.organisation_id = org_a and m.user_id in (um, us);
  insert into public.action_settings (organisation_id, raise_after_hours, alert_after_hours) values (org_a, 4, 1);

  -- Items: an overdue task (operational, raised), pending leave (not operational) and a shift
  -- nobody clocked in for (operational, urgent)
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, assignee_id, due_at)
  values (org_a, loc, 'Fix the walk-in door seal', us, now() - interval '6 hours') returning id into task_old;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  select org_a, lt.id, current_date + 20, current_date + 21
  from public.leave_types lt where lt.organisation_id = org_a and lt.system_key = 'holiday'
  returning id into lr;
  reset role;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status, published_at, created_by)
  values (org_a, loc, ms, now() - interval '90 minutes', now() + interval '4 hours', 'published', now() - interval '1 day', ua)
  returning id into sh;
  update public.shifts set status = 'published', published_at = now() - interval '1 day' where id = sh;

  -- S1 For the owner, the manager and the team member: the operational-kinds list is exactly
  --    the operational rows of the full Action Centre, in the same order; and for every kind the
  --    function lists, asking for that kind alone gives exactly the full list's rows of that kind
  select array_agg(distinct m[1] order by m[1]) into kinds
  from regexp_matches((select prosrc from pg_proc where oid = 'private.action_items_for(uuid, text[])'::regprocedure),
                      '\(v_all or ''([a-z_]+)'' = any \(p_kinds\)\)', 'g') m;
  if coalesce(cardinality(kinds), 0) < 30 or not kinds @> ops then
    raise exception 'ACTION SWEEP TEST FAILED: S1 could not read the kinds (%)', kinds;
  end if;
  foreach c in array array[c_a, c_m, c_s] loop
    perform set_config('request.jwt.claims', c, true);
    set local role authenticated;
    select md5(coalesce(string_agg(x::text, '|' order by o), '')) into h_full
    from public.action_centre(org_a) with ordinality x(kind, base_severity, severity, escalated, title, detail,
         due_at, link, ref_id, location_id, owner_id, owner_name, snoozed_until, snooze_note, o)
    where x.kind = any (ops);
    select md5(coalesce(string_agg(x::text, '|' order by o), '')) into h_part
    from private.action_centre_for(org_a, ops) with ordinality x(kind, base_severity, severity, escalated, title, detail,
         due_at, link, ref_id, location_id, owner_id, owner_name, snoozed_until, snooze_note, o);
    if h_full <> h_part then raise exception 'ACTION SWEEP TEST FAILED: S1 lists differ for %', c; end if;
    if exists (select 1 from private.action_items_for(org_a, null) x where not x.kind = any (kinds)) then
      raise exception 'ACTION SWEEP TEST FAILED: S1 a kind missing from the list';
    end if;
    foreach k in array kinds loop
      select count(*) || ':' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) into h_full
      from private.action_items_for(org_a, null) x where x.kind = k;
      select count(*) || ':' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) into h_part
      from private.action_items_for(org_a, array[k]) x;
      if h_full <> h_part then raise exception 'ACTION SWEEP TEST FAILED: S1 kind % differs for %', k, c; end if;
    end loop;
    reset role;
  end loop;
  passed := passed + 1;

  -- S2 The kinds list leaves other kinds out; the full list still has them (manager)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_centre_for(org_a, ops) where kind = 'leave_pending';
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S2 leave in the operational list'; end if;
  select count(*) into n from public.action_centre(org_a)
   where (kind = 'leave_pending' and ref_id = lr) or (kind = 'clock_in_missing' and ref_id = sh)
      or (kind = 'task_overdue' and ref_id = task_old and escalated);
  if n <> 3 then raise exception 'ACTION SWEEP TEST FAILED: S2 manager sees % of 3 items', n; end if;
  select count(*) into n from private.action_centre_for(org_a, array['task_overdue'])
   where kind <> 'task_overdue';
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S2 other kinds returned'; end if;
  reset role;
  passed := passed + 1;

  -- S3 Permissions still apply: the team member sees no rota items in either list
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, null) where kind in ('leave_pending', 'clock_in_missing');
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S3 team member sees rota items'; end if;
  select count(*) into n from private.action_centre_for(org_a, ops) where kind = 'clock_in_missing';
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S3 team member sees clock-in items'; end if;
  reset role;
  passed := passed + 1;

  -- S4 Another business sees nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, null);
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S4 other business read items'; end if;
  select count(*) into n from private.action_centre_for(org_a, ops);
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S4 other business read the centre'; end if;
  reset role;
  passed := passed + 1;

  -- S5 The sweep alerts the owner once, about the urgent operational items open longer than
  --    an hour (the task raised to urgent and the missed clock-in), and leaves the role reset
  perform private.action_escalation_sweep();
  select count(*) into n from public.notifications
   where recipient_id = ua and organisation_id = org_a and kind = 'action.escalated';
  if n <> 1 then raise exception 'ACTION SWEEP TEST FAILED: S5 owner got % alerts', n; end if;
  select count(*) into n from private.action_alerts where organisation_id = org_a and user_id = ua
   and ((kind = 'task_overdue' and ref_id = task_old));
  if n <> 1 then raise exception 'ACTION SWEEP TEST FAILED: S5 task not in the alert'; end if;
  select count(*) into n from private.action_alerts where organisation_id = org_a and user_id = ua
   and kind = 'clock_in_missing' and ref_id = sh;
  if n <> 1 then raise exception 'ACTION SWEEP TEST FAILED: S5 missed clock-in not in the alert'; end if;
  select count(*) into n from private.action_alerts where organisation_id = org_a and kind = 'leave_pending';
  if n <> 0 then raise exception 'ACTION SWEEP TEST FAILED: S5 leave alerted'; end if;
  perform private.action_escalation_sweep();
  select count(*) into n from public.notifications
   where recipient_id = ua and organisation_id = org_a and kind = 'action.escalated';
  if n <> 1 then raise exception 'ACTION SWEEP TEST FAILED: S5 alert repeated'; end if;
  if current_user <> 'postgres' then raise exception 'ACTION SWEEP TEST FAILED: S5 role left as %', current_user; end if;
  passed := passed + 1;

  -- S6 The new functions run as the caller, pin search_path and are not for anon
  if exists (select 1 from pg_proc where oid in ('private.action_items_for(uuid, text[])'::regprocedure,
                                                 'private.action_centre_for(uuid, text[])'::regprocedure)
             and (prosecdef or not coalesce(proconfig @> array['search_path=""'], false)))
     or has_function_privilege('anon', 'private.action_items_for(uuid, text[])', 'execute')
     or has_function_privilege('anon', 'private.action_centre_for(uuid, text[])', 'execute')
     or has_function_privilege('anon', 'public.approvals_count(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'private.action_centre_for(uuid, text[])', 'execute') then
    raise exception 'ACTION SWEEP TEST FAILED: S6 function settings or grants';
  end if;
  passed := passed + 1;

  raise exception 'ACTION SWEEP TESTS PASSED (%/6)', passed;
end
$t$;
