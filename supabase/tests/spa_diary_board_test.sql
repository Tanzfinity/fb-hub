-- Taventra Hub · Spa diary board: blocked time, confirming, group moves and several thermal bookings at once (22/12/2026).
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md, task S1.
-- P permission · T table · X access · B blocks · C confirming · G group moves · M several bookings · D clock-change days and
-- closing time · W waitlist · K changing a block · N blocks past midnight · R people and rooms that go · E a guest's export · O old blocks go with the retention job · S changes from a stale screen. Each letter's checks are counted together.
-- Self-rolling-back. success → "SPA DIARY BOARD TESTS PASSED (n/n)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  u jsonb := '{}'; m jsonb := '{}';     -- user and membership ids by short name
  org uuid; org_b uuid; loc uuid; loc2 uuid; dep_spa uuid; dep_rest uuid; dep_x uuid;
  r1 uuid; r2 uuid; rc uuid; rt uuid; rq uuid; r_l uuid; r_b uuid; tr uuid; tc uuid; tt uuid; tq uuid; t_l uuid; eq uuid; conn uuid;
  a1 uuid; a2 uuid; a3 uuid; a_imp uuid; b1 uuid; b2 uuid; bl uuid; bl_l uuid; ids uuid[]; wl uuid;
  j jsonb; k text; s text; n int; n2 int; before int; who text; q text; at_ timestamptz;
  bad text[] := '{}'; npass int := 0;
  z constant text := '00000000-0000-0000-0000-000000000000';
begin
  create function pg_temp.act(p_user uuid) returns void language sql as $f$
    select set_config('request.jwt.claims', case when p_user is null then '' else
      json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  $f$;
  -- 'allowed', or the refusal as "code message"; what an allowed call did is undone
  create function pg_temp.try(p_sql text) returns text language plpgsql as $f$
  begin
    execute p_sql;
    raise exception 'undo' using errcode = 'ZZ001';
  exception
    when sqlstate 'ZZ001' then return 'allowed';
    when others then return sqlstate || ' ' || sqlerrm;
  end $f$;
  -- where a line and the guests who move with it are now: what an up-to-date screen sends
  create function pg_temp.seen(p_id uuid) returns jsonb language sql stable security definer as $f$
    select jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'therapist_id', x.therapist_id, 'room_id', x.room_id))
    from public.spa_appointments a join public.spa_appointments x on x.id = a.id or (x.booking_id = a.booking_id
      and x.treatment_id = a.treatment_id and x.room_id is not distinct from a.room_id and x.starts_at = a.starts_at
      and x.status in ('booked', 'checked_in') and x.source = 'manual')
    where a.id = p_id
  $f$;
  -- what a block is now: what an up-to-date screen sends
  create function pg_temp.block_seen(p_id uuid) returns jsonb language sql stable security definer as $f$
    select to_jsonb(b) - array['id', 'organisation_id', 'location_id', 'department_id', 'created_by', 'created_at']
    from public.spa_blocks b where b.id = p_id
  $f$;
  -- a London wall-clock time
  create function pg_temp.lt(p text) returns timestamptz language sql stable as $f$
    select p::timestamp at time zone 'Europe/London';
  $f$;
  -- how many live guests a room holds at once, at worst, on a London day (independent of the slot rule)
  create function pg_temp.peak(p_room uuid, p_day date) returns int language sql stable as $f$
    select coalesce(max((select count(*) from public.spa_appointments b where b.room_id = p_room
      and b.status in ('booked', 'checked_in') and b.starts_at <= a.starts_at and b.ends_at > a.starts_at)), 0)::int
    from public.spa_appointments a
    where a.room_id = p_room and a.status in ('booked', 'checked_in')
      and (a.starts_at at time zone 'Europe/London')::date = p_day;
  $f$;

  -- people: o owner, sm spa manager (Department Manager in Spa), th and t2 therapists, rc receptionist with the Spa
  -- department, vw may only view, rm restaurant manager, rx restaurant manager given every spa permission, b another
  -- business's owner. th, t2 and rc are team members: they hold spa.book and not spa.block.
  foreach k in array array['o', 'sm', 'th', 't2', 'rc', 'vw', 'rm', 'rx', 'b'] loop
    u := u || jsonb_build_object(k, gen_random_uuid());
  end loop;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select v::uuid, z::uuid, 'authenticated', 'authenticated', 'spadb-' || e.key || '-' || sfx || '@example.test', now(), now(), now()
  from jsonb_each_text(u) e(key, v);
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.act((u ->> 'b')::uuid);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Board B', 'spadb-b-' || sfx, '{hotel}', 'Hotel B');
  reset role;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  select id into org from public.create_organisation('Spa Board A', 'spadb-a-' || sfx, '{hotel}', 'Hotel A');
  reset role;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Lodge') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org, org_b]) o on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Wellness', 'other') returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Restaurant', 'foh') returning id into dep_rest;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Lodge team', 'other') returning id into dep_x;
  insert into public.roles (organisation_id, key, name, is_system) values (org, 'dm_plus', 'DM plus', false), (org, 'viewer', 'Viewer', false);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, p from public.roles r,
    (select rtp.permission_key as p from public.role_template_permissions rtp where rtp.role_key = 'department_manager'
     union select key from public.permissions where key like 'spa.%') x
  where r.organisation_id = org and r.key = 'dm_plus'
  union all
  select org, r.id, 'spa.view' from public.roles r where r.organisation_id = org and r.key = 'viewer';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, (u ->> x.k)::uuid, r.id
  from (values ('sm', 'department_manager'), ('th', 'team_member'), ('t2', 'team_member'), ('rc', 'team_member'),
               ('vw', 'viewer'), ('rm', 'department_manager'), ('rx', 'dm_plus')) x(k, role)
  join public.roles r on r.organisation_id = org and r.key = x.role;
  select jsonb_object_agg(e.key, ms.id) into m
  from jsonb_each_text(u) e(key, v) join public.memberships ms on ms.user_id = v::uuid and ms.organisation_id = org;
  -- the spa manager also works in a department of the lodge, whose spa is linked to no department
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, (m ->> x.k)::uuid, x.l, x.d
  from (values ('sm', loc, dep_spa), ('sm', loc2, dep_x), ('th', loc, dep_spa), ('t2', loc, dep_spa), ('rc', loc, dep_spa),
               ('vw', loc, dep_spa), ('rm', loc, dep_rest), ('rx', loc, dep_rest)) x(k, l, d);

  -- the spa: two single rooms, a couples room, a thermal suite for 8; and one at the lodge
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  perform public.spa_save_settings(org, loc, dep_spa, 10);
  r1 := public.spa_save_room(org, null, loc, 'Room 1', 'treatment', false);
  r2 := public.spa_save_room(org, null, loc, 'Room 2', 'treatment', false);
  rc := public.spa_save_room(org, null, loc, 'Couples', 'treatment', false);
  rt := public.spa_save_room(org, null, loc, 'Thermal suite', 'thermal', false);
  rq := public.spa_save_room(org, null, loc, 'Relax room', 'other', false);
  perform public.spa_save_room_capacity(org, rc, 2);
  perform public.spa_save_room_capacity(org, rt, 8);
  perform public.spa_save_room_capacity(org, rq, 10);
  tr := public.spa_save_treatment(org, null, loc, 'Massage', 60, false, null, false);
  tc := public.spa_save_treatment(org, null, loc, 'Couples massage', 60, false, null, false);
  tt := public.spa_save_treatment(org, null, loc, 'Thermal journey', 120, false, null, false);
  tq := public.spa_save_treatment(org, null, loc, 'Robe rest', 30, false, null, false);
  eq := public.spa_save_equipment(org, null, loc, 'Robe', 3, false);
  perform public.spa_save_treatment_extras(org, tr, '{"price_pence":6000,"turnover_minutes":15}');
  perform public.spa_save_treatment_extras(org, tc, '{"price_pence":7000,"guests":2,"turnover_minutes":0}');
  perform public.spa_save_treatment_extras(org, tt, '{"price_pence":4500,"room_kinds":["thermal"],"needs_therapist":false,"turnover_minutes":0}');
  perform public.spa_save_treatment_extras(org, tq, jsonb_build_object('needs_therapist', false, 'turnover_minutes', 0,
    'equipment', jsonb_build_array(jsonb_build_object('equipment_id', eq, 'units', 1))));
  perform public.spa_set_therapist_treatments(org, (m ->> 'th')::uuid, array[tr, tc]);
  perform public.spa_set_therapist_treatments(org, (m ->> 't2')::uuid, array[tr, tc]);
  perform public.spa_save_settings(org, loc2, null, 10);
  r_l := public.spa_save_room(org, null, loc2, 'Lodge room', 'thermal', false);
  t_l := public.spa_save_treatment(org, null, loc2, 'Lodge sauna', 60, false, null, false);
  perform public.spa_save_treatment_extras(org, t_l, '{"needs_therapist":false}');
  perform public.spa_save_opening_hours(org, loc, (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00',
    'closes', '18:00')) from generate_series(1, 7) d));
  reset role;
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (org, loc, 'mock_spa_booking', 'spa_booking', 'active') returning id into conn;
  perform pg_temp.act((u ->> 'b')::uuid);
  set local role authenticated;
  r_b := public.spa_save_room(org_b, null, (select id from public.locations where organisation_id = org_b), 'B room', 'treatment', false);
  reset role;

  -- P spa.block: roles that hold spa.book and also plan a rota or manage the spa
  before := cardinality(bad);
  select string_agg(role_key, ',' order by role_key) into s from public.role_template_permissions where permission_key = 'spa.block';
  if s is distinct from 'admin,department_manager,duty_manager,general_manager,head_chef,manager,owner' then
    bad := bad || ('P: templates with spa.block: ' || coalesce(s, 'none'));
  end if;
  select string_agg(distinct x.role_key, ',') into s from (
    select t.role_key, bool_or(t.permission_key = 'spa.block') as has,
           bool_or(t.permission_key = 'spa.book') and bool_or(t.permission_key in ('rota.manage', 'spa.manage')) as should
    from public.role_template_permissions t group by t.role_key) x where x.has <> x.should;
  if s is not null then bad := bad || ('P: templates that break the rule: ' || s); end if;
  select string_agg(r.key, ',') into s from public.roles r
  where r.organisation_id = org and r.is_system
    and exists (select 1 from public.role_permissions p where p.role_id = r.id and p.permission_key = 'spa.block')
        <> exists (select 1 from public.role_template_permissions t where t.role_key = r.key and t.permission_key = 'spa.block');
  if s is not null then bad := bad || ('P: a new business''s roles differ from the templates: ' || s); end if;
  if not exists (select 1 from public.permissions where key = 'spa.block' and module_key = 'spa') then
    bad := bad || 'P: spa.block is not a permission of the spa module'::text;
  end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- T the table and the functions: who may do what at all
  before := cardinality(bad);
  if (select qual from pg_policies where schemaname = 'public' and tablename = 'spa_blocks')
     is distinct from (select qual from pg_policies where schemaname = 'public' and tablename = 'spa_appointments') then
    bad := bad || 'T: spa_blocks is not read under the rule of spa_appointments'::text;
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'spa_blocks' and cmd = 'SELECT') <> 1
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'spa_blocks') <> 1 then
    bad := bad || 'T: spa_blocks needs exactly one policy, for reading'::text;
  end if;
  foreach k in array array['INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('authenticated', 'public.spa_blocks', k) then bad := bad || ('T: signed-in ' || k); end if;
  end loop;
  if has_table_privilege('anon', 'public.spa_blocks', 'SELECT') then bad := bad || 'T: anon reads spa_blocks'::text; end if;
  if not has_column_privilege('authenticated', 'public.spa_bookings', 'confirmed_at', 'SELECT')
     or not has_column_privilege('authenticated', 'public.spa_bookings', 'confirmed_by', 'SELECT')
     or has_column_privilege('authenticated', 'public.spa_bookings', 'guest_email', 'SELECT') then
    bad := bad || 'T: column grants on spa_bookings'::text;
  end if;
  foreach k in array array['public.spa_confirm_booking(uuid,uuid,boolean)', 'public.spa_move_group(uuid,uuid,uuid,uuid,timestamptz,jsonb)',
      'public.spa_move(uuid,uuid,uuid,uuid,timestamptz,jsonb)', 'public.spa_set_status(uuid,uuid,text,text)', 'public.spa_set_booking_status(uuid,uuid,text,integer)',
      'public.spa_block_time(uuid,uuid,uuid[],uuid[],timestamptz,timestamptz,text,boolean)', 'public.spa_unblock_time(uuid,uuid,jsonb)',
      'public.spa_edit_block(uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,jsonb)',
      'public.spa_book_many(uuid,uuid,uuid,uuid,timestamptz,jsonb)'] loop
    if to_regprocedure(k) is null then bad := bad || ('T: missing ' || k);
    elsif has_function_privilege('anon', k, 'execute') or not has_function_privilege('authenticated', k, 'execute')
          or not (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = to_regprocedure(k)) then
      bad := bad || ('T: wrong grants or settings on ' || k);
    end if;
  end loop;
  for i in 1..5 loop
    q := (array[
      format('insert into public.spa_blocks (organisation_id, location_id, room_id, starts_at, ends_at) values (%L,%L,%L,now(),now()+interval ''1 hour'')', org, loc, r1),
      format('insert into public.spa_blocks (organisation_id, location_id, starts_at, ends_at) values (%L,%L,now(),now()+interval ''1 hour'')', org, loc),
      format('insert into public.spa_blocks (organisation_id, location_id, room_id, therapist_id, starts_at, ends_at) values (%L,%L,%L,%L,now(),now()+interval ''1 hour'')', org, loc, r1, m ->> 'th'),
      format('insert into public.spa_blocks (organisation_id, location_id, room_id, starts_at, ends_at) values (%L,%L,%L,now(),now()+interval ''1 hour'')', org, loc, r_l),
      format('insert into public.spa_blocks (organisation_id, location_id, room_id, starts_at, ends_at) values (%L,%L,%L,now(),now())', org, loc, r1)])[i];
    s := pg_temp.try(q);
    if (i = 1) <> (s = 'allowed') then bad := bad || format('T: row %s: %s', i, s); end if;
  end loop;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  s := pg_temp.try(format('insert into public.spa_blocks (organisation_id, location_id, room_id, starts_at, ends_at) values (%L,%L,%L,now(),now()+interval ''1 hour'')', org, loc, r1));
  reset role;
  if s not like '42501%' then bad := bad || ('T: the owner writes directly: ' || s); end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- X who may call them. One booking, one block at the hotel and one at the lodge (its spa is linked to nobody).
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'rc')::uuid);
  set local role authenticated;
  a1 := public.spa_book(org, loc, tr, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-01-08 10:00'), 'Ada', null);
  reset role;
  select booking_id into b1 from public.spa_appointments where id = a1;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  bl_l := (public.spa_block_time(org, loc2, array[r_l], null, pg_temp.lt('2035-01-08 10:00'), pg_temp.lt('2035-01-08 11:00'), null, false))[1];
  reset role;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  ids := public.spa_block_time(org, loc, array[r1], array[(m ->> 'th')::uuid], pg_temp.lt('2035-01-08 14:00'), pg_temp.lt('2035-01-08 15:00'), '  Deep clean ', false);
  reset role;
  bl := ids[1];
  if cardinality(ids) <> 2 or (select count(*) from public.spa_blocks where id = any (ids) and reason = 'Deep clean'
       and department_id = dep_spa and location_id = loc and created_by = (u ->> 'sm')::uuid and num_nonnulls(room_id, therapist_id) = 1) <> 2 then
    bad := bad || 'X: the spa manager''s two blocks were not stored as asked'::text;
  end if;
  foreach who in array array['o', 'sm', 'th', 'rc', 'vw', 'rm', 'rx', 'b', 'anon'] loop
    perform pg_temp.act((u ->> who)::uuid);
    if who = 'anon' then set local role anon; else set local role authenticated; end if;
    for k, q in select * from (values
      ('confirm', format('select public.spa_confirm_booking(%L, %L, true)', org, b1)),
      ('move', format('select public.spa_move_group(%L, %L, %L, %L, %L, pg_temp.seen(%2$L))', org, a1, m ->> 't2', r2, pg_temp.lt('2035-01-08 11:00'))),
      ('many', format('select public.spa_book_many(%L, %L, %L, %L, %L, %L)', org, loc, tt, rt, pg_temp.lt('2035-01-08 10:00'), '[{"guest_name":"X","guests":1}]')),
      ('block', format('select public.spa_block_time(%L, %L, array[%L]::uuid[], null, %L, %L, null, false)', org, loc, r2, pg_temp.lt('2035-01-08 10:00'), pg_temp.lt('2035-01-08 11:00'))),
      ('unblock', format('select public.spa_unblock_time(%L, %L)', org, bl)),
      ('edit', format('select public.spa_edit_block(%L, %L, %L, null, %L, %L, null, false, pg_temp.block_seen(%2$L))', org, bl, r2, pg_temp.lt('2035-01-08 16:00'), pg_temp.lt('2035-01-08 17:00'))),
      ('edit2', format('select public.spa_edit_block(%L, %L, %L, null, %L, %L, null, false, pg_temp.block_seen(%2$L))', org, bl_l, r_l, pg_temp.lt('2035-01-08 16:00'), pg_temp.lt('2035-01-08 17:00'))),
      ('other org edit', format('select public.spa_edit_block(%L, %L, %L, null, %L, %L, null, false, pg_temp.block_seen(%2$L))', org_b, bl, r_b, pg_temp.lt('2035-01-08 16:00'), pg_temp.lt('2035-01-08 17:00'))),
      ('block2', format('select public.spa_block_time(%L, %L, array[%L]::uuid[], null, %L, %L, null, false)', org, loc2, r_l, pg_temp.lt('2035-01-08 14:00'), pg_temp.lt('2035-01-08 15:00'))),
      ('unblock2', format('select public.spa_unblock_time(%L, %L)', org, bl_l)),
      ('many2', format('select public.spa_book_many(%L, %L, %L, %L, %L, %L)', org, loc2, t_l, r_l, pg_temp.lt('2035-01-08 16:00'), '[{"guest_name":"X","guests":1}]')),
      ('other org', format('select public.spa_unblock_time(%L, %L)', org_b, bl))) c(kk, qq)
    loop
      s := pg_temp.try(q);
      if (s = 'allowed') is distinct from (case
            when k like 'other org%' then false
            when who = 'o' then true
            when who = 'sm' then k not in ('block2', 'unblock2', 'many2', 'edit2')
            when who in ('th', 'rc') then k in ('confirm', 'move', 'many')
            else false end)
         or (s <> 'allowed' and s not like '42501%') then
        bad := bad || format('X: %s %s → %s', who, k, s);
      end if;
    end loop;
    if who = 'anon' then
      s := pg_temp.try('select count(*) from public.spa_blocks'); n := case when s like '42501%' then 0 else 99 end;
    else
      select count(*) into n from public.spa_blocks;
    end if;
    reset role;
    n2 := case when who = 'o' then 3 when who in ('sm', 'th', 'rc', 'vw') then 2 else 0 end;
    if n <> n2 then bad := bad || format('X: %s reads %s blocks, not %s', who, n, n2); end if;
  end loop;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- B blocked time. Room 1 and therapist th are blocked 14:00–15:00 on 08/01/2035.
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  for k, q, s in select * from (values
    ('book in the room', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 't2', r1, pg_temp.lt('2035-01-08 14:30')), 'no'),
    ('book the therapist elsewhere', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r2, pg_temp.lt('2035-01-08 14:55')), 'no'),
    ('book around the block', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 't2', r1, pg_temp.lt('2035-01-08 13:30')), 'no'),
    ('turnover may run into the block', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r1, pg_temp.lt('2035-01-08 13:00')), 'yes'),
    ('start as the block ends', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r1, pg_temp.lt('2035-01-08 15:00')), 'yes'),
    ('another room and therapist', format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 't2', r2, pg_temp.lt('2035-01-08 14:00')), 'yes'),
    ('spa_book_booking', format('select public.spa_book_booking(%L,%L,%L)', org, loc, jsonb_build_object('guest_name', 'X', 'lines',
      jsonb_build_array(jsonb_build_object('treatment_id', tr, 'therapist_id', m ->> 'th', 'room_id', r2, 'starts_at', pg_temp.lt('2035-01-08 14:00'))))), 'no'),
    ('spa_move', format('select public.spa_move(%L,%L,%L,%L,%L)', org, a1, m ->> 'th', r2, pg_temp.lt('2035-01-08 14:00')), 'no'),
    ('spa_move_group', format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 't2', r1, pg_temp.lt('2035-01-08 14:00')), 'no')) c
  loop
    k := k || ': ' || pg_temp.try(q);
    if (s = 'yes' and k not like '%: allowed') or (s = 'no' and k not like '%: 22023 That time is blocked in the diary.') then bad := bad || ('B: ' || k); end if;
  end loop;
  -- free times: with th and room 1 blocked at 14:00 only t2 in room 2 or the couples room is offered; 15:00 is whole again
  select count(*) into n from public.spa_availability(org, loc, date '2035-01-08', tr) v
  where v.starts_at > pg_temp.lt('2035-01-08 13:00') and v.starts_at < pg_temp.lt('2035-01-08 15:00')
    and ((m ->> 'th')::uuid = any (v.therapist_ids) or r1 = any (v.room_ids));
  select count(*) into n2 from public.spa_availability(org, loc, date '2035-01-08', tr) v
  where v.starts_at in (pg_temp.lt('2035-01-08 13:00'), pg_temp.lt('2035-01-08 15:00')) and (m ->> 'th')::uuid = any (v.therapist_ids) and r1 = any (v.room_ids);
  if n <> 0 or n2 <> 2 then bad := bad || format('B: free times: %s inside, %s of 2 at the edges', n, n2); end if;
  -- a thermal suite block takes the whole suite out of the free times and refuses several bookings
  perform public.spa_block_time(org, loc, array[rt], '{}', pg_temp.lt('2035-01-09 09:00'), pg_temp.lt('2035-01-09 18:00'), null, null);
  if exists (select 1 from public.spa_availability(org, loc, date '2035-01-09', tt)) then bad := bad || 'B: a blocked suite has free times'::text; end if;
  s := pg_temp.try(format('select public.spa_book_many(%L,%L,%L,%L,%L,%L)', org, loc, tt, rt, pg_temp.lt('2035-01-09 10:00'), '[{"guest_name":"X","guests":9}]'));
  if s <> '22023 That time is blocked in the diary.' then bad := bad || ('B: spa_book_many: ' || s); end if;
  -- over bookings: refused with the number of bookings (not guests), then forced; the clash goes when the block does
  j := public.spa_book_booking(org, loc, jsonb_build_object('guest_name', 'Pair', 'lines', jsonb_build_array(jsonb_build_object(
    'treatment_id', tc, 'therapist_ids', jsonb_build_array(m ->> 'th', m ->> 't2'), 'room_id', rc, 'starts_at', pg_temp.lt('2035-01-10 10:00')))));
  b2 := (j ->> 'booking_id')::uuid;
  a2 := public.spa_book(org, loc, tr, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-01-10 12:00'), 'Solo', null);
  s := pg_temp.try(format('select public.spa_block_time(%L,%L,array[%L]::uuid[],array[%L,%L]::uuid[],%L,%L,null,false)', org, loc, rc, m ->> 'th', m ->> 't2',
    pg_temp.lt('2035-01-10 10:30'), pg_temp.lt('2035-01-10 12:30')));
  if s <> 'P0001 There are 2 bookings in that time. Move them first, or block anyway.' then bad := bad || ('B: overlap: ' || s); end if;
  s := pg_temp.try(format('select public.spa_block_time(%L,%L,array[%L]::uuid[],null,%L,%L,null,false)', org, loc, r1, pg_temp.lt('2035-01-10 13:00'), pg_temp.lt('2035-01-10 14:00')));
  if s <> 'allowed' then bad := bad || ('B: a block may start in a booking''s turnover: ' || s); end if;
  ids := public.spa_block_time(org, loc, null, array[(m ->> 'th')::uuid], pg_temp.lt('2035-01-10 10:30'), pg_temp.lt('2035-01-10 12:30'), null, true);
  select count(*) into n from public.spa_appointments where clash;
  select count(*) into n2 from public.spa_appointments where clash and therapist_id = (m ->> 'th')::uuid and (booking_id = b2 or id = a2);
  if n <> 2 or n2 <> 2 then bad := bad || format('B: forcing marked %s clashes, %s of the 2 expected', n, n2); end if;
  select count(*) into n from public.action_centre(org) c where c.kind = 'spa_clash';
  if n <> 2 then bad := bad || format('B: Needs attention shows %s clashes', n); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a2, m ->> 't2', r1, pg_temp.lt('2035-01-10 12:00')));
  if s <> 'allowed' then bad := bad || ('B: moving a booking off the block: ' || s); end if;
  perform public.spa_unblock_time(org, ids[1]);
  select count(*) into n from public.spa_appointments where clash;
  if n <> 0 or exists (select 1 from public.spa_blocks where id = ids[1]) then bad := bad || format('B: unblocking left %s clashes', n); end if;
  s := pg_temp.try(format('select public.spa_unblock_time(%L,%L)', org, ids[1]));
  if s not like '42501%' then bad := bad || ('B: unblocking twice: ' || s); end if;
  -- outside opening hours a forced block still marks what is in it
  reset role;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, room_id, starts_at, ends_at, source, connection_id)
  values (org, loc, dep_spa, tt, rt, pg_temp.lt('2035-01-11 19:00'), pg_temp.lt('2035-01-11 21:00'), 'integration', conn) returning id into a_imp;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  ids := public.spa_block_time(org, loc, array[rt], null, pg_temp.lt('2035-01-11 19:00'), pg_temp.lt('2035-01-11 20:00'), null, true);
  if not (select clash from public.spa_appointments where id = a_imp) then bad := bad || 'B: an evening import under a block is no clash'::text; end if;
  perform public.spa_unblock_time(org, ids[1]);
  -- asking twice for the same block keeps one
  ids := public.spa_block_time(org, loc, array[r2, r2], null, pg_temp.lt('2035-01-12 10:00'), pg_temp.lt('2035-01-12 11:00'), 'One', false);
  ids := ids || public.spa_block_time(org, loc, array[r2], null, pg_temp.lt('2035-01-12 10:00'), pg_temp.lt('2035-01-12 11:00'), 'Two', false);
  if cardinality(ids) <> 2 or ids[1] <> ids[2] or (select reason from public.spa_blocks where id = ids[1]) is distinct from 'Two' then
    bad := bad || 'B: the same block was stored twice'::text;
  end if;
  reset role;
  if exists (select 1 from public.audit_logs where entity_type = 'spa_blocks' and organisation_id = org and changes ? 'reason')
     or (select count(distinct action) from public.audit_logs where entity_type = 'spa_blocks' and organisation_id = org) < 2 then
    bad := bad || 'B: the audit log must record blocks without their reason'::text;
  end if;
  -- what a block may be
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  for k, q in select x.n, format('select public.spa_block_time(%L,%L,%s,%s,%s,%s,%s,false)', org, loc, x.r, x.t, x.f, x.e, x.why)
    from (values
      ('no target', 'null', 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('31 targets', '(select array_agg(gen_random_uuid()) from generate_series(1,31))', 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('a room of the lodge', format('array[%L]::uuid[]', r_l), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('another business''s room', format('array[%L]::uuid[]', r_b), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('an empty target', format('array[%L,null]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('someone who does no treatment', 'null', format('array[%L]::uuid[]', m ->> 'rm'), quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), 'null'),
      ('four minutes', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 10:04')), 'null'),
      ('backwards', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 09:00')), 'null'),
      ('over a day', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-16 10:01')), 'null'),
      ('no end', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), 'null', 'null'),
      ('for ever', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal('infinity'), 'null'),
      ('a long reason', format('array[%L]::uuid[]', r1), 'null', quote_literal(pg_temp.lt('2035-01-15 10:00')), quote_literal(pg_temp.lt('2035-01-15 11:00')), quote_literal(repeat('x', 81)))) x(n, r, t, f, e, why)
  loop
    s := pg_temp.try(q);
    if s not like '22023%' then bad := bad || format('B: %s: %s', k, s); end if;
  end loop;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- C confirming: the whole booking, undone the same way, only while a guest is still to arrive
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'rc')::uuid);
  set local role authenticated;
  if (select confirmed_at from public.spa_bookings where id = b2) is not null then bad := bad || 'C: a new booking starts confirmed'::text; end if;
  perform public.spa_confirm_booking(org, b2, true);
  perform public.spa_confirm_booking(org, b2, true);
  if (select confirmed_by from public.spa_bookings where id = b2 and confirmed_at is not null) is distinct from (u ->> 'rc')::uuid
     or (select count(*) from public.spa_appointment_events e join public.spa_appointments a on a.id = e.appointment_id where a.booking_id = b2 and e.kind = 'confirmed') <> 2
     or exists (select 1 from public.spa_appointments where booking_id = b2 and status <> 'booked') then
    bad := bad || 'C: confirming (once per guest in the history, statuses kept)'::text;
  end if;
  select id into a3 from public.spa_appointments where booking_id = b2 and therapist_id = (m ->> 'th')::uuid;
  perform public.spa_move_group(org, a3, (m ->> 'th')::uuid, rc, pg_temp.lt('2035-01-10 14:00'), pg_temp.seen(a3));
  if (select confirmed_at from public.spa_bookings where id = b2) is null then bad := bad || 'C: a move lost the confirmation'::text; end if;
  perform public.spa_confirm_booking(org, b2, false);
  if (select num_nonnulls(confirmed_at, confirmed_by) from public.spa_bookings where id = b2) <> 0
     or (select count(*) from public.spa_appointment_events e join public.spa_appointments a on a.id = e.appointment_id where a.booking_id = b2 and e.kind = 'unconfirmed') <> 2 then
    bad := bad || 'C: undoing'::text;
  end if;
  perform public.spa_set_status(org, a3, 'checked_in');
  s := pg_temp.try(format('select public.spa_confirm_booking(%L,%L,true)', org, b2));
  if s <> 'allowed' then bad := bad || ('C: one guest of two still to come: ' || s); end if;
  perform public.spa_set_booking_status(org, b2, 'checked_in');
  foreach k in array array['true', 'false'] loop
    s := pg_temp.try(format('select public.spa_confirm_booking(%L,%L,%s)', org, b2, k));
    if s not like '22023%' then bad := bad || format('C: %s when everyone has arrived: %s', k, s); end if;
  end loop;
  s := pg_temp.try(format('select public.spa_confirm_booking(%L,%L,null)', org, b1));
  if s not like '22023%' then bad := bad || ('C: neither yes nor no: ' || s); end if;
  perform public.spa_confirm_booking(org, (select booking_id from public.spa_appointments where id = a_imp), true);
  if (select count(*) from public.spa_bookings where confirmed_at is not null) <> 1 then bad := bad || 'C: an imported booking'::text; end if;
  reset role;
  update public.spa_bookings set status = 'requested' where id = b1;
  perform pg_temp.act((u ->> 'rc')::uuid);
  set local role authenticated;
  perform public.spa_confirm_booking(org, b1, true);
  if (select status from public.spa_bookings where id = b1) <> 'confirmed' then bad := bad || 'C: a request stays a request'::text; end if;
  perform public.spa_set_booking_status(org, b1, 'cancelled');
  s := pg_temp.try(format('select public.spa_confirm_booking(%L,%L,true)', org, b1));
  if s not like '22023%' then bad := bad || ('C: a cancelled booking: ' || s); end if;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- G group moves. A couple at 10:00 on 16/01 (th and t2 in the couples room), a thermal party of 3 at 10:00.
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'th')::uuid);
  set local role authenticated;
  j := public.spa_book_booking(org, loc, jsonb_build_object('guest_name', 'Pair', 'lines', jsonb_build_array(
    jsonb_build_object('treatment_id', tc, 'therapist_ids', jsonb_build_array(m ->> 'th', m ->> 't2'), 'room_id', rc, 'starts_at', pg_temp.lt('2035-01-16 10:00')),
    jsonb_build_object('treatment_id', tr, 'therapist_id', m ->> 'th', 'room_id', r1, 'starts_at', pg_temp.lt('2035-01-16 16:00')))));
  b1 := (j ->> 'booking_id')::uuid;
  select id into a1 from public.spa_appointments where booking_id = b1 and treatment_id = tc and therapist_id = (m ->> 'th')::uuid;
  select id into a2 from public.spa_appointments where booking_id = b1 and treatment_id = tc and therapist_id = (m ->> 't2')::uuid;
  n := public.spa_move_group(org, a1, (m ->> 'th')::uuid, rc, pg_temp.lt('2035-01-16 10:15'), pg_temp.seen(a1));   -- over its own old slot
  if n <> 2 or (select count(*) from public.spa_appointments where booking_id = b1 and starts_at = pg_temp.lt('2035-01-16 10:15')
       and ends_at = pg_temp.lt('2035-01-16 11:15') and not clash) <> 2
     or (select starts_at from public.spa_appointments where booking_id = b1 and treatment_id = tr) <> pg_temp.lt('2035-01-16 16:00')
     or (select count(*) from public.spa_appointment_events where kind = 'moved' and appointment_id in (a1, a2)
         and from_value = '16/01/2035 10:00' and to_value = '16/01/2035 10:15' and actor_id = (u ->> 'th')::uuid) <> 2 then
    bad := bad || format('G: a couple moves together (%s)', n);
  end if;
  if public.spa_move_group(org, a1, (m ->> 'th')::uuid, rc, pg_temp.lt('2035-01-16 10:15'), pg_temp.seen(a1)) <> 0 then bad := bad || 'G: a drop where it was counts as a move'::text; end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 't2', rc, pg_temp.lt('2035-01-16 11:00')));
  if s not like '22023 Each guest needs their own therapist%' then bad := bad || ('G: both guests with one therapist: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', r1, pg_temp.lt('2035-01-16 11:00')));
  if s <> '23P01 There is 1 place free then, and this needs 2.' then bad := bad || ('G: a couple in a single room: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', rc, pg_temp.lt('2035-01-16 15:30')));
  if s <> '23P01 That clashes with another booking.' then bad := bad || ('G: the therapist is busy then: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'rm', rc, pg_temp.lt('2035-01-16 11:00')));
  if s not like '22023%' then bad := bad || ('G: not a therapist: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,null, pg_temp.seen(%2$L))', org, a1, m ->> 'th', rc));
  if s not like '22023%' then bad := bad || ('G: no time: ' || s); end if;
  reset role;
  -- a third therapist: only the dragged guest changes hands
  insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id) values (org, (m ->> 'rc')::uuid, tc);
  perform pg_temp.act((u ->> 'th')::uuid);
  set local role authenticated;
  perform public.spa_move_group(org, a2, (m ->> 'rc')::uuid, rc, pg_temp.lt('2035-01-16 10:15'), pg_temp.seen(a2));
  if (select array_agg(therapist_id order by id = a2) from public.spa_appointments where id in (a1, a2))
     is distinct from array[(m ->> 'th')::uuid, (m ->> 'rc')::uuid] then bad := bad || 'G: the wrong guest changed therapist'::text; end if;
  -- a cancelled guest stays behind
  perform public.spa_set_status(org, a2, 'cancelled');
  if public.spa_move_group(org, a1, (m ->> 'th')::uuid, rc, pg_temp.lt('2035-01-16 11:00'), pg_temp.seen(a1)) <> 1
     or (select starts_at from public.spa_appointments where id = a2) <> pg_temp.lt('2035-01-16 10:15') then bad := bad || 'G: a cancelled guest moved'::text; end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a2, m ->> 'rc', rc, pg_temp.lt('2035-01-16 12:00')));
  if s not like '22023%' then bad := bad || ('G: moving a cancelled guest: ' || s); end if;
  -- thermal parties: 3 at 10:00 and 6 at 13:00 in a suite for 8
  j := public.spa_book_many(org, loc, tt, rt, pg_temp.lt('2035-01-16 10:00'), '[{"guest_name":"Three","guests":3}]');
  b1 := (j -> 0 ->> 'booking_id')::uuid;
  perform public.spa_book_many(org, loc, tt, rt, pg_temp.lt('2035-01-16 13:00'), '[{"guest_name":"Six","guests":6}]');
  select id into a1 from public.spa_appointments where booking_id = b1 limit 1;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,null,%L,%L, pg_temp.seen(%2$L))', org, a1, rt, pg_temp.lt('2035-01-16 11:30')));
  if s <> '23P01 There are 2 places free then, and this needs 3.' then bad := bad || ('G: more guests than places: ' || s); end if;
  begin
    perform public.spa_move_group(org, a1, null, rt, pg_temp.lt('2035-01-16 11:30'), pg_temp.seen(a1));
  exception when others then null;
  end;
  if (select count(*) from public.spa_appointments where booking_id = b1 and starts_at = pg_temp.lt('2035-01-16 10:00')) <> 3 then
    bad := bad || 'G: a refused group moved in part'::text;
  end if;
  if public.spa_move_group(org, a1, null, rt, pg_temp.lt('2035-01-16 11:00'), pg_temp.seen(a1)) <> 3 then bad := bad || 'G: a party into free places'::text; end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', rt, pg_temp.lt('2035-01-16 11:00')));
  if s not like '22023%' then bad := bad || ('G: a therapist on a thermal party: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,null,%L,%L, pg_temp.seen(%2$L))', org, a_imp, rt, pg_temp.lt('2035-01-16 09:00')));
  if s not like '55000%' then bad := bad || ('G: an imported line: ' || s); end if;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- S a change from a screen that is out of date is refused, and changes nothing. Three thermal guests at 10:00 and a massage.
  before := cardinality(bad);
  delete from public.spa_blocks where organisation_id = org;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  j := public.spa_book_many(org, loc, tt, rt, pg_temp.lt('2035-02-05 10:00'), '[{"guest_name":"Party","guests":3}]');
  b1 := (j -> 0 ->> 'booking_id')::uuid;
  select id into a1 from public.spa_appointments where booking_id = b1 order by id limit 1;
  select id into a3 from public.spa_appointments where booking_id = b1 order by id desc limit 1;
  a2 := public.spa_book(org, loc, tr, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-02-05 09:00'), 'Solo', null);
  for i in 1..3 loop
    j := pg_temp.seen(a2);
    k := (array['a later time', 'another therapist', 'another room'])[i];
    perform public.spa_move_group(org, a2, case i when 2 then (m ->> 't2')::uuid else (m ->> 'th')::uuid end,
      case i when 3 then r2 else r1 end, pg_temp.lt(case i when 1 then '2035-02-05 14:00' else '2035-02-05 09:00' end), j);
    at_ := (select updated_at from public.spa_appointments where id = a2);
    s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L,%L)', org, a2, m ->> 'th', r1, pg_temp.lt('2035-02-05 11:00'), j));
    if s <> 'SP409 Somebody else has moved this booking since you opened the diary. Nothing was changed.' then bad := bad || format('S: %s: %s', k, s); end if;
    -- the one-line move on the booking's own page, with and without saying where it was
    s := pg_temp.try(format('select public.spa_move(%L,%L,%L,%L,%L,%L)', org, a2, m ->> 'th', r1, pg_temp.lt('2035-02-05 11:00'), j));
    if s not like 'SP409%' then bad := bad || format('S: spa_move, %s: %s', k, s); end if;
    s := pg_temp.try(format('select public.spa_move(%L,%L,%L,%L,%L,%L)', org, a2, m ->> 'th', r1, pg_temp.lt('2035-02-05 11:00'), pg_temp.seen(a2)));
    if s <> 'allowed' then bad := bad || format('S: spa_move from an up-to-date page: %s', s); end if;
    perform public.spa_move_group(org, a2, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-02-05 09:00'), pg_temp.seen(a2));
  end loop;
  -- somebody else has already put it where this person wants it: nothing to do, nothing lost
  j := pg_temp.seen(a2);
  perform public.spa_move_group(org, a2, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-02-05 12:00'), j);
  if public.spa_move_group(org, a2, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-02-05 12:00'), j) <> 0 then bad := bad || 'S: the same move twice'::text; end if;
  -- the place is never left out, and what is sent must be a list of places
  foreach q in array array['null', '''[]''', '''{}''', '''[{}]''', '''"x"'''] loop
    s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L,%s)', org, a2, m ->> 'th', r1, pg_temp.lt('2035-02-05 13:00'), q));
    if s not like '22023%' and s not like 'SP409%' then bad := bad || format('S: with %s as the place: %s', q, s); end if;
  end loop;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L)', org, a2, m ->> 'th', r1, pg_temp.lt('2035-02-05 13:00')));
  if s not like '42883%' then bad := bad || ('S: a move that does not say where the booking was: ' || s); end if;
  -- the guests who would move must be the guests on the screen: one more, one fewer, one elsewhere
  j := pg_temp.seen(a1);
  foreach q in array array[(j - 0)::text, (j || jsonb_build_array((pg_temp.seen(a2)) -> 0))::text,
      jsonb_set(j, '{2,starts_at}', to_jsonb(pg_temp.lt('2035-02-05 10:15')))::text] loop
    s := pg_temp.try(format('select public.spa_move_group(%L,%L,null,%L,%L,%L)', org, a1, rt, pg_temp.lt('2035-02-05 11:00'), q));
    if s not like 'SP409%' then bad := bad || ('S: other guests than those seen: ' || s); end if;
  end loop;
  perform public.spa_set_status(org, a3, 'cancelled');
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,null,%L,%L,%L)', org, a1, rt, pg_temp.lt('2035-02-05 11:00'), j));
  if s not like 'SP409%' then bad := bad || ('S: a guest has been cancelled since: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,null,%L,%L,%L)', org, a3, rt, pg_temp.lt('2035-02-05 11:00'), j));
  if s <> '22023 This booking has been cancelled.' then bad := bad || ('S: moving what has just been cancelled: ' || s); end if;
  if (select count(*) from public.spa_appointments where booking_id = b1 and starts_at = pg_temp.lt('2035-02-05 10:00')) <> 3
     or (select starts_at from public.spa_appointments where id = a2) <> pg_temp.lt('2035-02-05 12:00') then
    bad := bad || 'S: a refused move changed something'::text;
  end if;
  -- cancelling somebody who has arrived since: refused from the old screen, allowed from a new one or without saying
  perform public.spa_set_status(org, a2, 'checked_in');
  select booking_id into b2 from public.spa_appointments where id = a2;
  for k, q, s in select * from (values
    ('line, seen as booked', format('select public.spa_set_status(%L,%L,''cancelled'',''booked'')', org, a2), 'no'),
    ('line, seen as arrived', format('select public.spa_set_status(%L,%L,''cancelled'',''checked_in'')', org, a2), 'yes'),
    ('line, not said', format('select public.spa_set_status(%L,%L,''cancelled'')', org, a2), 'yes'),
    ('line, completed', format('select public.spa_set_status(%L,%L,''completed'',''checked_in'')', org, a2), 'yes'),
    ('booking, nobody seen to arrive', format('select public.spa_set_booking_status(%L,%L,''cancelled'',0)', org, b2), 'no'),
    ('booking, one seen to arrive', format('select public.spa_set_booking_status(%L,%L,''cancelled'',1)', org, b2), 'yes'),
    ('booking, not said', format('select public.spa_set_booking_status(%L,%L,''cancelled'')', org, b2), 'yes')) c
  loop
    k := k || ': ' || pg_temp.try(q);
    if (s = 'yes' and k not like '%: allowed')
       or (s = 'no' and k not like '%: SP409 This guest has been checked in since you opened the page. Nothing was changed.') then bad := bad || ('S: cancel ' || k); end if;
  end loop;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- M several bookings at once: all or nothing
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'rc')::uuid);
  set local role authenticated;
  at_ := pg_temp.lt('2035-01-17 10:00');
  j := public.spa_book_many(org, loc, tt, rt, at_, '[{"guest_name":" Ann ","guests":2,"guest_stay_ref":"101","payment":"room_charge"},{"guest_name":"Bob","guests":1},{"guest_name":"Cy","guests":3,"payment":"desk"}]');
  if jsonb_array_length(j) <> 3
     or (select string_agg(b.guest_name || b.party_size || b.payment || coalesce(b.guest_stay_ref, '') || b.total_pence || (b.ref = e.x ->> 'ref')::text, ' ' order by e.o)
         from jsonb_array_elements(j) with ordinality e(x, o) join public.spa_bookings b on b.id = (e.x ->> 'booking_id')::uuid)
        is distinct from 'Ann2room_charge1019000true Bob1unpaid4500true Cy3desk13500true'
     or (select count(*) from public.spa_appointments where room_id = rt and starts_at = at_ and therapist_id is null and not clash
         and ends_at = at_ + interval '2 hours') <> 6 then
    bad := bad || ('M: three bookings for six guests: ' || j::text);
  end if;
  select count(*) into n from public.spa_bookings;
  for k, q in select x.n, format('select public.spa_book_many(%L,%L,%L,%L,%L,%L)', org, loc, coalesce(x.t, tt), coalesce(x.r, rt), x.at, x.b)
    from (values
      ('23P01 There are 2 places free then, and this needs 3.', null::uuid, null::uuid, at_, '[{"guest_name":"D","guests":2},{"guest_name":"E","guests":1}]'),
      ('22023 This treatment needs a therapist%', tr, r1, at_, '[{"guest_name":"D","guests":1}]'),
      ('22023 Booking 2:%name%', null, null, at_, '[{"guest_name":"D","guests":1},{"guest_name":" ","guests":1}]'),
      ('22023 Booking 1:%guests%', null, null, at_, '[{"guest_name":"D","guests":0}]'),
      ('22023 Booking 1:%guests%', null, null, at_, '[{"guest_name":"D","guests":21}]'),
      ('22023 Booking 1:%guests%', null, null, at_, '[{"guest_name":"D","guests":1.5}]'),
      ('22023 Booking 1:%guests%', null, null, at_, '[{"guest_name":"D"}]'),
      ('22023 Booking 2:%room number%', null, null, at_, '[{"guest_name":"D","guests":1},{"guest_name":"E","guests":1,"payment":"room_charge"}]'),
      ('22023 Booking 1:%pay%', null, null, at_, '[{"guest_name":"D","guests":1,"payment":"voucher"}]'),
      ('22023 %1 to 20%', null, null, at_, '[]'),
      ('22023 %1 to 20%', null, null, at_, '{"guest_name":"D"}'),
      ('22023 %1 to 20%', null, null, at_, (select jsonb_agg(jsonb_build_object('guest_name', 'D', 'guests', 1))::text from generate_series(1, 21))),
      ('22023 %40 guests%', null, null, at_, '[{"guest_name":"D","guests":20},{"guest_name":"E","guests":20},{"guest_name":"F","guests":1}]'),
      ('22023 Booking 1:%', null, null, at_, '["D"]'),
      ('22023 Choose a room.', null, r_l, at_, '[{"guest_name":"D","guests":1}]'),
      ('22023 Choose a treatment.', t_l, null, at_, '[{"guest_name":"D","guests":1}]'),
      ('22023 Choose a start time.', null, null, null, '[{"guest_name":"D","guests":1}]'),
      ('23P01 Not enough equipment%', tq, rq, at_, '[{"guest_name":"D","guests":2},{"guest_name":"E","guests":2}]')) x(n, t, r, at, b)
  loop
    s := pg_temp.try(q);
    if s not like k then bad := bad || format('M: expected %s, got %s', k, s); end if;
  end loop;
  -- without the undo of the checks above: a refusal leaves nothing behind
  begin
    perform public.spa_book_many(org, loc, tt, rt, at_, '[{"guest_name":"D","guests":1},{"guest_name":"E","guests":1,"payment":"room_charge"}]');
    bad := bad || 'M: a room charge with no room'::text;
  exception when others then null;
  end;
  select count(*) into n2 from public.spa_bookings;
  if n <> n2 then bad := bad || format('M: refusals left %s bookings', n2 - n); end if;
  j := public.spa_book_many(org, loc, tt, rt, at_, '[{"guest_name":"D","guests":2}]');
  s := pg_temp.try(format('select public.spa_book_many(%L,%L,%L,%L,%L,%L)', org, loc, tt, rt, at_ + interval '119 minutes', '[{"guest_name":"E","guests":1}]'));
  if s <> '23P01 There are no places free then, and this needs 1.' then bad := bad || ('M: a full suite: ' || s); end if;
  reset role;
  if pg_temp.peak(rt, date '2035-01-17') <> 8 or pg_temp.peak(rt, date '2035-01-16') > 8 then bad := bad || 'M: the suite is over its places'::text; end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- D clock-change days (25/03/2035 loses an hour, 28/10/2035 gains one) and closing time (18:00)
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  a1 := public.spa_book(org, loc, tr, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-03-24 09:00'), 'Clock', null);
  perform public.spa_move_group(org, a1, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-03-25 09:00'), pg_temp.seen(a1));
  if (select starts_at = timestamptz '2035-03-25 08:00+00' and ends_at = timestamptz '2035-03-25 09:00+00' from public.spa_appointments where id = a1) is not true then
    bad := bad || 'D: 09:00 on the day the clocks go forward'::text;
  end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', r1, timestamptz '2035-03-26 07:45+00'));
  if s <> '22023 The spa is closed then.' then bad := bad || ('D: 08:45 summer time: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', r1, pg_temp.lt('2035-03-26 17:15')));
  if s <> '22023 The spa is closed then.' then bad := bad || ('D: past closing: ' || s); end if;
  s := pg_temp.try(format('select public.spa_move_group(%L,%L,%L,%L,%L, pg_temp.seen(%2$L))', org, a1, m ->> 'th', r1, pg_temp.lt('2035-03-26 17:00')));
  if s <> 'allowed' then bad := bad || ('D: up to closing: ' || s); end if;
  s := pg_temp.try(format('select public.spa_book_many(%L,%L,%L,%L,%L,%L)', org, loc, tt, rt, pg_temp.lt('2035-03-26 16:15'), '[{"guest_name":"X","guests":1}]'));
  if s <> '22023 The spa is closed then.' then bad := bad || ('D: several bookings past closing: ' || s); end if;
  -- a whole London day can be blocked on both days, and no more than that
  foreach k in array array['2035-03-25', '2035-10-28', '2035-06-04'] loop
    s := pg_temp.try(format('select public.spa_block_time(%L,%L,array[%L]::uuid[],null,%L,%L,null,false)', org, loc, r2, pg_temp.lt(k), pg_temp.lt((k::date + 1)::text)));
    if s <> 'allowed' then bad := bad || format('D: the whole of %s: %s', k, s); end if;
    s := pg_temp.try(format('select public.spa_block_time(%L,%L,array[%L]::uuid[],null,%L,%L,null,false)', org, loc, r2, pg_temp.lt(k), pg_temp.lt((k::date + 1)::text) + interval '5 minutes'));
    if s not like '22023%' then bad := bad || format('D: more than %s: %s', k, s); end if;
  end loop;
  perform public.spa_block_time(org, loc, array[r2], null, pg_temp.lt('2035-10-28 09:00'), pg_temp.lt('2035-10-28 10:00'), null, false);
  s := pg_temp.try(format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r2, timestamptz '2035-10-28 09:00+00'));
  k := pg_temp.try(format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r2, timestamptz '2035-10-28 10:00+00'));
  if s <> '22023 That time is blocked in the diary.' or k <> 'allowed' then bad := bad || format('D: a block on the day the clocks go back: %s, %s', s, k); end if;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- W a cancelled slot that is now blocked is not offered to the waitlist
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  a1 := public.spa_book(org, loc, tr, (m ->> 'th')::uuid, r1, pg_temp.lt('2035-02-05 10:00'), 'Gone', null);
  perform public.spa_set_status(org, a1, 'cancelled');
  wl := public.spa_save_waitlist(org, null, loc, jsonb_build_object('on_date', '2035-02-05', 'guest_name', 'Wendy', 'treatment_id', tr));
  select count(*) into n from public.action_centre(org) c where c.kind = 'spa_waitlist_match';
  foreach k in array array['room', 'therapist'] loop
    ids := public.spa_block_time(org, loc, case when k = 'room' then array[r1] end, case when k = 'therapist' then array[(m ->> 'th')::uuid] end,
      pg_temp.lt('2035-02-05 10:30'), pg_temp.lt('2035-02-05 12:00'), null, false);
    select count(*) into n2 from public.action_centre(org) c where c.kind = 'spa_waitlist_match';
    if n <> 1 or n2 <> 0 then bad := bad || format('W: %s blocked: %s offers before, %s after', k, n, n2); end if;
    perform public.spa_unblock_time(org, ids[1]);
  end loop;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- K changing a block: one row, one room or therapist. Nothing it did not have to ask before is asked again.
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  bl := (public.spa_block_time(org, loc, array[r1], null, pg_temp.lt('2035-02-12 10:00'), pg_temp.lt('2035-02-12 11:00'), 'First', false))[1];
  reset role;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  j := pg_temp.block_seen(bl);
  -- over its own old time, to another kind of place, with another reason
  perform public.spa_edit_block(org, bl, null, (m ->> 'th')::uuid, pg_temp.lt('2035-02-12 10:30'), pg_temp.lt('2035-02-12 12:00'), '  Training ', false, j);
  if (select count(*) from public.spa_blocks b where b.id = bl and b.room_id is null and b.therapist_id = (m ->> 'th')::uuid
        and b.starts_at = pg_temp.lt('2035-02-12 10:30') and b.ends_at = pg_temp.lt('2035-02-12 12:00') and b.reason = 'Training'
        and b.department_id = dep_spa and b.created_by = (u ->> 'o')::uuid) <> 1
     or (select count(*) from public.spa_blocks b where (b.starts_at at time zone 'Europe/London')::date = date '2035-02-12') <> 1 then
    bad := bad || 'K: the change was not stored on the same block'::text;
  end if;
  -- the old place is free and the new one is not
  s := pg_temp.try(format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 't2', r1, pg_temp.lt('2035-02-12 10:00')));
  k := pg_temp.try(format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r2, pg_temp.lt('2035-02-12 11:30')));
  if s <> 'allowed' or k <> '22023 That time is blocked in the diary.' then bad := bad || format('K: old place %s, new place %s', s, k); end if;
  -- a second person whose screen still shows the first version, in whole or in any one part
  for k, q in select * from (values
    ('the first version', j::text),
    ('start', (pg_temp.block_seen(bl) || jsonb_build_object('starts_at', pg_temp.lt('2035-02-12 10:00')))::text),
    ('end', (pg_temp.block_seen(bl) || jsonb_build_object('ends_at', pg_temp.lt('2035-02-12 11:00')))::text),
    ('place', (pg_temp.block_seen(bl) || jsonb_build_object('therapist_id', m ->> 't2'))::text),
    ('reason', (pg_temp.block_seen(bl) || '{"reason":"First"}')::text),
    ('no reason', (pg_temp.block_seen(bl) - 'reason')::text)) x(a, b)
  loop
    s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,''Mine'',true,%L)', org, bl, r2, pg_temp.lt('2035-02-12 14:00'), pg_temp.lt('2035-02-12 15:00'), q));
    if s <> 'SP409 Somebody else has changed this blocked time since you opened it. Nothing was changed.' then bad := bad || format('K: stale %s: %s', k, s); end if;
    s := pg_temp.try(format('select public.spa_unblock_time(%L,%L,%L)', org, bl, q));
    if s not like 'SP409%' then bad := bad || format('K: removing with a stale %s: %s', k, s); end if;
  end loop;
  foreach q in array array['null', '''[]''', '''"x"'''] loop
    s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,%s)', org, bl, r2, pg_temp.lt('2035-02-12 14:00'), pg_temp.lt('2035-02-12 15:00'), q));
    if s not like '22023%' then bad := bad || format('K: seen %s: %s', q, s); end if;
  end loop;
  -- removing: with what is there now, and as the app that is live until this one sends it
  s := pg_temp.try(format('select public.spa_unblock_time(%L,%L,pg_temp.block_seen(%2$L))', org, bl));
  k := pg_temp.try(format('select public.spa_unblock_time(p_org => %L, p_block => %L)', org, bl));
  if s <> 'allowed' or k <> 'allowed' then bad := bad || format('K: removing: %s, %s', s, k); end if;
  -- what a changed block may be: as for a new one
  for k, q in select x.n, format('select public.spa_edit_block(%L,%L,%s,%s,%s,%s,%s,false,pg_temp.block_seen(%2$L))', org, bl, x.r, x.t, x.f, x.e, x.why)
    from (values
      ('no target', 'null', 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), 'null'),
      ('two targets', quote_literal(r1), quote_literal(m ->> 'th'), quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), 'null'),
      ('a room of the lodge', quote_literal(r_l), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), 'null'),
      ('another business''s room', quote_literal(r_b), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), 'null'),
      ('someone who does no treatment', 'null', quote_literal(m ->> 'rm'), quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), 'null'),
      ('four minutes', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 14:04')), 'null'),
      ('backwards', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 13:00')), 'null'),
      ('over a day', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-13 14:01')), 'null'),
      ('no end', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), 'null', 'null'),
      ('for ever', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal('infinity'), 'null'),
      ('a long reason', quote_literal(r1), 'null', quote_literal(pg_temp.lt('2035-02-12 14:00')), quote_literal(pg_temp.lt('2035-02-12 15:00')), quote_literal(repeat('x', 81)))) x(n, r, t, f, e, why)
  loop
    s := pg_temp.try(q);
    if s not like '22023%' then bad := bad || format('K: %s: %s', k, s); end if;
  end loop;
  -- exactly on top of another block of the same room: the diary would hide one under the other
  bl_l := (public.spa_block_time(org, loc, array[r2], null, pg_temp.lt('2035-02-12 16:00'), pg_temp.lt('2035-02-12 17:00'), null, false))[1];
  s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, bl, r2, pg_temp.lt('2035-02-12 16:00'), pg_temp.lt('2035-02-12 17:00')));
  if s <> '22023 That room or therapist is already blocked for exactly that time.' then bad := bad || ('K: a second copy: ' || s); end if;
  -- over bookings: refused with how many, then forced; a clash goes when the block moves off it
  a1 := public.spa_book(org, loc, tr, (m ->> 't2')::uuid, r1, pg_temp.lt('2035-02-13 10:00'), 'Under', null);
  q := format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, bl, r1, pg_temp.lt('2035-02-13 10:30'), pg_temp.lt('2035-02-13 11:30'));
  s := pg_temp.try(q);
  if s <> 'P0001 There are 1 bookings in that time. Move them first, or block anyway.' then bad := bad || ('K: over a booking: ' || s); end if;
  perform public.spa_edit_block(org, bl, r1, null, pg_temp.lt('2035-02-13 10:30'), pg_temp.lt('2035-02-13 11:30'), null, true, pg_temp.block_seen(bl));
  if not (select clash from public.spa_appointments where id = a1) then bad := bad || 'K: a forced change marks no clash'::text; end if;
  s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,''Words only'',false,pg_temp.block_seen(%2$L))', org, bl, r1, pg_temp.lt('2035-02-13 10:30'), pg_temp.lt('2035-02-13 11:30')));
  if s <> 'allowed' then bad := bad || ('K: changing only the reason asks about bookings again: ' || s); end if;
  perform public.spa_edit_block(org, bl, r1, null, pg_temp.lt('2035-02-13 14:00'), pg_temp.lt('2035-02-13 15:00'), null, false, pg_temp.block_seen(bl));
  if (select clash from public.spa_appointments where id = a1) then bad := bad || 'K: the clash stays after the block has moved'::text; end if;
  reset role;
  -- a room no longer used keeps its block and the block can still be changed; no block can be moved to that room
  update public.spa_rooms set archived_at = now() where id = r2;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, bl_l, r2, pg_temp.lt('2035-02-12 16:30'), pg_temp.lt('2035-02-12 17:00')));
  k := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, bl, r2, pg_temp.lt('2035-02-12 14:00'), pg_temp.lt('2035-02-12 15:00')));
  if s <> 'allowed' or k <> '22023 Choose a room.' then bad := bad || format('K: an archived room: %s, %s', s, k); end if;
  -- gone since
  j := pg_temp.block_seen(bl_l);
  perform public.spa_unblock_time(org, bl_l, j);
  s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,%L)', org, bl_l, r1, pg_temp.lt('2035-02-12 14:00'), pg_temp.lt('2035-02-12 15:00'), j));
  if s not like '42501%' then bad := bad || ('K: changing a removed block: ' || s); end if;
  reset role;
  update public.spa_rooms set archived_at = null where id = r2;
  -- the audit log says who changed what, never the reason
  if not exists (select 1 from public.audit_logs where entity_type = 'spa_blocks' and entity_id = bl and action = 'update'
                 and actor_id = (u ->> 'sm')::uuid and changes ? 'starts_at' and changes ? 'therapist_id')
     or exists (select 1 from public.audit_logs where entity_type = 'spa_blocks' and organisation_id = org and changes ? 'reason') then
    bad := bad || 'K: the audit log of a change'::text;
  end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- N past midnight. This spa now has no opening hours, so that it can be booked at night. Room 1, th and the suite are
  -- blocked from 20:00 until 08:00: an ordinary night, and the nights the clocks change (29/03 and 25/10/2036).
  before := cardinality(bad);
  delete from public.spa_opening_hours where location_id = loc;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  for k, n in select * from (values ('2035-02-19', 12), ('2036-03-29', 11), ('2036-10-25', 13)) x(d, h) loop
    ids := public.spa_block_time(org, loc, array[r1, rt], array[(m ->> 'th')::uuid], pg_temp.lt(k || ' 20:00'), pg_temp.lt((k::date + 1) || ' 08:00'), 'Night', false);
    if (select count(*) from public.spa_blocks where id = any (ids) and ends_at - starts_at = make_interval(hours => n)) <> 3 then
      bad := bad || format('N: %s is not %s hours', k, n);
    end if;
    a1 := public.spa_book(org, loc, tr, (m ->> 't2')::uuid, r2, pg_temp.lt(k || ' 12:00'), 'Mover', null);
    for who, at_, s in select * from (values
      ('19:00', pg_temp.lt(k || ' 19:00'), 'yes'), ('19:30', pg_temp.lt(k || ' 19:30'), 'no'), ('23:30', pg_temp.lt(k || ' 23:30'), 'no'),
      ('00:15', pg_temp.lt((k::date + 1) || ' 00:15'), 'no'), ('01:30 GMT', ((k::date + 1) || ' 01:30+00')::timestamptz, 'no'),
      ('07:30', pg_temp.lt((k::date + 1) || ' 07:30'), 'no'), ('08:00', pg_temp.lt((k::date + 1) || ' 08:00'), 'yes')) x(a, b, c)
    loop
      foreach q in array array[
        format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 't2', r1, at_),
        format('select public.spa_book(%L,%L,%L,%L,%L,%L,''X'',null)', org, loc, tr, m ->> 'th', r2, at_),
        format('select public.spa_book_booking(%L,%L,%L)', org, loc, jsonb_build_object('guest_name', 'X', 'lines',
          jsonb_build_array(jsonb_build_object('treatment_id', tr, 'therapist_id', m ->> 't2', 'room_id', r1, 'starts_at', at_)))),
        format('select public.spa_move(%L,%L,%L,%L,%L)', org, a1, m ->> 't2', r1, at_),
        format('select public.spa_move_group(%L,%L,%L,%L,%L,pg_temp.seen(%2$L))', org, a1, m ->> 'th', r2, at_),
        format('select public.spa_book_many(%L,%L,%L,%L,%L,%L)', org, loc, tt, rt, at_ - case when who = '19:00' then interval '1 hour' else interval '0' end, '[{"guest_name":"X","guests":2}]')]
      loop
        q := q || ' → ' || pg_temp.try(q);
        if (s = 'yes' and q not like '% → allowed') or (s = 'no' and q not like '% → 22023 That time is blocked in the diary.') then
          bad := bad || format('N: %s %s: %s', k, who, q);
        end if;
      end loop;
    end loop;
    -- free times on both days (07:00 to 22:00 with no opening hours): a massage of an hour, a thermal session of two
    for q, at_, s in select * from (values ('evening', pg_temp.lt(k), '19:00'), ('morning', pg_temp.lt((k::date + 1)::text), '08:00')) x(a, b, c) loop
      select string_agg(to_char(v.starts_at at time zone 'Europe/London', 'HH24:MI'), ',') into who
      from public.spa_availability(org, loc, (at_ at time zone 'Europe/London')::date, tr) v
      where ((m ->> 'th')::uuid = any (v.therapist_ids) or r1 = any (v.room_ids))
        and case when q = 'evening' then v.starts_at > pg_temp.lt(k || ' 19:00') else v.starts_at < pg_temp.lt((k::date + 1) || ' 08:00') end;
      select count(*) into n2 from public.spa_availability(org, loc, (at_ at time zone 'Europe/London')::date, tr) v
      where v.starts_at = at_ + (s || ':00')::interval + case when q = 'evening' then interval '0' else pg_temp.lt((k::date + 1) || ' 08:00') - at_ - interval '8 hours' end
        and (m ->> 'th')::uuid = any (v.therapist_ids) and r1 = any (v.room_ids);
      if who is not null or n2 <> 1 then bad := bad || format('N: free times %s %s: %s inside, %s at the edge', k, q, coalesce(who, 'none'), n2); end if;
      select count(*) into n2 from public.spa_availability(org, loc, (at_ at time zone 'Europe/London')::date, tt) v
      where case when q = 'evening' then v.starts_at > pg_temp.lt(k || ' 18:00') else v.starts_at < pg_temp.lt((k::date + 1) || ' 08:00') end;
      if n2 <> 0 then bad := bad || format('N: free thermal times %s %s: %s', k, q, n2); end if;
    end loop;
    -- the same block, changed: still past midnight, a day long at most on the London clock
    s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, ids[1], r1, pg_temp.lt(k || ' 22:00'), pg_temp.lt((k::date + 1) || ' 22:00')));
    if s <> 'allowed' then bad := bad || format('N: 24 hours from %s: %s', k, s); end if;
    s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, ids[1], r1, pg_temp.lt(k || ' 22:00'), pg_temp.lt((k::date + 1) || ' 22:05')));
    if s <> '22023 Block between 5 minutes and 24 hours.' then bad := bad || format('N: over 24 hours from %s: %s', k, s); end if;
    s := pg_temp.try(format('select public.spa_edit_block(%L,%L,%L,null,%L,%L,null,false,pg_temp.block_seen(%2$L))', org, ids[1], r1, pg_temp.lt(k || ' 22:00'), pg_temp.lt(k || ' 02:00')));
    if s <> '22023 The end must be after the start.' then bad := bad || format('N: an end before the start on %s: %s', k, s); end if;
  end loop;
  -- bookings on both sides of midnight: counted, marked, and cleared when the block ends before the second
  a1 := public.spa_book(org, loc, tr, (m ->> 't2')::uuid, r1, pg_temp.lt('2035-02-26 22:30'), 'Late', null);
  a2 := public.spa_book(org, loc, tr, (m ->> 't2')::uuid, r1, pg_temp.lt('2035-02-27 01:00'), 'Early', null);
  s := pg_temp.try(format('select public.spa_block_time(%L,%L,array[%L]::uuid[],null,%L,%L,null,false)', org, loc, r1, pg_temp.lt('2035-02-26 22:00'), pg_temp.lt('2035-02-27 02:00')));
  if s not like 'P0001 There are 2 bookings%' then bad := bad || ('N: over bookings on both days: ' || s); end if;
  ids := public.spa_block_time(org, loc, array[r1], null, pg_temp.lt('2035-02-26 22:00'), pg_temp.lt('2035-02-27 02:00'), null, true);
  select count(*) into n from public.spa_appointments where clash and id in (a1, a2);
  perform public.spa_edit_block(org, ids[1], r1, null, pg_temp.lt('2035-02-26 22:00'), pg_temp.lt('2035-02-27 00:30'), null, true, pg_temp.block_seen(ids[1]));
  select count(*) into n2 from public.spa_appointments where clash and id in (a1, a2);
  if n <> 2 or n2 <> 1 then bad := bad || format('N: clashes %s, then %s', n, n2); end if;
  perform public.spa_unblock_time(org, ids[1]);
  -- the waitlist: cancelled slots on both days that the night block now covers are not offered
  for at_ in select x from unnest(array[pg_temp.lt('2035-02-26 22:30'), pg_temp.lt('2035-02-27 01:00')]) x loop
    who := (select a.id from public.spa_appointments a where a.id in (a1, a2) and a.starts_at = at_)::text;
    perform public.spa_set_status(org, who::uuid, 'cancelled');
    perform public.spa_save_waitlist(org, null, loc, jsonb_build_object('on_date', (at_ at time zone 'Europe/London')::date, 'guest_name', 'Wanda', 'treatment_id', tr));
    select count(*) into n from public.action_centre(org) c where c.kind = 'spa_waitlist_match';
    ids := public.spa_block_time(org, loc, array[r1], null, pg_temp.lt('2035-02-26 22:00'), pg_temp.lt('2035-02-27 02:00'), null, true);
    select count(*) into n2 from public.action_centre(org) c where c.kind = 'spa_waitlist_match';
    if n - n2 < 1 or n2 <> 1 then bad := bad || format('N: waitlist at %s: %s offers before, %s after', at_, n, n2); end if;
    perform public.spa_unblock_time(org, ids[1]);
  end loop;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- R a therapist or a member of staff who is removed: their blocks go; what they made or confirmed stays, unnamed
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'rc')::uuid);
  set local role authenticated;
  j := public.spa_book_many(org, loc, tt, rt, pg_temp.lt('2035-02-06 10:00'), '[{"guest_name":"Kept","guests":1}]');
  b1 := (j -> 0 ->> 'booking_id')::uuid;
  perform public.spa_confirm_booking(org, b1, true);
  reset role;
  delete from public.memberships where id = (m ->> 'th')::uuid;
  if exists (select 1 from public.spa_blocks where organisation_id = org and therapist_id is not null) then bad := bad || 'R: a removed therapist''s block stays'::text; end if;
  update public.spa_blocks set created_by = (u ->> 'rc')::uuid where organisation_id = org;
  delete from public.memberships where user_id = (u ->> 'rc')::uuid;
  delete from public.profiles where id = (u ->> 'rc')::uuid;
  if exists (select 1 from public.spa_blocks where organisation_id = org and created_by is not null)
     or not exists (select 1 from public.spa_blocks where organisation_id = org)
     or (select confirmed_at is not null and confirmed_by is null from public.spa_bookings where id = b1) is not true then
    bad := bad || 'R: a removed member''s name stays, or their work went'::text;
  end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- E a guest's export says when they confirmed, and names no member of staff
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  j := public.spa_booking_export(org, b1);
  if (j ->> 'confirmed_at')::timestamptz is distinct from (select confirmed_at from public.spa_bookings where id = b1)
     or j ->> 'confirmed_at' is null or j ? 'confirmed_by' then bad := bad || ('E: confirmed: ' || j::text); end if;
  perform public.spa_confirm_booking(org, b1, false);
  j := public.spa_booking_export(org, b1);
  if not j ? 'confirmed_at' or j ->> 'confirmed_at' is not null then bad := bad || ('E: not confirmed: ' || j::text); end if;
  reset role;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- O the nightly retention job deletes blocks that ended more than the spa's retention months ago (here 1; the lodge has
  -- the default 24), measured at London midnight, with nobody signed in
  before := cardinality(bad);
  update public.spa_settings set guest_retention_months = 1 where location_id = loc;
  delete from public.spa_blocks where organisation_id = org;
  insert into public.spa_blocks (organisation_id, location_id, room_id, starts_at, ends_at, reason)
  values (org, loc, r1, pg_temp.lt('2035-06-14 23:00'), pg_temp.lt('2035-06-14 23:59'), 'old'),
         (org, loc, r1, pg_temp.lt('2035-06-14 23:00'), pg_temp.lt('2035-06-15 00:00'), 'just kept'),
         (org, loc, r1, pg_temp.lt('2035-08-01 10:00'), pg_temp.lt('2035-08-01 11:00'), 'to come'),
         (org, loc2, r_l, pg_temp.lt('2035-06-14 10:00'), pg_temp.lt('2035-06-14 11:00'), 'lodge'),
         (org, loc2, r_l, pg_temp.lt('2033-07-14 10:00'), pg_temp.lt('2033-07-14 11:00'), 'lodge old');
  perform pg_temp.act(null);
  perform private.spa_consult_purge(date '2035-07-15');
  select string_agg(reason, ',' order by reason) into s from public.spa_blocks where organisation_id = org;
  if s is distinct from 'just kept,lodge,to come' then bad := bad || ('O: blocks left: ' || coalesce(s, 'none')); end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  if cardinality(bad) > 0 then
    raise exception 'SPA DIARY BOARD TEST FAILED (% of 15 passed): %', npass, array_to_string(bad, ' | ');
  end if;
  raise exception 'SPA DIARY BOARD TESTS PASSED (%/15)', npass;
end
$t$;
