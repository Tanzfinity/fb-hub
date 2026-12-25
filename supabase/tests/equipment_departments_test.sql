-- Taventra Hub · Food safety equipment with a department (migrations 20261224020000 and 20261224020010):
-- who may name which department, whose alerts a reading appears in, and that nobody loses one silently.
-- The business's clock is set to mid-afternoon, so nothing depends on the time of day.
-- Self-rolling-back. success → "EQUIPMENT DEPARTMENTS TESTS PASSED (20/20)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- owner, duty manager (whole property), managers of the kitchen, restaurant, bar and spa, of the
  -- kitchen at site 2, of a business-wide pool team, a bar supervisor, a waiter, another business's owner
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ur uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  uk2 uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  everyone uuid[]; managers uuid[]; food uuid[]; u uuid; org uuid; org_x uuid; loc uuid; loc2 uuid; loc_x uuid;
  d_k uuid; d_r uuid; d_b uuid; d_s uuid; d_k2 uuid; d_all uuid; d_old uuid; d_x uuid;
  e_none uuid; e_bar uuid; e_spa uuid; e_pool uuid; e_new uuid; e uuid; ca_bar uuid; ca_none uuid; ca_spa uuid;
  passed int := 0; n int; off int; got text; want text; v text; step text;
  c_items constant text := 'select string_agg(i.kind || '':'' || split_part(i.title, '':'', 1), '','' order by i.kind, i.title)
    from public.action_centre(%L) i where i.kind in (''corrective_action'', ''temperature_missing'')';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  everyone := array[uo, ud, uk, ur, ub, us, uk2, up, uv, ut, ux];
  managers := array[uk, ur, ub, us, uk2, up, uv];
  food := array[uk, ur, ub, uv]; -- department managers told about food safety at site 1 today
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'eqd-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(everyone) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(''EQD Org'', %L, ''{hotel}'', ''Site 1'')', 'eqd-' || sfx))::uuid;
  org_x := pg_temp.as_user(ux, format('select id from public.create_organisation(''EQD Other'', %L, ''{hotel}'', ''Site X'')', 'eqd-x-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  -- 15:00 there, whatever the time here
  off := 15 - extract(hour from now() at time zone 'UTC')::int;
  if off > 12 then off := off - 24; end if;
  update public.organisations set timezone = 'Etc/GMT' || case when off > 0 then '-' || off when off < 0 then '+' || -off else '' end
  where id in (org, org_x);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_x]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org, org_x]) o where status = 'available' on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_x from public.locations where organisation_id = org_x;
  insert into public.locations (organisation_id, name) values (org, 'Site 2') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_x);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into d_k;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Restaurant', 'foh') returning id into d_r;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into d_b;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Spa', 'other') returning id into d_s;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Kitchen', 'kitchen') returning id into d_k2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, null, 'Pools', 'other') returning id into d_all;
  insert into public.departments (organisation_id, location_id, name, kind, archived_at) values (org, loc, 'Old', 'bar', now()) returning id into d_old;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_x, null, 'Other', 'bar') returning id into d_x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.p, r.id from (values (ud, 'duty_manager'), (uk, 'department_manager'), (ur, 'department_manager'),
      (ub, 'department_manager'), (us, 'department_manager'), (uk2, 'department_manager'), (up, 'department_manager'),
      (uv, 'supervisor'), (ut, 'team_member')) x(p, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, x.l, x.d from (values (ud, loc, null::uuid), (uk, loc, d_k), (ur, loc, d_r), (ub, loc, d_b),
      (us, loc, d_s), (uk2, loc2, d_k2), (up, loc, d_all), (uv, loc, d_b), (ut, loc, d_r)) x(p, l, d)
  join public.memberships m on m.organisation_id = org and m.user_id = x.p;
  if exists (select 1 from unnest(managers) x where not exists (select 1 from private.person_department_scope(org, x)))
     or exists (select 1 from unnest(array[uo, ud, ut]) x where exists (select 1 from private.person_department_scope(org, x))) then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: fixture: whose home is a department';
  end if;

  -- Q1 a caller that names no department (the app before this change) adds and edits as before
  v := pg_temp.as_user(uk, format('insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
    values (%L, %L, ''None'', ''fridge'', 5) returning id', org, loc));
  if v like 'ERR%' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q1 %', v; end if;
  e_none := v::uuid;
  v := pg_temp.as_user(uk, format('update public.fs_equipment set name = ''None'', max_c = 5 where id = %L returning coalesce(department_id::text, ''none'')', e_none));
  if v <> 'none' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q1 %', v; end if;
  passed := passed + 1;

  -- Q2 the people who may edit equipment name a department when adding and when editing
  e_bar := pg_temp.as_user(uk, format('insert into public.fs_equipment (organisation_id, location_id, department_id, name, kind, max_c)
    values (%L, %L, %L, ''Bar'', ''fridge'', 5) returning id', org, loc, d_b))::uuid;
  e_spa := pg_temp.as_user(uo, format('insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
    values (%L, %L, ''Spa'', ''fridge'', 5) returning id', org, loc))::uuid;
  v := pg_temp.as_user(uk, format('update public.fs_equipment set department_id = %L where id = %L returning department_id', d_s, e_spa));
  if v <> d_s::text then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q2 %', v; end if;
  e_pool := pg_temp.as_user(uo, format('insert into public.fs_equipment (organisation_id, location_id, department_id, name, kind, max_c)
    values (%L, %L, %L, ''Pool'', ''fridge'', 5) returning id', org, loc, d_all))::uuid;
  passed := passed + 1;

  -- Q3 nobody else does: a restaurant or bar manager, a waiter, another business's owner
  foreach u in array array[ur, ub, us, uv, ut, ux] loop
    v := pg_temp.as_user(u, format('update public.fs_equipment set department_id = null where id = %L returning id', e_bar));
    if v <> '' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q3 update %', v; end if;
    v := pg_temp.as_user(u, format('insert into public.fs_equipment (organisation_id, location_id, department_id, name, kind, max_c)
      values (%L, %L, %L, ''Theirs'', ''fridge'', 5) returning id', org, loc, d_b));
    if v not like 'ERR:42501%' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q3 insert %', v; end if;
  end loop;
  passed := passed + 1;

  -- Q4 another business's, another property's and an archived department are refused, adding or editing
  for step, u, v in select * from (values ('Choose one of this business', d_x, ''), ('That department is not at', d_k2, ''),
                                          ('That department is archived', d_old, '')) x loop
    v := pg_temp.as_user(uo, format('update public.fs_equipment set department_id = %L where id = %L returning id', u, e_none));
    if v not like 'ERR:P0001 ' || step || '%' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q4 update %', v; end if;
    v := pg_temp.as_user(uo, format('insert into public.fs_equipment (organisation_id, location_id, department_id, name, kind, max_c)
      values (%L, %L, %L, ''Wrong'', ''fridge'', 5) returning id', org, loc, u));
    if v not like 'ERR:P0001 ' || step || '%' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q4 insert %', v; end if;
  end loop;
  -- nor by moving the equipment (no app user can; the rule holds for anyone)
  begin
    update public.fs_equipment set location_id = loc2 where id = e_bar;
    v := 'accepted';
  exception when others then v := sqlerrm; end;
  if v not like 'That department is not at%' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q4 moved: %', v; end if;
  passed := passed + 1;

  -- Q5 no reading yet: with no department, the kitchen, restaurant and bar are told as before; with one,
  --    only that department; the owner and duty manager always
  update public.fs_equipment set created_at = now() - interval '2 days' where organisation_id = org;
  foreach u in array everyone loop
    v := pg_temp.as_user(u, format(c_items, org));
    want := (select string_agg('temperature_missing:' || x.t, ',' order by x.t) from (values
      ('None', u = any (food || array[uo, ud, ut])), ('Bar', u in (ub, uv, uo, ud, ut)),
      ('Spa', u in (us, uo, ud, ut)), ('Pool', u in (up, uo, ud, ut))) x(t, y) where x.y);
    if v is distinct from coalesce(want, '') then
      raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q5 person % sees "%", not "%"', array_position(everyone, u), v, want;
    end if;
  end loop;
  passed := passed + 1;

  -- Q19 a missing reading is only the department's own when somebody there may also record one: with a role
  --     that deals with alerts but does not record, everybody sees it, and a bad reading is still theirs
  begin
    insert into public.roles (organisation_id, key, name) values (org, 'eqd_lead', 'EQD lead') returning id into e;
    insert into public.role_permissions (organisation_id, role_id, permission_key)
    select org, e, rp.permission_key from public.role_permissions rp
    join public.roles t on t.id = rp.role_id and t.organisation_id = org and t.key = 'department_manager'
    where rp.permission_key <> 'food_safety.record';
    update public.memberships set role_id = e where organisation_id = org and user_id = us;
    foreach u in array array[uk, ur, ub, uo] loop
      if pg_temp.as_user(u, format(c_items, org)) not like '%temperature_missing:Spa%' then
        raise exception using errcode = 'P0003', message = format('person %s does not see it', array_position(everyone, u));
      end if;
    end loop;
    if pg_temp.as_user(uk, format(c_items, org)) like '%:Bar%' then raise exception using errcode = 'P0003', message = 'the bar''s too'; end if;
    if (select array_agg(m order by m) from private.members_to_tell_equipment(org, e_spa, loc) m)
       is distinct from (select array_agg(m order by m) from unnest(array[uo, ud, us]) m) then
      raise exception using errcode = 'P0003', message = 'who is told of a bad reading';
    end if;
    raise exception using errcode = 'UU001';
  exception when sqlstate 'UU001' then null;
    when sqlstate 'P0003' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q19 %', sqlerrm; end;
  passed := passed + 1;

  -- Q6 logging a reading is not narrowed: the restaurant's waiter and manager log the bar's fridge, and
  --    everybody at the property reads every reading and all the equipment
  foreach e in array array[e_none, e_bar, e_spa] loop
    v := pg_temp.as_user(case when e = e_bar then ut else ur end,
      format('insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (%L, %L, %s) returning in_range',
             org, e, case e when e_none then 9 when e_bar then 10 else 11 end));
    if v <> 'false' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q6 %', v; end if;
  end loop;
  foreach u in array array[uo, ud, uk, ur, ub, us, up, uv, ut] loop
    v := pg_temp.as_user(u, format('select (select count(*) from public.fs_temperature_logs where organisation_id = %1$L) || '' ''
           || (select count(*) from public.fs_equipment where organisation_id = %1$L) || '' ''
           || (select count(*) from public.corrective_actions where organisation_id = %1$L)', org));
    if v <> '3 4 3' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q6 person % reads %', array_position(everyone, u), v; end if;
  end loop;
  select id into ca_none from public.corrective_actions where organisation_id = org and title like 'None:%';
  select id into ca_bar from public.corrective_actions where organisation_id = org and title like 'Bar:%';
  select id into ca_spa from public.corrective_actions where organisation_id = org and title like 'Spa:%';
  passed := passed + 1;

  -- Q7 no department: told exactly as before (never the person who recorded it)
  if (select array_agg(x.recipient_id order by x.recipient_id) from public.notifications x where x.organisation_id = org and x.title like 'None:%')
     is distinct from (select array_agg(m order by m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m where m <> ur)
     or not (select array_agg(m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m) @> (food || array[uo, ud]) then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q7 who was told';
  end if;
  passed := passed + 1;

  -- Q8 with one: that department and those who see the whole property
  if (select array_agg(x.recipient_id order by x.recipient_id) from public.notifications x where x.organisation_id = org and x.title like 'Bar:%')
     is distinct from (select array_agg(m order by m) from unnest(array[uo, ud, ub, uv]) m)
     or (select array_agg(x.recipient_id order by x.recipient_id) from public.notifications x where x.organisation_id = org and x.title like 'Spa:%')
     is distinct from (select array_agg(m order by m) from unnest(array[uo, ud, us]) m) then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q8 who was told';
  end if;
  passed := passed + 1;

  -- Q9 the Action Centre agrees with the notifications, person by person
  foreach u in array everyone loop
    v := pg_temp.as_user(u, format(c_items, org));
    want := (select string_agg(x.t, ',' order by x.t) from (values
      ('corrective_action:None', u = any (food || array[uo, ud])), ('corrective_action:Bar', u in (ub, uv, uo, ud)),
      ('corrective_action:Spa', u in (us, uo, ud)), ('temperature_missing:Pool', u in (up, uo, ud, ut))) x(t, y) where x.y);
    if v is distinct from coalesce(want, '') then
      raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q9 person % sees "%", not "%"', array_position(everyone, u), v, want;
    end if;
  end loop;
  passed := passed + 1;

  -- Q10 an item given to someone shows for them, whichever department the equipment names
  v := pg_temp.as_user(uo, format('select public.set_action_item(%L, ''corrective_action'', %L, ''assign'', %L)', org, ca_bar, uk));
  if v like 'ERR%' or pg_temp.as_user(uk, format(c_items, org)) <> 'corrective_action:Bar,corrective_action:None' then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q10 % %', v, pg_temp.as_user(uk, format(c_items, org));
  end if;
  delete from public.action_item_states where organisation_id = org;
  passed := passed + 1;

  -- Q11 the department may deal with it: its manager resolves the action
  v := pg_temp.as_user(us, format('update public.corrective_actions set status = ''resolved'', resolution = ''Moved'' where id = %L returning status', ca_spa));
  if v <> 'resolved' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q11 %', v; end if;
  passed := passed + 1;

  -- Q12 archived, moved to another property, or nobody left there who can deal with it: everyone who was
  --     told before this change is told again, and the equipment can still be edited
  foreach step in array array['archived', 'moved', 'suspended', 'unassigned'] loop
    begin
      if step = 'archived' then update public.departments set archived_at = now() where id = d_b;
      elsif step = 'moved' then update public.departments set location_id = loc2 where id = d_b;
      elsif step = 'suspended' then update public.memberships set status = 'suspended' where organisation_id = org and user_id in (ub, uv);
      else delete from public.employee_assignments where department_id = d_b; end if;
      if (select array_agg(m order by m) from private.members_to_tell_equipment(org, e_bar, loc) m)
         is distinct from (select array_agg(m order by m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m)
         or not (select array_agg(m) from private.members_to_tell_equipment(org, e_bar, loc) m) @> array[uo, ud, uk, ur]
         or pg_temp.as_user(uk, format(c_items, org)) <> 'corrective_action:Bar,corrective_action:None'
         or pg_temp.as_user(uk, format('select count(*) from public.fs_equipment_departments(%L) where equipment_id = %L', org, e_bar)) <> '0' then
        raise exception using errcode = 'P0003', message = 'who is told';
      end if;
      if pg_temp.as_user(uk, format('update public.fs_equipment set department_id = %L, max_c = 6 where id = %L returning max_c', d_b, e_bar)) <> '6.0' then
        raise exception using errcode = 'P0003', message = 'editing';
      end if;
      raise exception using errcode = 'UU001';
    exception when sqlstate 'UU001' then null;
      when sqlstate 'P0003' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q12 % department: %', step, sqlerrm; end;
  end loop;
  passed := passed + 1;

  -- Q13 a deleted department leaves the equipment, without one
  begin
    delete from public.employee_assignments where department_id = d_b;
    delete from public.departments where id = d_b;
    if not exists (select 1 from public.fs_equipment where id = e_bar and department_id is null and organisation_id = org) then
      raise exception using errcode = 'P0003';
    end if;
    raise exception using errcode = 'UU001';
  exception when sqlstate 'UU001' then null;
    when sqlstate 'P0003' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q13 deleted department'; end;
  passed := passed + 1;

  -- Q14 which equipment is whose, for the dashboards: only what the person may read
  want := (select string_agg(x.id::text || x.d::text || x.k, ',' order by x.id) from (values (e_bar, d_b, 'bar'), (e_spa, d_s, 'other'), (e_pool, d_all, 'other')) x(id, d, k));
  foreach u in array array[uo, ud, uk, ub, ut, uk2, ux] loop
    v := pg_temp.as_user(u, format('select string_agg(x.equipment_id::text || x.department_id::text || x.department_kind, '','' order by x.equipment_id) from public.fs_equipment_departments(%L) x', org));
    if v is distinct from (case when u in (uk2, ux) then '' else want end) then
      raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q14 person % %', array_position(everyone, u), v;
    end if;
  end loop;
  passed := passed + 1;

  -- Q20 equipment taken out of use keeps its department (its open alerts stay there) but is marked so
  begin
    update public.fs_equipment set archived_at = now() where id = e_bar;
    v := pg_temp.as_user(uk, format('select string_agg(x.in_use::text, '','' order by x.equipment_id = %L desc, x.in_use) from public.fs_equipment_departments(%L) x', e_bar, org));
    if v <> 'false,true,true' then raise exception using errcode = 'P0003', message = v; end if;
    raise exception using errcode = 'UU001';
  exception when sqlstate 'UU001' then null;
    when sqlstate 'P0003' then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q20 %', sqlerrm; end;
  passed := passed + 1;

  -- Q15 nobody outside the business learns ids, and nothing is open to anon or callable round the rules
  v := pg_temp.as_user(ux, format('select count(*) from private.equipment_alerts(%L)', org));
  if v <> '0'
     or has_function_privilege('anon', 'public.fs_equipment_departments(uuid)', 'execute')
     or has_function_privilege('anon', 'private.equipment_alerts(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.fs_equipment_homes(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.members_to_tell_equipment(uuid, uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.fs_open_action(uuid, uuid, text, uuid, text, text, uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.fs_equipment_department()', 'execute') then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q15 %', v;
  end if;
  passed := passed + 1;

  -- Q16 a delivery with an issue has no equipment: told as before
  v := pg_temp.as_user(ur, format('insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome, issue)
    values (%L, %L, ''Eqd supplier'', true, true, ''accepted_with_issue'', ''Torn box'') returning outcome', org, loc));
  if v like 'ERR%' or (select array_agg(x.recipient_id order by x.recipient_id) from public.notifications x where x.organisation_id = org and x.title = 'Delivery issue: Eqd supplier')
     is distinct from (select array_agg(m order by m) from private.members_to_tell(org, 'actions.resolve', loc, 'corrective_action') m where m <> ur) then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q16 %', v;
  end if;
  passed := passed + 1;

  -- Q17 changing the department moves an open alert with the equipment
  v := pg_temp.as_user(uk, format('update public.fs_equipment set department_id = %L where id = %L returning id', d_s, e_bar));
  if pg_temp.as_user(ub, format(c_items, org)) like '%:Bar%' or pg_temp.as_user(us, format(c_items, org)) not like '%corrective_action:Bar%' then
    raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q17 bar "%" spa "%"', pg_temp.as_user(ub, format(c_items, org)), pg_temp.as_user(us, format(c_items, org));
  end if;
  passed := passed + 1;

  -- Q18 the change of department is in the audit log
  select count(*) into n from public.audit_logs a where a.organisation_id = org and a.entity_id = e_bar and a.actor_id = uk;
  if n < 2 then raise exception 'EQUIPMENT DEPARTMENTS TEST FAILED: Q18 % audit row(s)', n; end if;
  passed := passed + 1;

  raise exception 'EQUIPMENT DEPARTMENTS TESTS PASSED (%/20)', passed;
end $t$;
