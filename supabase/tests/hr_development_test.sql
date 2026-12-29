-- Taventra Hub · Development plans, career paths and successors (plan "HR: the 7 pillars", task 10).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR DEVELOPMENT TESTS PASSED (7/7)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; q text; v text; npass int := 0; fails text[] := '{}'; who record;
  -- owner, general manager, two kitchen managers in one role, bar manager, HR for everybody, HR for the inn, Sam and Tom of the kitchen, owner of another business
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  ma uuid; mg uuid; mk uuid; mk2 uuid; mb uuid; mh uuid; ms uuid; mt uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  commis uuid; partie uuid; sous uuid; sauce uuid; s1 text; s2 text; w text; n int;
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

  delete from public.job_positions where organisation_id = org;
  insert into public.job_positions (organisation_id, name) values (org, 'Commis chef') returning id into commis;
  insert into public.job_positions (organisation_id, name) values (org, 'Chef de partie') returning id into partie;
  insert into public.job_positions (organisation_id, name) values (org, 'Sous chef') returning id into sous;
  insert into public.skills (organisation_id, name) values (org, 'Sauces') returning id into sauce;
  update public.employee_assignments set job_position_id = commis where membership_id = ms;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level, signed_off_by) values (org, ms, sauce, 'learning', uk);

  -- D1 one list of levels with the Skills matrix; a plan never changes a level there
  q := pg_temp.try_as(ua, format('select public.hr_save_position(%L, %L, %L, ''{}'')', org, partie, jsonb_build_object(sauce, 'expert'))) || pg_temp.as_user(ua, format('select public.hr_save_position(%L, %L, %L, %L)', org, partie, jsonb_build_object(sauce, 'competent'), array[sous]))
    || pg_temp.as_user(ua, format('select public.hr_save_position(%L, %L, ''{}'', %L)', org, commis, array[partie])) || pg_temp.try_as(uk, format('select public.hr_save_position(%L, %L, ''{}'', ''{}'')', org, commis))
    || pg_temp.try_as(us, format('select public.hr_paths(%L)', org)) || pg_temp.try_as(uk, format('select public.hr_paths(%L)', org)) || pg_temp.try_as(uz, format('select public.hr_paths(%L)', org));
  v := (select array_agg(l order by l)::text from (select distinct unnest(regexp_matches(pg_get_constraintdef(oid), '''([a-z]+)''::text', 'g')) as l from pg_constraint where conrelid = 'public.staff_skills'::regclass and conname like '%level%') x)
    || (select array_agg(l order by l)::text from (select distinct unnest(regexp_matches(pg_get_constraintdef(oid), '''([a-z]+)''::text', 'g')) as l from pg_constraint where conrelid = 'private.hr_position_skills'::regclass and conname like '%level%') x);
  if q = 'ERR:P0001ERR:42501ERR:42501okERR:42501' and v = '{competent,learning,trainer}{competent,learning,trainer}' then npass := npass + 1; else fails := fails || ('D1 levels ' || q || v); end if;

  -- D2 no circle
  q := pg_temp.try_as(ua, format('select public.hr_save_position(%L, %L, ''{}'', %L)', org, sous, array[commis])) || pg_temp.try_as(ua, format('select public.hr_save_position(%L, %L, ''{}'', %L)', org, sous, array[sous]));
  if q = 'ERR:P0001ERR:P0001' then npass := npass + 1; else fails := fails || ('D2 circle ' || q); end if;

  -- D3 only the person says what they would like to be; both see the plan and agree steps; a colleague doesn't
  q := pg_temp.try_as(uk, format('select public.hr_save_wish(%L, %L)', ms, partie)) || pg_temp.as_user(us, format('select public.hr_save_wish(%L, %L)', ms, partie), 'aal1');
  s1 := pg_temp.as_user(uk, format('select public.hr_add_step(%L, ''Two shifts on sauces'', %L, %L)', ms, d + 40, sauce));
  s2 := pg_temp.as_user(us, format('select public.hr_add_step(%L, ''A day at the fish market'', null, null)', ms), 'aal1');
  q := q || pg_temp.try_as(uk, format('select public.hr_change_step(%L, ''agree'')', s1)) || pg_temp.as_user(us, format('select public.hr_change_step(%L, ''agree'')', s1), 'aal1') || pg_temp.try_as(ut, format('select public.hr_change_step(%L, ''done'')', s1)) || pg_temp.try_as(ub, format('select public.hr_add_step(%L, ''Not mine'', null, null)', ms))
    || pg_temp.as_user(uk, format('select public.hr_change_step(%L, ''done'')', s1));
  v := pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''development''', ms), 'aal1');
  w := pg_temp.as_user(uk, format('select public.hr_growing(%L) -> ''development''', ms));
  if q = 'ERR:42501ERR:P0001ERR:42501ERR:42501' and v::jsonb ->> 'wants' = 'Chef de partie' and v::jsonb -> 'skills' = jsonb_build_array(jsonb_build_object('skill', 'Sauces', 'now', 'learning', 'aim', 'competent'))
     and v::jsonb - 'positions' = w::jsonb - 'positions' and (select count(*) from jsonb_array_elements(v::jsonb -> 'steps') x where x ->> 'agreed_name' = 'Sam Test' and x ->> 'state' = 'done') = 1
     and w::jsonb -> 'positions' = '[]' and v::jsonb -> 'positions' -> 0 ->> 'name' = 'Chef de partie' and (v::jsonb -> 'positions' -> 0 ->> 'next')::boolean
     and (select level from public.staff_skills where membership_id = ms) = 'learning' then npass := npass + 1; else fails := fails || ('D3 plan ' || q || v || w); end if;

  -- D4 successors: HR with two-step only; never line managers, the person's page, or a row about the reader
  s2 := pg_temp.as_user(uh, format('select public.hr_save_successor(%L, null, %L, %L, %L, ''Ready in a year'')', org, sous, loc, ms));
  q := pg_temp.try_as(uk, format('select public.hr_successors(%L)', org)) || pg_temp.try_as(ug, format('select public.hr_successors(%L)', org)) || pg_temp.try_as(us, format('select public.hr_successors(%L)', org)) || pg_temp.try_as(uh, format('select public.hr_successors(%L)', org), 'aal1') || pg_temp.try_as(uz, format('select public.hr_successors(%L)', org))
    || pg_temp.try_as(uh, format('select public.hr_save_successor(%L, null, %L, %L, %L, ''Me please'')', org, sous, loc, mh)) || pg_temp.try_as(uk, format('select public.hr_remove_successor(%L)', s2)) || pg_temp.try_as(ul, format('select public.hr_remove_successor(%L)', s2))
    || pg_temp.try_as(ul, format('select public.hr_save_successor(%L, null, %L, %L, %L, ''Not my hotel'')', org, sous, loc, ms)) || (pg_temp.as_user(uh, format('select public.hr_successors(%L)', org)) ~ 'Ready in a year')::text || (pg_temp.as_user(ul, format('select public.hr_successors(%L)', org)) ~ 'Ready in a year')::text;
  -- somebody with HR who is named themselves is not told
  perform pg_temp.as_user(ua, format('select public.hr_save_successor(%L, null, %L, %L, %L, ''Our next one'')', org, sous, loc, mh));
  v := pg_temp.as_user(us, format('select public.hr_growing(%L)', ms), 'aal1') || pg_temp.as_user(uk, format('select public.hr_growing(%L)', ms)) || pg_temp.as_user(uk, format('select public.hr_growing_list(%L)', org)) || pg_temp.as_user(uh, format('select public.hr_successors(%L)', org)) || pg_temp.as_user(uh, format('select public.hr_growing(%L)', ms));
  if q ~ '^ERR:42501' and q = repeat('ERR:42501', 5) || 'ERR:P0001ERR:42501ERR:42501ERR:42501truefalse' and v !~ 'Our next one' and (length(v) - length(replace(v, 'Ready in a year', ''))) = length('Ready in a year')
     and exists (select 1 from private.hr_access_log where organisation_id = org and actor_id = uh and action = 'view_successors') then npass := npass + 1; else fails := fails || ('D4 successors ' || q); end if;

  -- D5 a deleted position keeps old plans readable
  delete from public.job_positions where id in (partie, sous);
  v := pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''development'' ->> ''wants''', ms), 'aal1') || (pg_temp.as_user(uh, format('select public.hr_successors(%L)', org)) ~ 'Sous chef')::text;
  if v = 'Chef de partietrue' then npass := npass + 1; else fails := fails || ('D5 deleted ' || v); end if;

  -- D6 the words of a step stay; after a move the HR of the new property reads the notes, the old manager changes nothing
  v := '';
  begin update private.hr_development_steps set title = 'Something else'; v := 'changed'; exception when raise_exception then null; end;
  update public.employee_assignments set location_id = loc2, department_id = null where membership_id = ms;
  v := v || (pg_temp.as_user(uh, format('select public.hr_successors(%L)', org)) ~ 'Ready in a year')::text || (pg_temp.as_user(ul, format('select public.hr_successors(%L)', org)) ~ 'Ready in a year')::text || pg_temp.try_as(uk, format('select public.hr_change_step(%L, ''stopped'')', s1));
  if v = 'truetrueERR:42501' then npass := npass + 1; else fails := fails || ('D6 moved ' || v); end if;

  -- D7 leaving: successor notes go the next night, the plan with the other records after its time
  update public.memberships set ends_on = d - 1 where id = ms;
  perform private.hr_purge(d);
  v := (select count(*) from private.hr_successors where membership_id = ms)::text || (select count(*) from private.hr_successors where organisation_id = org) || (select count(*) from private.hr_development_steps where membership_id = ms);
  update public.memberships set starts_on = d - 4000, ends_on = d - 2200 where id = ms;
  perform private.hr_purge(d);
  v := v || (select count(*) from private.hr_development_steps where membership_id = ms) || (select count(*) from private.hr_development where membership_id = ms);
  if v = '01200' then npass := npass + 1; else fails := fails || ('D7 clean-up ' || v); end if;

  if cardinality(fails) > 0 then raise exception 'HR DEVELOPMENT TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR DEVELOPMENT TESTS PASSED (%/7)', npass;
end
$t$;
