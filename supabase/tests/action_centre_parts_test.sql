-- Taventra Hub · Action Centre timeouts (22/12/2026): the lighter helpers and the split list give
-- the same answers. private.person_module_ok is compared with its earlier definition (recreated
-- below as a temporary copy, word for word) for every person and module, with a department module
-- list, an archived department and someone with no assignment. private.action_items_for now runs
-- one statement per kind: each kind asked for alone must be exactly that kind's rows in the whole
-- list, nobody may get rows of another business, and action_items keeps its order.
-- A list the caller may not see must not even be opened: planning a statement locks its tables, so
-- pg_locks shows which lists ran. private.rls_manageable_members is compared in
-- rls_helpers_plpgsql_test.sql.
-- Self-rolling-back. success → "ACTION CENTRE PARTS TESTS PASSED (9/9)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  uf uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; d_kitchen uuid; d_bar uuid; d_old uuid;
  passed int := 0; u uuid; k text; n int; diffs int; whole int; total int;
  users uuid[]; kinds text[]; v_all jsonb; v_part jsonb;
begin
  users := array[ua, um, us, uf, un, uo, ub];

  create function pg_temp.o_person_module_ok(org uuid, person uuid, module text) returns boolean
  language sql stable security definer set search_path = '' as $f$
    select not coalesce((select md.department_scoped from public.modules md where md.key = module), true)
      or exists (
        select 1
        from public.memberships m
        where m.organisation_id = org and m.user_id = person and m.status = 'active'
          and (
            exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                    and rp.permission_key in ('locations.access_all', 'departments.access_all'))
            or not exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id and (ea.department_id is null or d.archived_at is null))
            or exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id
                and (ea.department_id is null
                     or (d.archived_at is null
                         and (not exists (select 1 from public.department_modules dm
                                          where dm.department_id = ea.department_id)
                              or exists (select 1 from public.department_modules dm
                                         where dm.department_id = ea.department_id
                                           and dm.module_key = module)))))
          )
      );
  $f$;

  -- Fixture: business A (Kitchen: every module; Bar: audits only; one archived department), business B
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'acp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(users) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('ACP Org A', 'acp-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('ACP Org B', 'acp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m cross join unnest(array[org_a, org_b]) o where m.status = 'available'
  on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into d_kitchen;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Bar', 'bar') returning id into d_bar;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Old bar', 'bar') returning id into d_old;
  insert into public.department_modules (organisation_id, department_id, module_key)
  values (org_a, d_bar, 'audits'), (org_a, d_old, 'audits');
  -- um: Kitchen manager; us: Kitchen team; uf: Bar team; un: no assignment; uo: archived department only
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, v.u, r.id
  from (values (um, 'department_manager'), (us, 'team_member'), (uf, 'team_member'),
               (un, 'team_member'), (uo, 'team_member')) v(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = v.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, case m.user_id when uf then d_bar when uo then d_old else d_kitchen end
  from public.memberships m where m.organisation_id = org_a and m.user_id in (um, us, uf, uo);
  update public.departments set archived_at = now() where id = d_old;

  -- Something to list: overdue tasks, open actions, issues, and equipment with a service due
  insert into public.tasks (organisation_id, location_id, title, priority, due_at, created_by)
  select org_a, loc, 'ACP task ' || g, case when g = 1 then 'urgent' else 'normal' end,
         now() - make_interval(hours => g), ua
  from generate_series(1, 3) g;
  insert into public.corrective_actions (organisation_id, location_id, source_type, title, status, due_at, created_by)
  values (org_a, loc, 'manual', 'ACP action', 'open', now() - interval '2 hours', ua);
  insert into public.incident_reports (organisation_id, location_id, kind, severity, title, reported_by)
  values (org_a, loc, 'other', 'medium', 'ACP issue', ua);

  -- Two items that are theirs although they hold no manage permission: an issue given to them, and
  -- a stocktake they started
  insert into public.incident_reports (organisation_id, location_id, kind, severity, title, reported_by)
  values (org_a, loc, 'other', 'medium', 'ACP issue for us', ua);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  update public.incident_reports set assigned_to = us where organisation_id = org_a and title = 'ACP issue for us';
  insert into public.st_stocktakes (organisation_id, location_id, started_by, started_at)
  values (org_a, loc, us, now() - interval '20 hours');

  -- P0 Someone who may not review refusals: the refusals log is never opened; for the owner it is.
  --    Runs first, because a lock lasts until the end of the transaction.
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform count(*) from private.action_items_for(org_a, null);
  reset role;
  if exists (select 1 from pg_locks where pid = pg_backend_pid() and relation = 'public.fnb_refusals'::regclass) then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P0 the refusals log was opened for a person who may not see it';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform count(*) from private.action_items_for(org_a, null);
  reset role;
  if not exists (select 1 from pg_locks where pid = pg_backend_pid() and relation = 'public.fnb_refusals'::regclass) then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P0 the refusals log was not opened for the owner';
  end if;
  passed := passed + 1;

  -- P1 person_module_ok: the same answer as before for every person, business and module
  select count(*), count(*) filter (where private.person_module_ok(o, x, key)) into total, n
  from unnest(users) x cross join unnest(array[org_a, org_b]) o cross join public.modules;
  select count(*) into diffs
  from unnest(users || gen_random_uuid()) x cross join unnest(array[org_a, org_b]) o
  cross join (select key from public.modules union all select 'no-such-module' union all select null) md(key)
  where private.person_module_ok(o, x, md.key) is distinct from pg_temp.o_person_module_ok(o, x, md.key);
  if diffs <> 0 then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P1 % module answers differ', diffs;
  end if;
  if n = 0 or n = total then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P1 fixture gives only one answer (% of %)', n, total;
  end if;
  passed := passed + 1;

  -- P2 The same with the person suspended
  update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = us;
  select count(*) into diffs from public.modules md
  where private.person_module_ok(org_a, us, md.key) is distinct from pg_temp.o_person_module_ok(org_a, us, md.key);
  update public.memberships set status = 'active' where organisation_id = org_a and user_id = us;
  if diffs <> 0 then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P2 % module answers differ for a suspended person', diffs;
  end if;
  passed := passed + 1;

  -- P3 Each kind asked for alone gives exactly its rows of the whole list, and together they are
  --    the whole list, for every caller (the kinds are the quoted words in the function itself)
  select array_agg(distinct m[1]) into kinds
  from pg_proc p cross join lateral regexp_matches(p.prosrc, '''([a-z_0-9]+)''', 'g') m
  where p.oid = 'private.action_items_for(uuid, text[])'::regprocedure;
  foreach u in array users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select coalesce(jsonb_agg(to_jsonb(i)), '[]') into v_all from private.action_items_for(org_a, null) i;
    total := 0;
    foreach k in array kinds loop
      select coalesce(jsonb_agg(to_jsonb(i)), '[]') into v_part from private.action_items_for(org_a, array[k]) i;
      total := total + jsonb_array_length(v_part);
      if exists (
        (select x from jsonb_array_elements(v_part) x
         except all select x from jsonb_array_elements(v_all) x where x ->> 'kind' = k)
        union all
        (select x from jsonb_array_elements(v_all) x where x ->> 'kind' = k
         except all select x from jsonb_array_elements(v_part) x)) then
        raise exception 'ACTION CENTRE PARTS TEST FAILED: P3 kind % differs for caller %', k, u;
      end if;
    end loop;
    reset role;
    whole := jsonb_array_length(v_all);
    if total <> whole then
      raise exception 'ACTION CENTRE PARTS TEST FAILED: P3 kinds add up to % of % rows for caller %', total, whole, u;
    end if;
    if u = ua and (select count(distinct x ->> 'kind') from jsonb_array_elements(v_all) x) < 3 then
      raise exception 'ACTION CENTRE PARTS TEST FAILED: P3 fixture gives the owner too few kinds: %', v_all;
    end if;
  end loop;
  passed := passed + 1;

  -- P4 Another business: nothing, for a signed-in person of A asking for B and the reverse
  foreach u in array users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from private.action_items_for(case when u = ub then org_a else org_b end, null);
    reset role;
    if n <> 0 then
      raise exception 'ACTION CENTRE PARTS TEST FAILED: P4 caller % reads % rows of another business', u, n;
    end if;
  end loop;
  passed := passed + 1;

  -- P5 action_items keeps its order: most urgent first, then by due time, undated last
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from (
    select i.severity, i.due_at, lag(i.severity) over w as s0, lag(i.due_at) over w as d0, i.o
    from public.action_items(org_a) with ordinality i(kind, severity, title, detail, due_at, link, ref_id, location_id, o)
    window w as (order by i.o)) x
  where x.s0 > x.severity or (x.s0 = x.severity and x.o > 1 and coalesce(x.d0, 'infinity') > coalesce(x.due_at, 'infinity'));
  reset role;
  if n <> 0 then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P5 % rows out of order', n;
  end if;
  passed := passed + 1;

  -- P6 Security settings and grants unchanged
  select count(*) into n from pg_proc
  where (oid in ('private.person_module_ok(uuid, uuid, text)'::regprocedure,
                 'private.rls_manageable_members(text)'::regprocedure)
         and prosecdef and proconfig @> array['search_path=""'])
     or (oid in ('private.action_items_for(uuid, text[])'::regprocedure, 'public.action_items(uuid)'::regprocedure)
         and not prosecdef and proconfig @> array['search_path=""']);
  if n <> 4
     or has_function_privilege('authenticated', 'private.person_module_ok(uuid, uuid, text)', 'execute')
     or has_function_privilege('anon', 'private.rls_manageable_members(text)', 'execute')
     or has_function_privilege('anon', 'private.action_items_for(uuid, text[])', 'execute')
     or has_function_privilege('anon', 'public.action_items(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'private.rls_manageable_members(text)', 'execute')
     or not has_function_privilege('authenticated', 'private.action_items_for(uuid, text[])', 'execute')
     or not has_function_privilege('authenticated', 'public.action_items(uuid)', 'execute') then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P6 security settings or grants changed (% of 4)', n;
  end if;
  passed := passed + 1;

  -- P7 An item that is theirs still shows without the manage permission
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, null) i
  where (i.kind = 'incident_open' and i.title = 'ACP issue for us') or i.kind = 'stocktake_open';
  reset role;
  if n <> 2 then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P7 % of 2 own items shown without the manage permission', n;
  end if;
  passed := passed + 1;

  -- P8 No IF is stricter than its list: each module or permission it asks for is also a condition of
  --    the list's own query (written "and <condition>")
  select count(*), string_agg(b.m[1] || ': ' || c, '; ')
           filter (where strpos(b.m[2], ' and ' || c) = 0)
    into n, k
  from pg_proc p
  cross join lateral regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g') src
  cross join lateral regexp_matches(src, ' if ([^;]*?) then return query (.*?); end if;', 'g') b(m)
  cross join lateral regexp_split_to_table(b.m[1], ' and ') c
  where p.oid = 'private.action_items_for(uuid, text[])'::regprocedure and c ~ '^\(?v_(m|p|can)_';
  if n < 60 or k is not null then
    raise exception 'ACTION CENTRE PARTS TEST FAILED: P8 of % conditions, stricter than the list: %', n, k;
  end if;
  passed := passed + 1;

  raise exception 'ACTION CENTRE PARTS TESTS PASSED (%/9)', passed;
end
$t$;
