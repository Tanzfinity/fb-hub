-- Taventra Hub · Goals of a person, a team and the business (plan "HR: the 7 pillars", task 8; G1 to G6 there, G5 is in hr_meetings_test).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR GOALS TESTS PASSED (6/6)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; q text; v text; npass int := 0; fails text[] := '{}'; who record;
  -- owner, general manager, two kitchen managers in one role, bar manager, HR for everybody, HR for the inn, Sam and Tom of the kitchen, owner of another business
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  ma uuid; mg uuid; mk uuid; mk2 uuid; mb uuid; mh uuid; ms uuid; mt uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  g text; t text; b text; s text; n int;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql, p_aal);
        if r like 'ERR%' then return left(r, 9); end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gr-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ug, uk, uk2, ub, uh, ul, us, ut, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'GR A', 'gr-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'GR B', 'gr-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kit;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', x.key, 'manual' from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, x.key from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hr_inn', 'HR at the inn');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r.id, 'hr.view' from public.roles r where r.organisation_id = org and r.key = 'hr_inn';
  for who in select * from (values (ug, 'general_manager', loc, null::uuid, 'Gail'), (uk, 'department_manager', loc, kit, 'Kim'), (uk2, 'department_manager', loc, kit, 'Kay'),
      (ub, 'department_manager', loc, bar, 'Bo'), (uh, 'hr_payroll', loc, null, 'Hana'), (ul, 'hr_inn', loc2, null, 'Lou'),
      (us, 'team_member', loc, kit, 'Sam'), (ut, 'team_member', loc, kit, 'Tom')) x(u, k, l, dp, n)
  loop
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, who.u, r.id, d - 100 from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, m, who.l, who.dp, true);
    update public.profiles set full_name = who.n || ' Test' where id = who.u;
  end loop;
  update public.profiles set full_name = 'Ada Test' where id = ua;
  select max(id::text) filter (where user_id = ua), max(id::text) filter (where user_id = ug), max(id::text) filter (where user_id = uk), max(id::text) filter (where user_id = uk2), max(id::text) filter (where user_id = ub),
         max(id::text) filter (where user_id = uh), max(id::text) filter (where user_id = us), max(id::text) filter (where user_id = ut)
    into ma, mg, mk, mk2, mb, mh, ms, mt from public.memberships where organisation_id = org;

  -- G1 a manager reaches the people they manage, never themselves, their own department only
  g := pg_temp.as_user(uk, format('select public.hr_add_goal(%L, ''person'', %L, null, null, ''Run the larder alone'', %L)', org, ms, d + 60));
  q := pg_temp.try_as(uk, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ug, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ua, format('select public.hr_growing(%L)', ms))
    || pg_temp.try_as(ub, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ut, format('select public.hr_growing(%L)', ms))
    || pg_temp.try_as(ub, format('select public.hr_add_goal(%L, ''person'', %L, null, null, ''Not yours to set'', null)', org, ms))
    || pg_temp.try_as(ut, format('select public.hr_update_goal(%L, ''done'', null, null)', g))
    || pg_temp.try_as(ub, format('select public.hr_update_goal(%L, ''done'', null, null)', g));
  v := pg_temp.as_user(uk, format('select public.hr_growing_list(%L)', org));
  if g like '________-%' and q = 'okokok' || repeat('ERR:42501', 5) and v like '%' || ms || '%' and v like '%' || mt || '%' and v not like '%' || mk || '%' and v not like '%' || mb || '%'
     and pg_temp.as_user(uk, format('select public.hr_growing(%L) ->> ''side''', mk)) = 'self' then npass := npass + 1;
  else fails := fails || ('G1 reach ' || g || q || left(v, 900)); end if;

  -- G2 the person sees all of it, adds to it, and nobody changes the other side's words, not even in the table
  q := pg_temp.as_user(us, format('select x.g ->> ''title'' || (x.g ->> ''by_name'') || (x.g ->> ''from_person'') from (select public.hr_growing(%L) -> ''goals'' -> 0 as g) x', ms), 'aal1');
  v := pg_temp.as_user(us, format('select public.hr_update_goal(%L, ''needs_help'', null, ''Mornings are hard'')', g), 'aal1')
    || pg_temp.as_user(uk, format('select public.hr_update_goal(%L, null, %L, ''We move the date'')', g, d + 90));
  q := q || pg_temp.as_user(us, format('select string_agg(u ->> ''body'' || (u ->> ''from_person''), ''|'') from jsonb_array_elements(public.hr_growing(%L) -> ''goals'' -> 0 -> ''updates'') u', ms), 'aal1');
  foreach s in array array['update private.hr_goals set title = ''Something else''', 'update private.hr_goal_updates set body = ''Something else''', 'delete from private.hr_goal_updates', 'delete from private.hr_goals'] loop
    begin execute s; v := v || 'changed'; exception when raise_exception then null; end;
  end loop;
  if q = 'Run the larder aloneKim TestfalseMornings are hardtrue|We move the datefalse' and v = '' and (select state = 'needs_help' and due_on = d + 90 from private.hr_goals where id = g::uuid) then npass := npass + 1;
  else fails := fails || ('G2 words ' || q || '/' || v); end if;

  -- G2b the person's own goal; a wrong one can be taken back the same day by its writer until somebody adds to it
  q := pg_temp.as_user(us, format('select public.hr_add_goal(%L, ''person'', %L, null, null, ''Learn ordering'', null)', org, ms), 'aal1');
  v := pg_temp.try_as(uk, format('select public.hr_take_back(''goal'', %L)', q)) || pg_temp.try_as(us, format('select public.hr_take_back(''goal'', %L)', q), 'aal1') || pg_temp.try_as(uk, format('select public.hr_take_back(''goal'', %L)', g))
    || pg_temp.try_as(us, format('select public.hr_add_goal(%L, ''person'', %L, null, null, ''For a colleague'', null)', org, mt), 'aal1');
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, ms, 'A claim');
  v := v || pg_temp.try_as(us, format('select public.hr_take_back(''goal'', %L)', q), 'aal1');
  delete from private.hr_holds where organisation_id = org;
  if v = 'ERR:P0001okERR:P0001ERR:42501ERR:P0001' then npass := npass + 1; else fails := fails || ('G2b take back ' || v); end if;

  -- G3 the manager changes: the bar manager after Sam moves to the bar, no longer the kitchen's
  update public.employee_assignments set department_id = bar where membership_id = ms;
  q := pg_temp.try_as(ub, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(uk, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(uk, format('select public.hr_update_goal(%L, ''done'', null, null)', g));
  -- to another property: neither of them, the owner still
  update public.employee_assignments set department_id = null, location_id = loc2 where membership_id = ms;
  q := q || pg_temp.try_as(ub, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ug, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ua, format('select public.hr_growing(%L)', ms));
  update public.employee_assignments set department_id = kit, location_id = loc where membership_id = ms;
  if q = 'okERR:42501ERR:42501ERR:42501ERR:42501ok' then npass := npass + 1; else fails := fails || ('G3 new manager ' || q); end if;

  -- G4 team and business goals: who may set them, who sees them, and no name of anybody
  t := pg_temp.as_user(uk, format('select public.hr_add_goal(%L, ''team'', null, %L, %L, ''Opening checks on time'', null)', org, loc, kit));
  b := pg_temp.as_user(ua, format('select public.hr_add_goal(%L, ''business'', null, null, null, ''Food cost at 28%% or less'', null)', org));
  q := pg_temp.try_as(uk, format('select public.hr_add_goal(%L, ''team'', null, %L, %L, ''For the bar'', null)', org, loc, bar)) || pg_temp.try_as(ug, format('select public.hr_add_goal(%L, ''team'', null, %L, null, ''For the inn'', null)', org, loc2))
    || pg_temp.try_as(uk, format('select public.hr_add_goal(%L, ''business'', null, null, null, ''For us all'', null)', org)) || pg_temp.try_as(us, format('select public.hr_add_goal(%L, ''team'', null, %L, %L, ''From staff'', null)', org, loc, kit))
    || pg_temp.try_as(us, format('select public.hr_update_goal(%L, ''done'', null, null)', t)) || pg_temp.try_as(ub, format('select public.hr_update_goal(%L, ''done'', null, null)', t))
    || pg_temp.try_as(uk, format('select public.hr_update_goal(%L, null, null, ''Tom is late'')', t))
    || pg_temp.try_as(uk, format('select public.hr_add_goal(%L, ''person'', %L, null, null, ''Open on time'', null, %L)', org, ms, t));
  select string_agg(x ->> 'level', ',') || count(*) filter (where x::text ~ 'Test|by_name|updates') into v from jsonb_array_elements(pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''goals''', ms), 'aal1')::jsonb) x where x ->> 'level' <> 'person';
  v := v || (pg_temp.as_user(ub, format('select public.hr_growing(%L) -> ''goals''', mb)) like '%Opening checks%')::text || (pg_temp.as_user(uk, format('select public.hr_growing_list(%L) -> ''goals''', org)) ~ 'Test')::text;
  if q = repeat('ERR:42501', 6) || 'ERR:P0001ok' and v = 'team,business0falsefalse' then npass := npass + 1; else fails := fails || ('G4 team ' || q || v); end if;

  -- G6 two-step sign-in for others, other businesses, anon, the module off; nothing about a person in notices or the log
  q := pg_temp.try_as(uk, format('select public.hr_growing(%L)', ms), 'aal1') || pg_temp.try_as(uk, format('select public.hr_growing_list(%L)', org), 'aal1') || pg_temp.try_as(us, format('select public.hr_growing_list(%L)', org))
    || pg_temp.try_as(uk, format('select public.hr_update_goal(%L, ''done'', null, null)', g), 'aal1') || pg_temp.try_as(uz, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(uz, format('select public.hr_growing_list(%L)', org))
    || pg_temp.try_as(uz, format('select public.hr_update_goal(%L, ''done'', null, null)', t)) || pg_temp.try_as(uz, 'select public.hr_growing(gen_random_uuid())');
  delete from public.organisation_modules where organisation_id = org and module_key = 'hr_pay';
  q := q || pg_temp.try_as(us, format('select public.hr_growing(%L)', ms)) || pg_temp.try_as(ua, format('select public.hr_growing_list(%L)', org));
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'hr_pay');
  select count(*) into n from public.notifications x where x.organisation_id = org and (x.title || x.body || x.link) ~* 'larder|morning|Sam|Kim|help';
  if q = repeat('ERR:42501', 4) || 'ERR:P0002ERR:42501ERR:P0002ERR:P0002' || repeat('ERR:42501', 2) and n = 0
     and pg_temp.as_user(uz, format('select public.hr_growing(%L)', ms)) = pg_temp.as_user(uz, 'select public.hr_growing(gen_random_uuid())') and (select count(*) from public.notifications x where x.recipient_id = us and x.kind = 'hr.growing') = 1
     and not exists (select 1 from private.hr_access_log l where l.organisation_id = org and l.action like '%growing' and l.detail is not null)
     and exists (select 1 from private.hr_access_log l where l.membership_id = ms and l.actor_id = uk and l.action = 'save_growing')
     and not has_function_privilege('anon', 'public.hr_growing(uuid)', 'execute') and not has_table_privilege('authenticated', 'private.hr_goals', 'select') then npass := npass + 1;
  else fails := fails || ('G6 ' || q || n); end if;

  if cardinality(fails) > 0 then raise exception 'HR GOALS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR GOALS TESTS PASSED (%/6)', npass;
end
$t$;
