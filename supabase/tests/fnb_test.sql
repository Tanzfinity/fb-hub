-- Taventra Hub · Food & Beverage: prep list, 86 board and refusals log tests
-- Self-rolling-back. success → "FNB TESTS PASSED (n/n)". Development database only.
-- Org A: owner A; S (team member, pastry), T (team member, grill), M (manager, every department
-- at the property), V (team member at the second property only). Org B: owner B.
-- Nothing here depends on the time of day: lists are dated yesterday where timing matters.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; dp uuid; dg uuid;
  ma uuid; ms uuid; mt uuid; mm uuid; mv uuid; mb uuid;
  i_pastry uuid; i_grill uuid; i_all uuid; i_old uuid; lst uuid; lst2 uuid; tk uuid; tk_g uuid;
  e86 uuid; e86b uuid; ref uuid; ref2 uuid; ref_old uuid; nt uuid; rec uuid; rec_b uuid; sti uuid;
  rw record; v text; n int; ok boolean; passed int := 0; ts timestamptz;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fnb-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, um, uv, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('FNB Org A', 'fnb-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('FNB Org B', 'fnb-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant every available module (fixture only), then switch on the ones used here
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m cross join unnest(array[org_a, org_b]) o
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o
  cross join unnest(array['daily_operations', 'allergens', 'stock', 'reporting']) with ordinality m(m, i)
  order by i
  on conflict do nothing;

  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Pastry', 'kitchen') returning id into dp;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Grill', 'kitchen') returning id into dg;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member'), (um, 'manager'), (uv, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, ms, loc, dp), (org_a, mt, loc, dg), (org_a, mm, loc, null), (org_a, mv, loc2, null);

  -- F1 Privileges: tables are read-only to signed-in users, nothing for anon; keys and defaults
  foreach v in array array['fnb_prep_items', 'fnb_prep_lists', 'fnb_prep_tasks', 'fnb_eighty_six',
                           'fnb_refusals', 'fnb_refusal_notes'] loop
    if not has_table_privilege('authenticated', 'public.' || v, 'select')
       or has_table_privilege('authenticated', 'public.' || v, 'insert')
       or has_table_privilege('authenticated', 'public.' || v, 'update')
       or has_table_privilege('authenticated', 'public.' || v, 'delete')
       or has_table_privilege('anon', 'public.' || v, 'select') then
      raise exception 'FNB TEST FAILED: F1 table privileges on %', v;
    end if;
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relname = v and c.relrowsecurity;
    if n <> 1 then raise exception 'FNB TEST FAILED: F1 RLS off on %', v; end if;
  end loop;
  if has_function_privilege('anon', 'public.fnb_record_refusal(uuid, uuid, timestamptz, text, text, text, text, text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.fnb_eighty_six_mark(uuid, uuid, text, text, text, text, uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.fnb_build_prep_list(uuid, uuid, date, text)', 'execute')
     or has_function_privilege('authenticated', 'private.fnb_retention_sweep()', 'execute')
     or not has_function_privilege('authenticated', 'public.fnb_review_refusal(uuid, uuid)', 'execute') then
    raise exception 'FNB TEST FAILED: F1 function privileges';
  end if;
  select count(*) into n from public.permissions
  where key in ('fnb.prep', 'fnb.prep_manage', 'fnb.eighty_six', 'fnb.refusals_record', 'fnb.refusals_view')
    and module_key = 'daily_operations';
  if n <> 5 then raise exception 'FNB TEST FAILED: F1 permission keys (%)', n; end if;
  select string_agg(permission_key, ',' order by permission_key) into v from public.role_template_permissions
  where role_key = 'team_member' and permission_key like 'fnb.%';
  if v is distinct from 'fnb.eighty_six,fnb.prep,fnb.refusals_record' then
    raise exception 'FNB TEST FAILED: F1 team member defaults %', v;
  end if;
  select count(*) into n from public.role_template_permissions
  where role_key = 'manager' and permission_key like 'fnb.%';
  if n <> 5 then raise exception 'FNB TEST FAILED: F1 manager defaults %', n; end if;
  if exists (select 1 from public.role_template_permissions where role_key = 'head_chef' and permission_key = 'fnb.refusals_view')
     or not exists (select 1 from public.role_template_permissions where role_key = 'head_chef' and permission_key = 'fnb.prep_manage') then
    raise exception 'FNB TEST FAILED: F1 head chef defaults';
  end if;
  select count(*) into n from public.role_permissions rp join public.roles ro on ro.id = rp.role_id
  where ro.organisation_id = org_a and ro.key = 'team_member' and rp.permission_key like 'fnb.%';
  if n <> 3 then raise exception 'FNB TEST FAILED: F1 existing roles not updated (%)', n; end if;
  passed := passed + 1;

  -- F2 The 86 board resets at 04:00 London, including the clock-change days
  if private.fnb_next_reset('2026-12-11 23:30 Europe/London') <> '2026-12-12 04:00 Europe/London'::timestamptz
     or private.fnb_next_reset('2026-12-12 04:30 Europe/London') <> '2026-12-13 04:00 Europe/London'::timestamptz
     or private.fnb_next_reset('2026-12-12 03:59 Europe/London') <> '2026-12-12 04:00 Europe/London'::timestamptz
     or private.fnb_next_reset('2026-12-12 04:00 Europe/London') <> '2026-12-13 04:00 Europe/London'::timestamptz
     or private.fnb_next_reset('2027-03-27 23:00 Europe/London') <> '2027-03-28 03:00+00'::timestamptz
     or private.fnb_next_reset('2027-10-30 23:00 Europe/London') <> '2027-10-31 04:00+00'::timestamptz then
    raise exception 'FNB TEST FAILED: F2 next reset';
  end if;
  passed := passed + 1;

  -- F3 Prep library: managers only, at their own business; names are checked
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  i_pastry := public.fnb_prep_item_save(org_a, null, loc, 'Pastry cream', 'Pastry', 'litre', 2, dp, null, null, 1);
  i_grill := public.fnb_prep_item_save(org_a, null, loc, 'Marinated chicken', 'Grill', 'kg', 5, dg, null, null, 2);
  i_all := public.fnb_prep_item_save(org_a, null, loc, 'Chopped herbs', 'Larder', 'g', 300, null, null, null, 3);
  i_old := public.fnb_prep_item_save(org_a, null, loc, 'Old soup', null, 'litre', 4, null, null, null, 4);
  perform public.fnb_prep_item_archive(org_a, i_old, true);
  ok := false;
  begin perform public.fnb_prep_item_save(org_a, null, loc, 'X', null, 'each', 1, null, null, null, 0);
  exception when raise_exception or check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F3 one-letter name accepted'; end if;
  ok := false;
  begin perform public.fnb_prep_item_save(org_a, null, loc, 'Bad unit', null, 'bucket', 1, null, null, null, 0);
  exception when raise_exception or check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F3 unknown unit accepted'; end if;
  reset role;
  foreach v in array array[c_s, c_b] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform public.fnb_prep_item_save(org_a, null, loc, 'Sneaky item', null, 'each', 1, null, null, null, 0);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'FNB TEST FAILED: F3 non-manager saved a prep item'; end if;
  end loop;
  passed := passed + 1;

  -- F4 Build today's list: active items at par, once each
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  lst := public.fnb_build_prep_list(org_a, loc, d - 1, 'all_day');
  if public.fnb_build_prep_list(org_a, loc, d - 1, 'all_day') <> lst then
    reset role; raise exception 'FNB TEST FAILED: F4 second build made a new list';
  end if;
  select count(*) into n from public.fnb_prep_tasks where list_id = lst;
  if n <> 3 then reset role; raise exception 'FNB TEST FAILED: F4 expected 3 tasks, got %', n; end if;
  select count(*) into n from public.fnb_prep_tasks
  where list_id = lst and item_id = i_pastry and quantity = 2 and unit = 'litre' and status = 'to_do' and department_id = dp;
  if n <> 1 then reset role; raise exception 'FNB TEST FAILED: F4 task not copied at par'; end if;
  select id into tk from public.fnb_prep_tasks where list_id = lst and item_id = i_pastry;
  select id into tk_g from public.fnb_prep_tasks where list_id = lst and item_id = i_grill;
  ok := false;
  begin perform public.fnb_build_prep_list(org_a, loc, d - 1, 'brunch');
  exception when raise_exception or check_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F4 unknown period accepted'; end if;
  passed := passed + 1;

  -- F5 Department scoping: each chef sees their section's items and tasks plus unassigned ones
  for rw in select * from (values (c_s, 2, 2), (c_t, 2, 2), (c_m, 3, 3)) x(c, ni, nt) loop
    perform set_config('request.jwt.claims', rw.c, true);
    set local role authenticated;
    select count(*) into n from public.fnb_prep_items where archived_at is null;
    if n <> rw.ni then reset role; raise exception 'FNB TEST FAILED: F5 items seen % (want %)', n, rw.ni; end if;
    select count(*) into n from public.fnb_prep_tasks;
    if n <> rw.nt then reset role; raise exception 'FNB TEST FAILED: F5 tasks seen % (want %)', n, rw.nt; end if;
    select count(*) into n from public.fnb_prep_lists;
    if n <> 1 then reset role; raise exception 'FNB TEST FAILED: F5 lists seen %', n; end if;
    reset role;
  end loop;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.fnb_prep_tasks where id = tk_g;
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F5 pastry chef sees the grill task'; end if;
  passed := passed + 1;

  -- F6 Ticking: staff change status only on tasks they can see; quantities are for managers
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.fnb_prep_task_set_status(org_a, tk, 'done', 'Two batches');
  ok := false;
  begin perform public.fnb_prep_task_set_status(org_a, tk_g, 'done', null);
  exception when insufficient_privilege or no_data_found then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F6 ticked a task in another department'; end if;
  ok := false;
  begin perform public.fnb_prep_task_save(org_a, tk, lst, 'Pastry cream', 9, 'litre', null, dp);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F6 staff changed a quantity'; end if;
  ok := false;
  begin perform public.fnb_prep_task_set_status(org_a, tk, 'finished', null);
  exception when raise_exception or check_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F6 unknown status accepted'; end if;
  select count(*) into n from public.fnb_prep_tasks where id = tk and status = 'done' and done_by = us and done_at is not null and note = 'Two batches';
  if n <> 1 then raise exception 'FNB TEST FAILED: F6 done not recorded'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fnb_prep_task_save(org_a, tk_g, lst, 'Marinated chicken', 6, 'kg', mt, dg);
  perform public.fnb_prep_task_save(org_a, null, lst, 'Extra garnish', 1, 'each', null, null);
  ok := false;
  begin perform public.fnb_prep_task_save(org_a, tk_g, lst, 'Marinated chicken', 6, 'kg', mb, dg);
  exception when raise_exception or insufficient_privilege or no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F6 assigned someone from another business'; end if;
  select count(*) into n from public.fnb_prep_tasks where id = tk_g and quantity = 6 and assigned_to = mt;
  if n <> 1 then raise exception 'FNB TEST FAILED: F6 manager edit not saved'; end if;
  passed := passed + 1;

  -- F7 Prep tasks still open on yesterday's list show in the Action Centre for prep managers
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['prep_open']) a where a.ref_id = lst;
  reset role;
  if n <> 1 then raise exception 'FNB TEST FAILED: F7 prep_open missing for manager (%)', n; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['prep_open']);
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F7 prep_open shown to staff'; end if;
  passed := passed + 1;

  -- F8 Closing: a closed list is read-only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fnb_prep_list_close(org_a, lst);
  ok := false;
  begin perform public.fnb_build_prep_list(org_a, loc, d - 1, 'all_day');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F8 rebuilt a closed list'; end if;
  select count(*) into n from private.action_items_for(org_a, array['prep_open']) a where a.ref_id = lst;
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F8 closed list still in the Action Centre'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.fnb_prep_task_set_status(org_a, tk, 'to_do', null);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F8 ticked a task on a closed list'; end if;
  select count(*) into n from public.fnb_prep_lists where id = lst and status = 'closed' and closed_by = um;
  if n <> 1 then raise exception 'FNB TEST FAILED: F8 close not recorded'; end if;
  passed := passed + 1;

  -- F9 86 board: staff mark and bring back; everyone at the property sees it; duplicates refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  e86 := public.fnb_eighty_six_mark(org_a, loc, 'Sticky toffee pudding', 'kitchen', 'ran_out', 'Last portion gone', null, null);
  ok := false;
  begin perform public.fnb_eighty_six_mark(org_a, loc, 'sticky toffee pudding ', 'kitchen', 'quality', null, null, null);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F9 duplicate 86 accepted'; end if;
  ok := false;
  begin perform public.fnb_eighty_six_mark(org_a, loc, 'Chips', 'kitchen', 'bored', null, null, null);
  exception when raise_exception or check_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F9 unknown reason accepted'; end if;
  select count(*) into n from public.fnb_eighty_six
  where id = e86 and marked_by = us and expires_at = private.fnb_next_reset(marked_at) and back_at is null;
  if n <> 1 then raise exception 'FNB TEST FAILED: F9 86 not recorded with its reset time'; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.fnb_eighty_six where id = e86;
  if n <> 1 then reset role; raise exception 'FNB TEST FAILED: F9 colleague cannot see the 86'; end if;
  perform public.fnb_eighty_six_back(org_a, e86);
  e86b := public.fnb_eighty_six_mark(org_a, loc, 'Sticky toffee pudding', 'kitchen', 'supplier', null, null, null);
  reset role;
  select count(*) into n from public.fnb_eighty_six where id = e86 and back_by = ut and back_at is not null;
  if n <> 1 or e86b is null then raise exception 'FNB TEST FAILED: F9 back not recorded'; end if;
  passed := passed + 1;

  -- F10 Other properties and other businesses see nothing and cannot write
  foreach v in array array[c_v, c_b] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    select (select count(*) from public.fnb_prep_items) + (select count(*) from public.fnb_prep_lists)
         + (select count(*) from public.fnb_prep_tasks) + (select count(*) from public.fnb_eighty_six)
         + (select count(*) from public.fnb_refusals) + (select count(*) from public.fnb_refusal_notes) into n;
    if n <> 0 then reset role; raise exception 'FNB TEST FAILED: F10 outsider sees % rows', n; end if;
    ok := false;
    begin perform public.fnb_eighty_six_mark(org_a, loc, 'Fish', 'kitchen', 'ran_out', null, null, null);
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'FNB TEST FAILED: F10 outsider marked an 86'; end if;
    ok := false;
    begin perform public.fnb_eighty_six_back(org_a, e86b);
    exception when insufficient_privilege or no_data_found then ok := true; end;
    reset role;
    if not ok then raise exception 'FNB TEST FAILED: F10 outsider brought back an 86'; end if;
  end loop;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.fnb_eighty_six_back(org_b, e86b);
  exception when insufficient_privilege or no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F10 other business reached an 86 through its own id'; end if;
  passed := passed + 1;

  -- F11 Refusals: staff record and see only their own; managers see all; input is checked
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ref := public.fnb_record_refusal(org_a, loc, now() - interval '10 minutes', 'bar', 'alcohol', 'no_id', null,
                                   'Group of four, tried twice', mt);
  ok := false;
  begin perform public.fnb_record_refusal(org_a, loc, now(), 'bar', 'alcohol', 'no_id', null, repeat('x', 201), null);
  exception when raise_exception or check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F11 long description accepted'; end if;
  ok := false;
  begin perform public.fnb_record_refusal(org_a, loc, now() + interval '1 hour', 'bar', 'alcohol', 'no_id', null, null, null);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F11 future refusal accepted'; end if;
  ok := false;
  begin perform public.fnb_record_refusal(org_a, loc, now(), 'bar', 'alcohol', 'looked_shifty', null, null, null);
  exception when raise_exception or check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F11 unknown reason accepted'; end if;
  select count(*) into n from public.fnb_refusals;
  reset role;
  if n <> 1 then raise exception 'FNB TEST FAILED: F11 recorder sees % refusals', n; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ref2 := public.fnb_record_refusal(org_a, loc, now() - interval '1 hour', 'restaurant', 'alcohol', 'intoxicated', null, null, null);
  select count(*) into n from public.fnb_refusals;
  reset role;
  if n <> 1 then raise exception 'FNB TEST FAILED: F11 colleague sees another person''s refusal (%)', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.fnb_refusals;
  reset role;
  if n <> 2 then raise exception 'FNB TEST FAILED: F11 manager sees % refusals', n; end if;
  select count(*) into n from public.fnb_refusals where id = ref and recorded_by = us and witness_id = mt and reviewed_at is null;
  if n <> 1 then raise exception 'FNB TEST FAILED: F11 refusal not recorded'; end if;
  passed := passed + 1;

  -- F12 Refusals and their notes can never be changed or deleted, even by the database owner role
  ok := false;
  begin update public.fnb_refusals set reason = 'other' where id = ref;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'FNB TEST FAILED: F12 refusal updated'; end if;
  ok := false;
  begin delete from public.fnb_refusals where id = ref;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'FNB TEST FAILED: F12 refusal deleted'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin update public.fnb_refusals set reason = 'other' where id = ref;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F12 owner could update a refusal'; end if;
  passed := passed + 1;

  -- F13 Review: managers only, once; it leaves the Action Centre
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['refusal_review']) a where a.ref_id = ref;
  if n <> 1 then reset role; raise exception 'FNB TEST FAILED: F13 refusal_review missing'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['refusal_review']);
  if n <> 0 then reset role; raise exception 'FNB TEST FAILED: F13 refusal_review shown to staff'; end if;
  ok := false;
  begin perform public.fnb_review_refusal(org_a, ref);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F13 staff reviewed a refusal'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fnb_review_refusal(org_a, ref);
  ok := false;
  begin perform public.fnb_review_refusal(org_a, ref);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F13 reviewed twice'; end if;
  select count(*) into n from private.action_items_for(org_a, array['refusal_review']) a where a.ref_id = ref;
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F13 reviewed refusal still listed'; end if;
  select count(*) into n from public.fnb_refusals where id = ref and reviewed_by = um and reviewed_at is not null and reason = 'no_id';
  if n <> 1 then raise exception 'FNB TEST FAILED: F13 review not recorded'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.fnb_review_refusal(org_b, ref2);
  exception when insufficient_privilege or no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F13 other business reviewed a refusal'; end if;
  passed := passed + 1;

  -- F14 Notes: managers on any refusal, recorders on their own; append only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  nt := public.fnb_add_refusal_note(org_a, ref, 'Spoke to the team about this group.');
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.fnb_add_refusal_note(org_a, ref, 'Correction: it was three people.');
  ok := false;
  begin perform public.fnb_add_refusal_note(org_a, ref2, 'Not mine');
  exception when insufficient_privilege or no_data_found then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F14 note on someone else''s refusal'; end if;
  ok := false;
  begin perform public.fnb_add_refusal_note(org_a, ref, '');
  exception when raise_exception or check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F14 empty note accepted'; end if;
  select count(*) into n from public.fnb_refusal_notes where refusal_id = ref;
  reset role;
  if n <> 2 then raise exception 'FNB TEST FAILED: F14 recorder sees % notes', n; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.fnb_refusal_notes;
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F14 colleague sees notes on another refusal'; end if;
  ok := false;
  begin update public.fnb_refusal_notes set body = 'changed' where id = nt;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'FNB TEST FAILED: F14 note updated'; end if;
  passed := passed + 1;

  -- F15 Download log: managers may download the refusals report, staff may not
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.log_export(org_a, 'refusals', jsonb_build_object('format', 'csv', 'rows', 2));
  reset role;
  select count(*) into n from public.audit_logs where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'refusals';
  if n <> 1 then raise exception 'FNB TEST FAILED: F15 refusals download not logged'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'refusals', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F15 staff downloaded refusals'; end if;
  passed := passed + 1;

  -- F16 Links to dishes and stock items: only with that module on and within the business
  insert into public.allergen_recipes (organisation_id, name) values (org_a, 'Sticky toffee pudding') returning id into rec;
  insert into public.allergen_recipes (organisation_id, name) values (org_b, 'Other pudding') returning id into rec_b;
  insert into public.st_items (organisation_id, location_id, name) values (org_a, loc, 'Double cream') returning id into sti;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fnb_prep_item_save(org_a, i_pastry, loc, 'Pastry cream', 'Pastry', 'litre', 2, dp, rec, sti, 1);
  ok := false;
  begin perform public.fnb_eighty_six_mark(org_a, loc, 'Other pudding', 'kitchen', 'ran_out', null, rec_b, null);
  exception when raise_exception or no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'FNB TEST FAILED: F16 linked another business''s dish'; end if;
  delete from public.organisation_modules where organisation_id = org_a and module_key in ('allergens', 'stock');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.fnb_prep_item_save(org_a, null, loc, 'Toffee sauce', 'Pastry', 'litre', 1, dp, rec, null, 5);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F16 dish link accepted with Allergens off'; end if;
  ok := false;
  begin perform public.fnb_eighty_six_mark(org_a, loc, 'Cream', 'kitchen', 'ran_out', null, null, sti);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F16 stock link accepted with Stock off'; end if;
  perform public.fnb_prep_item_save(org_a, null, loc, 'Toffee sauce', 'Pastry', 'litre', 1, dp, null, null, 5);
  perform public.fnb_eighty_six_mark(org_a, loc, 'Cream', 'kitchen', 'ran_out', null, null, null);
  reset role;
  passed := passed + 1;

  -- F17 Retention: after 12 months only the words about a guest go (description and notes); the refusal and the 86 entry stay
  insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, description, recorded_by)
  values (org_a, loc, now() - interval '13 months', 'bar', 'alcohol', 'no_id', 'Red coat', us) returning id into ref_old;
  insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_by, created_at)
  values (org_a, loc, ref_old, 'Old note', um, now() - interval '13 months');
  insert into public.fnb_eighty_six (organisation_id, location_id, name, area, reason, marked_by, marked_at, expires_at)
  values (org_a, loc, 'Old special', 'kitchen', 'ran_out', us, now() - interval '13 months', now() - interval '13 months' + interval '6 hours');
  perform private.fnb_retention_sweep();
  select count(*) into n from public.fnb_refusals where id = ref_old and description is null and reason = 'no_id';
  if n <> 1 then raise exception 'FNB TEST FAILED: F17 old refusal deleted, or its description kept'; end if;
  select count(*) into n from public.fnb_refusal_notes where refusal_id = ref_old;
  if n <> 0 then raise exception 'FNB TEST FAILED: F17 old note kept'; end if;
  select count(*) into n from public.fnb_eighty_six where organisation_id = org_a and name = 'Old special';
  if n <> 1 then raise exception 'FNB TEST FAILED: F17 old 86 deleted'; end if;
  select count(*) into n from public.fnb_refusals where id in (ref, ref2);
  if n <> 2 then raise exception 'FNB TEST FAILED: F17 recent refusals deleted'; end if;
  select count(*) into n from public.fnb_eighty_six where id in (e86, e86b);
  if n <> 2 then raise exception 'FNB TEST FAILED: F17 recent 86 entries deleted'; end if;
  select count(*) into n from cron.job where jobname = 'fnb-retention';
  if n <> 1 then raise exception 'FNB TEST FAILED: F17 retention job not scheduled'; end if;
  passed := passed + 1;

  -- F18 Daily Operations off: nothing to see and nothing to write
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'daily_operations';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select (select count(*) from public.fnb_prep_items) + (select count(*) from public.fnb_prep_tasks)
       + (select count(*) from public.fnb_eighty_six) + (select count(*) from public.fnb_refusals) into n;
  if n <> 0 then reset role; raise exception 'FNB TEST FAILED: F18 % rows visible with the module off', n; end if;
  ok := false;
  begin perform public.fnb_record_refusal(org_a, loc, now(), 'bar', 'alcohol', 'no_id', null, null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FNB TEST FAILED: F18 refusal recorded with the module off'; end if;
  select count(*) into n from private.action_items_for(org_a, array['refusal_review', 'prep_open']);
  reset role;
  if n <> 0 then raise exception 'FNB TEST FAILED: F18 Action Centre items with the module off'; end if;
  passed := passed + 1;

  raise exception 'FNB TESTS PASSED (%/18)', passed;
end;
$t$;
