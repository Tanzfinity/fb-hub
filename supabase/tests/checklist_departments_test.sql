-- Taventra Hub · Checklists with a department (migrations 20261223200000 to 20261223200020): who may
-- name which department, and whose alerts a checklist appears in. Self-rolling-back.
-- success → "CHECKLIST DEPARTMENTS TESTS PASSED (14/14)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- owner, duty manager, kitchen, spa, bar, kitchen at site 2, business-wide pool team, whole-property
  -- supervisor, two team members, other business
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid();
  up uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  everyone uuid[]; managers uuid[]; u uuid; org uuid; org_x uuid; loc uuid; loc2 uuid;
  d_k uuid; d_s uuid; d_b uuid; d_k2 uuid; d_all uuid; d_old uuid; d_x uuid;
  c_kit uuid; c_spa uuid; c_none uuid; c_all uuid; c uuid; run uuid; item uuid; run_kit uuid; run_none uuid;
  ref_kit uuid; passed int := 0; n int; seen text[]; got text; msg text;
  checks jsonb := '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"°C"}]';
  days smallint[] := '{1,2,3,4,5,6,7}';
begin
  everyone := array[uo, ud, uk, us, ub, uk2, up, uw, ut, ux];
  managers := array[uk, us, ub, uk2, up];
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ckd-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(everyone) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org from public.create_organisation('CKD Org', 'ckd-' || sfx, '{hotel}', 'Site 1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_x from public.create_organisation('CKD Other', 'ckd-x-' || sfx, '{hotel}', 'Site X');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  -- Every available module granted and on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_x]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org, org_x]) o where status = 'available' on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site 2') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_x);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into d_k;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Spa', 'other') returning id into d_s;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into d_b;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Second kitchen', 'kitchen') returning id into d_k2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, null, 'Pools', 'other') returning id into d_all;
  insert into public.departments (organisation_id, location_id, name, kind, archived_at) values (org, loc, 'Old', 'other', now()) returning id into d_old;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_x, null, 'Other', 'other') returning id into d_x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ud, 'duty_manager'), (uk, 'department_manager'), (us, 'department_manager'),
      (ub, 'department_manager'), (uk2, 'department_manager'), (up, 'department_manager'), (uw, 'supervisor'),
      (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, x.l, x.d from (values (ud, loc, null::uuid), (uk, loc, d_k), (us, loc, d_s), (ub, loc, d_b),
      (uk2, loc2, d_k2), (up, loc, d_all), (uw, loc, null), (ut, loc, d_k)) x(u, l, d)
  join public.memberships m on m.organisation_id = org and m.user_id = x.u;
  if (select count(*) from unnest(managers) x where exists (select 1 from private.person_department_scope(org, x))) <> 5
     or exists (select 1 from unnest(array[uo, ud, uw, ut]) x where exists (select 1 from private.person_department_scope(org, x))) then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: fixture: whose home is a department';
  end if;
  create temp table ckd_items on commit drop as select null::uuid as person, i.kind, i.title, i.ref_id, i.location_id, i.severity, i.due_at from public.action_items(null) i with no data;
  create temp table ckd_raw on commit drop as select * from ckd_items with no data;
  grant all on ckd_items, ckd_raw to authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- C1 the template keeps the department it is saved with; a caller that names none saves none
  c_kit := public.save_checklist_template(org, null, loc, 'Ckd kitchen', null, 'opening', 'daily', days, '00:00', checks, d_k);
  c_spa := public.save_checklist_template(org, null, loc, 'Ckd spa', null, 'opening', 'daily', days, '00:00', checks, d_s);
  c_none := public.save_checklist_template(org, null, loc, 'Ckd none', null, 'opening', 'daily', days, '00:00', checks);
  c_all := public.save_checklist_template(org, null, null, 'Ckd pools', null, 'opening', 'daily', days, '00:00', checks, d_all);
  if (select array_agg(t.department_id order by t.name) from public.checklist_templates t where t.organisation_id = org and t.name like 'Ckd%')
     is distinct from array[d_k, null, d_all, d_s] then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C1 saved departments';
  end if;
  passed := passed + 1;

  -- C2 another business's department is refused, through the function and by a direct write
  begin
    perform public.save_checklist_template(org, null, loc, 'Ckd bad', null, 'opening', 'daily', days, null, checks, d_x);
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'Choose one of this business%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C2 function: %', msg; end if;
  begin
    update public.checklist_templates set department_id = d_x where id = c_none;
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'Choose one of this business%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C2 direct: %', msg; end if;
  passed := passed + 1;

  -- C3 a department at another property is refused, also when only the property changes
  begin
    update public.checklist_templates set department_id = d_k2 where id = c_none;
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'That department is not at the chosen property%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C3 department: %', msg; end if;
  begin
    update public.checklist_templates set location_id = loc2 where id = c_kit;
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'That department is not at the chosen property%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C3 property: %', msg; end if;
  passed := passed + 1;

  -- C4 a checklist for every property: only a department that covers every property
  begin
    update public.checklist_templates set department_id = d_k where id = c_all;
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'A checklist for every property%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C4 %', msg; end if;
  passed := passed + 1;

  -- C5 an archived department cannot be chosen
  begin
    update public.checklist_templates set department_id = d_old where id = c_none;
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  if msg not like 'That department is archived%' then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C5 %', msg; end if;
  reset role;
  passed := passed + 1;

  -- C6 the permission is the existing one: a team member cannot choose a department
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.checklist_templates set department_id = d_b where id = c_none;
  get diagnostics n = row_count;
  begin
    perform public.save_checklist_template(org, c_none, loc, 'Ckd none', null, 'opening', 'daily', days, '00:00', checks, d_b,
      (select updated_at from public.checklist_templates where id = c_none));
    msg := 'accepted';
  exception when others then msg := sqlerrm; end;
  reset role;
  if n <> 0 or msg = 'accepted' or has_function_privilege('anon', 'public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb, uuid, timestamptz)', 'execute') then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C6 team member: % row(s), %', n, msg;
  end if;
  passed := passed + 1;

  -- C7 overdue: a checklist with a department is listed for that department only; one without, for all
  foreach u in array everyone loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into ckd_items select u, i.kind, i.title, i.ref_id, i.location_id, i.severity, i.due_at from public.action_items(org) i;
    insert into ckd_raw select u, i.kind, i.title, i.ref_id, i.location_id, i.severity, i.due_at from private.action_items_for(org, null) i;
    reset role;
  end loop;
  select string_agg(x.k || ':' || coalesce(l.t, '-'), ' ' order by x.k) into got
  from (values ('bar', ub), ('kitchen', uk), ('pools', up), ('spa', us)) x(k, p)
  left join lateral (select string_agg(substr(i.title, 5), ',' order by i.title) as t from ckd_items i
                     where i.person = x.p and i.kind = 'checklist_overdue' and i.location_id = loc) l on true;
  if got is distinct from 'bar:none kitchen:kitchen,none pools:none,pools spa:none,spa' then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C7 %', got;
  end if;
  passed := passed + 1;

  -- C8 owners, duty managers, whole-property people and staff: exactly the unfiltered list, with every
  --    checklist; another business: nothing
  foreach u in array array[uo, ud, uw, ut, ux] loop
    select count(*) into n from (
      (select * from ckd_items where person = u except all select * from ckd_raw where person = u)
      union all (select * from ckd_raw where person = u except all select * from ckd_items where person = u)) d;
    if n <> 0 then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C8 % row(s) differ', n; end if;
    select count(*) into n from ckd_items where person = u and kind = 'checklist_overdue' and location_id = loc;
    if n <> (case when u = ux then 0 else 4 end) then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C8 % checklist(s)', n; end if;
  end loop;
  passed := passed + 1;

  -- C9 an overdue checklist given to someone shows for them, whichever department it names
  select ref_id into ref_kit from ckd_items where person = uo and title = 'Ckd kitchen' and kind = 'checklist_overdue';
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.set_action_item(org, 'checklist_overdue', ref_kit, 'assign', ub);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select array_agg(title order by title) into seen from public.action_centre(org) where kind = 'checklist_overdue';
  reset role;
  if seen is distinct from array['Ckd kitchen', 'Ckd none'] then raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C9 %', seen; end if;
  delete from public.action_item_states where organisation_id = org and ref_id = ref_kit;
  passed := passed + 1;

  -- C10 opening and completing is unchanged: the bar manager opens and completes the kitchen's checklist.
  --     Its reading out of range is told to the kitchen, the owner and the duty manager.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  foreach c in array array[c_kit, c_none] loop
    set local role authenticated;
    insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
    select org, loc, t.id, t.current_version_id, private.org_today(org) from public.checklist_templates t where t.id = c returning id into run;
    select i.id into item from public.checklist_items i join public.checklist_templates t on t.current_version_id = i.version_id where t.id = c;
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at, comment)
    values (gen_random_uuid(), org, run, item, case when c = c_kit then 11 else 12 end, now(), 'Ckd');
    update public.checklist_runs set status = 'completed' where id = run;
    reset role;
    if c = c_kit then run_kit := run; else run_none := run; end if;
  end loop;
  if (select status from public.checklist_runs where id = run_kit) <> 'completed' then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C10 not completed';
  end if;
  if exists (select 1 from unnest(managers) m where (m = uk) <> exists (
               select 1 from public.notifications x where x.recipient_id = m and x.body like 'Fridge: 11%'))
     or exists (select 1 from private.members_with_permission(org, 'actions.resolve', loc) m
                where m <> all (managers) and not exists (select 1 from public.notifications x where x.recipient_id = m and x.body like 'Fridge: 11%'))
     or not exists (select 1 from public.notifications x where x.recipient_id = uo and x.body like 'Fridge: 11%') then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C10 who was told';
  end if;
  passed := passed + 1;

  -- C11 no department: the reading is told to exactly the people it was before (never the person who
  --     recorded it). With one: its managers and everyone whose home is not a department.
  if (select array_agg(x.recipient_id order by x.recipient_id) from public.notifications x where x.organisation_id = org and x.body like 'Fridge: 12%')
     is distinct from (select array_agg(m order by m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m where m <> ub) then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C11 who was told';
  end if;
  foreach c in array array[c_kit, c_spa, c_all] loop
    if (select array_agg(m order by m) from private.members_to_tell_checklist(org, c, loc) m)
       is distinct from (select array_agg(m order by m) from private.members_with_permission(org, 'actions.resolve', loc) m
                         where m <> all (managers) or m = (case c when c_kit then uk when c_spa then us else up end)) then
      raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C11 recipients of a checklist with a department';
    end if;
  end loop;
  -- nobody outside the business can ask which checklists belong elsewhere
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  if exists (select 1 from private.checklists_elsewhere(org, array[d_b])) then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C11 another business reads checklist ids';
  end if;
  passed := passed + 1;

  -- C12 countersign: the kitchen's for the kitchen, the one without a department for all, both for the owner
  foreach u in array array[uk, us, up, uo] loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select array_agg(i.title order by i.title) into seen from public.action_centre(org) i where i.kind = 'checklist_countersign';
    reset role;
    if seen is distinct from (case when u in (uk, uo) then array['Ckd kitchen', 'Ckd none'] else array['Ckd none'] end) then
      raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C12 %', seen;
    end if;
  end loop;
  passed := passed + 1;

  -- C13 the department is archived, or moves to another property: everyone at the property sees the
  --     alert again and is told, and the checklist can still be edited
  foreach msg in array array['archived', 'moved'] loop
    update public.departments set archived_at = case when msg = 'archived' then now() end,
      location_id = case when msg = 'moved' then loc2 else location_id end where id = d_k;
    perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.action_centre(org) i where i.kind = 'checklist_countersign' and i.ref_id = run_kit;
    reset role;
    if n <> 1 or (select array_agg(m order by m) from private.members_to_tell_checklist(org, c_kit, loc) m)
        is distinct from (select array_agg(m order by m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m) then
      raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C13 % department: % item(s)', msg, n;
    end if;
    if msg = 'archived' then
      update public.checklist_templates set department_id = d_k, location_id = loc where id = c_kit;
    end if;
  end loop;
  update public.departments set archived_at = null, location_id = loc where id = d_k;
  passed := passed + 1;

  -- C14 a deleted department leaves the checklist, without one; someone with no working department
  --     sees no checklists, as before
  delete from public.employee_assignments where department_id = d_s;
  delete from public.departments where id = d_s;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org) i where i.kind like 'checklist%';
  reset role;
  if n <> 0 or not exists (select 1 from public.checklist_templates where id = c_spa and department_id is null and organisation_id = org) then
    raise exception 'CHECKLIST DEPARTMENTS TEST FAILED: C14 % item(s)', n;
  end if;
  passed := passed + 1;

  raise exception 'CHECKLIST DEPARTMENTS TESTS PASSED (%/14)', passed;
end $t$;
