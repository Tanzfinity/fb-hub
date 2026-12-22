-- Taventra Hub · Action Centre, notifications and search for people whose home is a department
-- (migrations 20261222230000 to 20261222230030). A department manager sees only their departments'
-- work; everyone else sees exactly what they saw. Self-rolling-back.
-- success → "DEPARTMENT ACTION CENTRE TESTS PASSED (14/18)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- owner, duty manager, kitchen, bar, maintenance, spa, kitchen+bar, kitchen at site 2, whole-property
  -- supervisor, bar supervisor, team member, other business
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  uv uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  everyone uuid[]; u uuid; org uuid; org_x uuid; loc uuid; loc2 uuid;
  d_k uuid; d_b uuid; d_m uuid; d_s uuid; d_k2 uuid;
  t_bar uuid; t_bar_mine uuid; t_kit uuid; t_none uuid; t_made uuid; j_urgent uuid; j_given uuid; j_new uuid; i_bar uuid;
  tr uuid; ap uuid; st_open uuid; loc3 uuid; d_3 uuid; j3 uuid; c3 uuid; c1 uuid; case_no int; v_mem uuid;
  passed int := 0; n int; kinds text[]; ok boolean; v_def text; v_missing text; v_level text; v_scoped boolean;
begin
  everyone := array[uo, ud, uk, ub, um, us, u2, uk2, uw, uv, ut, ux];
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dac-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(everyone) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org from public.create_organisation('DAC Org', 'dac-' || sfx, '{hotel}', 'Site 1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_x from public.create_organisation('DAC Other', 'dac-x-' || sfx, '{hotel}', 'Site X');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  -- Every available module granted and on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, key from public.modules where status = 'available' on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site 2') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into d_k;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into d_b;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Repairs', 'maintenance') returning id into d_m;
  -- The spa has a name that says nothing: it is recognised by the spa settings only.
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Garden rooms', 'other') returning id into d_s;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Kitchen', 'kitchen') returning id into d_k2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ud, 'duty_manager'), (uk, 'department_manager'), (ub, 'department_manager'),
      (um, 'department_manager'), (us, 'department_manager'), (u2, 'department_manager'), (uk2, 'department_manager'),
      (uw, 'supervisor'), (uv, 'supervisor'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, x.l, x.d from (values (ud, loc, null::uuid), (uk, loc, d_k), (ub, loc, d_b), (um, loc, d_m), (us, loc, d_s),
      (u2, loc, d_k), (u2, loc, d_b), (uk2, loc2, d_k2), (uw, loc, null), (uv, loc, d_b), (ut, loc, d_k)) x(u, l, d)
  join public.memberships m on m.organisation_id = org and m.user_id = x.u;
  insert into public.spa_settings (location_id, organisation_id, department_id) values (loc, org, d_s)
  on conflict (location_id) do update set department_id = excluded.department_id;

  -- Overdue tasks: the bar's, the bar's given to the kitchen manager, the kitchen's, no department,
  -- and the bar's written by the kitchen manager.
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at) values (org, loc, d_b, 'Dac bar task', now() - interval '1 hour') returning id into t_bar;
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at, assignee_id) values (org, loc, d_b, 'Dac bar task for the chef', now() - interval '1 hour', uk) returning id into t_bar_mine;
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at) values (org, loc, d_k, 'Dac kitchen task', now() - interval '1 hour') returning id into t_kit;
  insert into public.tasks (organisation_id, location_id, title, due_at) values (org, loc, 'Dac property task', now() - interval '1 hour') returning id into t_none;
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at, created_by) values (org, loc, d_b, 'Dac bar task written by the chef', now() - interval '1 hour', uk) returning id into t_made;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, title, reported_by)
  values (org, loc, d_b, 'other', 'Dac bar issue', uk) returning id into i_bar;
  insert into public.mt_jobs (organisation_id, location_id, title, priority, reported_by) values (org, loc, 'Dac boiler', 'urgent', uo) returning id into j_urgent;
  insert into public.mt_jobs (organisation_id, location_id, title, priority, reported_by) values (org, loc, 'Dac fryer', 'urgent', uo) returning id into j_given;
  insert into public.st_items (organisation_id, location_id, name, on_hand, reorder_level) values (org, loc, 'Dac flour', 0, 5);
  insert into public.suppliers (organisation_id, name) values (org, 'Dac foods');
  insert into public.reg_licences (organisation_id, location_id, type, reference, expires_on)
  values (org, loc, 'premises', 'Dac premises', current_date + 10);
  insert into public.st_stocktakes (organisation_id, location_id, status, started_by, started_at)
  values (org, loc, 'in_progress', us, now() - interval '20 hours') returning id into st_open;
  insert into public.spa_treatments (organisation_id, location_id, name, minutes) values (org, loc, 'Dac massage', 60) returning id into tr;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id, starts_at, ends_at, status, clash, guest_name)
  values (org, loc, d_s, tr, (select m.id from public.memberships m where m.organisation_id = org and m.user_id = us), now() + interval '2 days', now() + interval '2 days 1 hour', 'booked', true, 'Test Guest')
  returning id into ap;

  create temp table dac_items on commit drop as select null::uuid as person, c.* from private.action_centre_for(null, null) c with no data;
  create temp table dac_raw on commit drop as select null::uuid as person, i.* from private.action_items_for(null, null) i with no data;
  create temp table dac_hits on commit drop as select null::uuid as person, s.* from public.search_workspace(null, '') s with no data;
  grant all on dac_items, dac_raw, dac_hits to authenticated;
  -- An item given to someone in the Action Centre: the owner hands the fryer to the kitchen manager.
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.set_action_item(org, 'maintenance_urgent', j_given, 'assign', uk);
  reset role;
  foreach u in array everyone loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into dac_items select u, c.* from public.action_centre(org) c;
    insert into dac_raw select u, i.* from private.action_items_for(org, null) i;
    insert into dac_hits select u, s.* from public.search_workspace(org, 'dac') s;
    reset role;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- D1 another department's records are not listed: the kitchen manager and the bar's task, issue, spa and licence
  select array_agg(distinct kind order by kind) into kinds from dac_items where person = uk
    and (ref_id in (t_bar, t_made, i_bar, j_urgent, ap) or kind like 'spa%' or kind = 'reg_licence_due');
  if kinds is not null then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D1 kitchen manager sees %', kinds; end if;
  select count(*) into n from dac_items where person = ub and ref_id in (t_kit, j_urgent, ap);
  if n <> 0 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D1 bar manager sees % other item(s)', n; end if;
  passed := passed + 1;

  -- D2 their own department's records, whole-property ones and those given to them are listed
  select count(distinct ref_id) into n from dac_items where person = uk and ref_id in (t_kit, t_none, t_bar_mine, j_given);
  if n <> 4 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D2 kitchen manager sees % of 4', n; end if;
  select count(*) into n from dac_items where person = uk and kind = 'stock_low';
  if n <> 1 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D2 kitchen stock (%)', n; end if;
  passed := passed + 1;

  -- D3 repairs are maintenance's, and nothing else is
  if not exists (select 1 from dac_items where person = um and ref_id = j_urgent)
     or exists (select 1 from dac_items where person = um and (kind in ('stock_low', 'stocktake_open', 'reg_licence_due') or kind like 'spa%' or ref_id in (t_bar, t_kit, i_bar))) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D3 maintenance manager';
  end if;
  passed := passed + 1;

  -- D4 the spa's items go to the department in the spa settings, whatever its name; a stocktake they
  --    left open is theirs
  if not exists (select 1 from dac_items where person = us and kind = 'spa_clash' and ref_id = ap)
     or not exists (select 1 from dac_items where person = us and ref_id = st_open)
     or exists (select 1 from dac_items where person = us and kind in ('stock_low', 'maintenance_urgent')) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D4 spa manager';
  end if;
  update public.spa_settings set department_id = null where location_id = loc;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where kind like 'spa%';
  reset role;
  if n <> 0 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D4 spa not linked but % item(s)', n; end if;
  update public.spa_settings set department_id = d_s where location_id = loc;
  passed := passed + 1;

  -- D5 two departments: both, and nothing else; the same kind at another property is not theirs
  if (select count(distinct ref_id) from dac_items where person = u2 and ref_id in (t_kit, t_bar, i_bar)) <> 3
     or exists (select 1 from dac_items where person = u2 and (ref_id = j_urgent or kind like 'spa%')) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D5 two departments';
  end if;
  if exists (select 1 from dac_items where person = uk2 and location_id = loc) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D5 kitchen at site 2 sees site 1';
  end if;
  passed := passed + 1;

  -- D6 everyone else has exactly the unfiltered list; department people have a part of it
  foreach u in array array[uo, ud, uw, ut, ux] loop
    select count(*) into n from (
      (select kind, base_severity, title, detail, due_at, link, ref_id, location_id from dac_items where person = u
       except all select kind, severity, title, detail, due_at, link, ref_id, location_id from dac_raw where person = u)
      union all
      (select kind, severity, title, detail, due_at, link, ref_id, location_id from dac_raw where person = u
       except all select kind, base_severity, title, detail, due_at, link, ref_id, location_id from dac_items where person = u)) d;
    if n <> 0 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D6 % row(s) differ for %', n, u; end if;
  end loop;
  if (select count(*) from dac_items where person = uo and ref_id in (t_bar, t_kit, t_none, i_bar, j_urgent, ap, st_open)) <> 7
     or (select count(*) from dac_items where person = uw and ref_id in (t_bar, t_kit)) <> 2
     or exists (select 1 from dac_items where person = ux) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D6 owner, whole-property supervisor or other business';
  end if;
  passed := passed + 1;

  -- D7 every kind the Action Centre can return is in the list, once: a new kind needs a line there
  select prosrc into v_def from pg_proc where oid = 'private.action_items_for(uuid, text[])'::regprocedure;
  with named as (
    select (regexp_matches(v_def, '''([a-z_]+)'' = any \(p_kinds\)', 'g'))[1] as k
    union select (regexp_matches(a[1], '''([a-z_]+)''', 'g'))[1]
          from regexp_matches(v_def, 'p_kinds && array\[([^\]]*)\]', 'g') a
    union select (regexp_matches(v_def, 'union all\s+(?:--[^\n]*\n\s*)*select ''([a-z_]+)''', 'g'))[1]
    union select k.kind from private.action_kind_modules k
    union select o from unnest(private.action_operational_kinds()) o
    union select (regexp_matches(p.prosrc, '''(spa_[a-z_]+)''(?:::text)?, a\.id', 'g'))[1]
          from pg_proc p where p.oid = 'private.spa_attention(uuid, timestamptz)'::regprocedure)
  select string_agg(k, ', '), (select count(*) from named) into v_missing, n
  from named where k not in (select kind from private.action_kind_departments());
  if v_missing is not null or n < 55 then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D7 % kinds read; no line in private.action_kind_departments() for: %', n, v_missing;
  end if;
  if exists (select 1 from private.action_kind_departments() group by kind having count(*) > 1)
     or exists (select 1 from private.action_kind_departments() k, unnest(k.departments) d
                where d not in ('kitchen', 'foh', 'bar', 'housekeeping', 'events', 'maintenance', 'management', 'reception', 'other',
                                'mine', 'team', 'tagged', 'everyone', 'check', 'fallback', 'spa', 'rooms', 'therapist')) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D7 a kind is listed twice or has an unknown department';
  end if;
  passed := passed + 1;

  -- D8 whose home is a department: the same answer as private.workspace_level, less whole-property people
  foreach u in array everyone loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    v_level := private.workspace_level(org);
    v_scoped := exists (select 1 from private.my_department_scope(org));
    if v_scoped <> (v_level = 'department' and u <> uw) or v_scoped <> (u = any (array[uk, ub, um, us, u2, uk2, uv])) then
      raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D8 level % scoped %', v_level, v_scoped;
    end if;
  end loop;
  -- an archived department is no longer theirs
  update public.departments set archived_at = now() where id = d_b;
  select array_agg(distinct kind) into kinds from private.person_department_scope(org, u2);
  if kinds is distinct from array['kitchen']
     or (select array_agg(kind) from private.person_department_scope(org, ub)) is distinct from array['none'] then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D8 archived department (%)', kinds;
  end if;
  update public.departments set archived_at = null where id = d_b;
  passed := passed + 1;

  -- D9 an item they cannot see cannot be taken or snoozed
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.set_action_item(org, 'maintenance_urgent', j_urgent, 'take');
  exception when others then ok := sqlerrm like 'This item is no longer open%';
  end;
  if not ok then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D9 took a hidden item'; end if;
  reset role;
  passed := passed + 1;

  -- D10 a new repair tells maintenance and the owner (managers with the permission), not the other departments
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, title, priority, reported_by) values (org, loc, 'Dac leak', 'urgent', ut) returning id into j_new;
  if (select array_agg(recipient_id order by recipient_id) from public.notifications where link like '%/maintenance/' || j_new)
     is distinct from (select array_agg(x order by x) from unnest(array[uo, um]) x) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D10 repair recipients';
  end if;
  passed := passed + 1;

  -- D11 a food safety action tells the kitchen and the bar, not maintenance or the spa
  perform private.fs_open_action(org, loc, 'manual', gen_random_uuid(), 'Dac fridge at 9 °C', '');
  if exists (select 1 from public.notifications where title = 'Dac fridge at 9 °C' and recipient_id in (um, us, uk2, ut))
     or (select count(*) from public.notifications where title = 'Dac fridge at 9 °C' and recipient_id in (uo, uk, ub, u2)) <> 4 then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D11 food safety recipients';
  end if;
  -- an item kind with no line reaches no department manager, and everyone else as before
  if (select array_agg(x order by x) from private.members_to_tell(org, 'actions.resolve', loc, 'not_a_kind') x)
     is distinct from (select array_agg(x order by x) from private.members_with_permission(org, 'actions.resolve', loc) x
                       where not exists (select 1 from private.person_department_scope(org, x))) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D11 unknown kind';
  end if;
  perform set_config('request.jwt.claims', '', true);
  passed := passed + 1;

  -- D12 search: other departments' repairs, stock, suppliers and licences are not found
  if exists (select 1 from dac_hits where person = uk and title in ('Dac boiler', 'premises'))
     or (select count(*) from dac_hits where person = uk and title in ('Dac flour', 'Dac foods')) <> 2
     or exists (select 1 from dac_hits where person = um and title in ('Dac flour', 'Dac foods', 'premises'))
     or not exists (select 1 from dac_hits where person = um and title = 'Dac boiler') then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D12 search by department';
  end if;
  if (select count(*) from dac_hits where person = uo and title in ('Dac boiler', 'Dac flour', 'Dac foods', 'premises')) <> 4 then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D12 owner search';
  end if;
  passed := passed + 1;

  -- D13 grants: nobody can read another person's departments, and anonymous visitors nothing
  if has_function_privilege('authenticated', 'private.person_department_scope(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.members_to_tell(uuid, text, uuid, text)', 'execute')
     or has_function_privilege('anon', 'private.my_department_scope(uuid)', 'execute')
     or has_function_privilege('anon', 'private.action_items_scoped(uuid, text[])', 'execute')
     or has_function_privilege('anon', 'public.action_centre(uuid)', 'execute') then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D13 grants';
  end if;
  passed := passed + 1;

  -- D14 a kind with no line is hidden from department managers and still shown to the owner
  v_def := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  execute replace(v_def, '''stock_low''', '''stock_low_renamed''');
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where kind = 'stock_low';
  reset role;
  if n <> 0 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D14 shown to the kitchen manager'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where kind = 'stock_low';
  reset role;
  if n <> 1 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D14 hidden from the owner'; end if;
  passed := passed + 1;

  execute v_def;

  -- D15 fails closed: a department manager left with no working department (archived department,
  --     archived property, no assignment) sees only what is theirs, and is not told of shared alerts
  select id into v_mem from public.memberships where organisation_id = org and user_id = ub;
  insert into public.action_item_states (organisation_id, kind, ref_id, title, owner_id)
  values (org, 'maintenance_urgent', j_new, 'Dac leak', ub);
  insert into public.locations (organisation_id, name) values (org, 'Site 3') returning id into loc3;
  for case_no in 1..3 loop
    if case_no = 1 then
      update public.departments set archived_at = now() where id = d_b;
    elsif case_no = 2 then
      update public.departments set archived_at = null where id = d_b;
      insert into public.departments (organisation_id, location_id, name, kind) values (org, loc3, 'Bar', 'bar') returning id into d_3;
      delete from public.employee_assignments where membership_id = v_mem;
      insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, v_mem, loc3, d_3);
      update public.locations set archived_at = now() where id = loc3;
    else
      delete from public.employee_assignments where membership_id = v_mem;
      delete from public.departments where id = d_3;
      update public.locations set archived_at = null where id = loc3;
    end if;
    if (select array_agg(kind) from private.person_department_scope(org, ub)) is distinct from array['none'] then
      raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D15 case % has no closed scope', case_no;
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select array_agg(distinct i.kind) into kinds from public.action_centre(org) i
    join private.action_kind_departments() k on k.kind = i.kind
    where not k.departments && array['mine', 'team', 'everyone'] and i.ref_id <> j_new;
    select count(*) into n from public.search_workspace(org, 'dac') where title in ('Dac boiler', 'Dac flour', 'Dac foods', 'premises');
    reset role;
    if kinds is not null or n <> 0 then
      raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D15 case % sees % and finds % record(s)', case_no, kinds, n;
    end if;
    if ub in (select private.members_to_tell(org, 'actions.resolve', null, 'corrective_action')) then
      raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D15 case % is told', case_no;
    end if;
    -- while the property is one they still belong to, an item given to them shows
    if case_no = 1 then
      perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select count(*) into n from public.action_centre(org) where ref_id = j_new;
      reset role;
      if n <> 1 then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D15 given item lost'; end if;
    end if;
  end loop;
  -- staff keep the unfiltered list even with no assignment
  delete from public.employee_assignments where membership_id = (select id from public.memberships where organisation_id = org and user_id = ut);
  if exists (select 1 from private.person_department_scope(org, ut)) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D15 staff scoped';
  end if;
  passed := passed + 1;

  -- D16 a safety item is never left with nobody: with no maintenance or food department at the
  --     property, its other department managers see it and are told, as before
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, title, priority, reported_by) values (org, loc2, 'Dac site 2 leak', 'urgent', uo) returning id into j3;
  insert into public.reg_licences (organisation_id, location_id, type, reference, expires_on) values (org, loc2, 'premises', 'Dac site 2', current_date + 10);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc3, 'Rooms', 'housekeeping') returning id into d_3;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, v_mem, loc3, d_3);
  c3 := private.fs_open_action(org, loc3, 'manual', gen_random_uuid(), 'Dac site 3 fridge', '');
  c1 := private.fs_open_action(org, loc, 'manual', gen_random_uuid(), 'Dac site 1 fridge', '');
  if not exists (select 1 from public.notifications where recipient_id = uk2 and link like '%/maintenance/' || j3)
     or not exists (select 1 from public.notifications where recipient_id = ub and title = 'Dac site 3 fridge')
     or exists (select 1 from public.notifications where recipient_id in (um, us, ub) and title = 'Dac site 1 fridge') then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D16 who is told';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uk2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where ref_id = j3;
  ok := exists (select 1 from public.search_workspace(org, 'dac site 2') where kind = 'maintenance')
        and not exists (select 1 from public.action_centre(org) where kind in ('reg_licence_due', 'audit_due', 'mlaw_drill_due'));
  reset role;
  if n <> 1 or not ok then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D16 repair at site 2 (%)', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where ref_id = c3;
  ok := not exists (select 1 from public.action_centre(org) where ref_id = c1);
  reset role;
  if n <> 1 or not ok then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D16 food safety at site 3 (%)', n; end if;
  passed := passed + 1;

  -- D17 a business-wide maintenance department covers every property; an archived one covers none
  insert into public.departments (organisation_id, location_id, name, kind) values (org, null, 'Estates', 'maintenance') returning id into d_3;
  perform set_config('request.jwt.claims', json_build_object('sub', uk2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where ref_id = j3;
  reset role;
  if n <> 0 or uk2 in (select private.members_to_tell(org, 'maintenance.manage', loc2, 'maintenance_urgent')) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D17 business-wide department';
  end if;
  update public.departments set archived_at = now() where id = d_3;
  set local role authenticated;
  select count(*) into n from public.action_centre(org) where ref_id = j3;
  reset role;
  if n <> 1 or uk2 not in (select private.members_to_tell(org, 'maintenance.manage', loc2, 'maintenance_urgent')) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D17 archived department';
  end if;
  passed := passed + 1;

  -- D18 a checklist with no department: every department manager at the property keeps it (one with a
  --     department is in checklist_departments_test); an out-of-range reading given to someone shows
  --     for them
  if exists (select 1 from private.action_kind_departments() where kind like 'checklist%' and departments <> array['check']) then
    raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D18 checklists not looked up';
  end if;
  insert into public.checklist_templates (organisation_id, location_id, name, category, frequency, due_time)
  values (org, loc, 'Dac opening', 'opening', 'daily', '00:00') returning id into c3;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org, c3, 1) returning id into j3;
  update public.checklist_templates set current_version_id = j3 where id = c3;
  insert into public.action_item_states (organisation_id, kind, ref_id, title, owner_id) values (org, 'corrective_action', c1, 'Dac site 1 fridge', us);
  foreach u in array array[us, um, uk] loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) filter (where kind = 'checklist_overdue' and title = 'Dac opening') into n from public.action_centre(org);
    ok := exists (select 1 from public.action_centre(org) where ref_id = c1);
    reset role;
    if n <> 1 or ok <> (u in (us, uk)) then raise exception 'DEPARTMENT ACTION CENTRE TEST FAILED: D18 % checklist(s), reading %', n, ok; end if;
  end loop;
  passed := passed + 1;

  raise exception 'DEPARTMENT ACTION CENTRE TESTS PASSED (%/18)', passed;
end $t$;
