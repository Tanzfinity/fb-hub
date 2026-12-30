-- Taventra Hub · What the review of the demos found (20270120020010 to …050). See also console_demos_test.sql.
-- LOCAL HARNESS AND CI ONLY. Self-rolling-back. success → "DEMOS REVIEW TESTS PASSED (9/9)".
do $t$
declare
  -- Ada runs the Console; Cleo and Sam work in an own workspace; Ivy is invited to it; Olga has the sign-in of the shared example
  ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8); today date := (now() at time zone 'Europe/London')::date;
  d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); d3 uuid := gen_random_uuid(); o1 uuid; o_x uuid; loc uuid; login uuid; item uuid;
  t1 text; v text; v2 text; n int; inv text := repeat('i', 43);
  passed int := 0; fails text[] := '{}';
begin
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', case when p_user is null then '{"role":"anon"}' else json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
      perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.n || '-' || sfx || '@example.test', now(), now(), now()
  from (values (ua, 'ada'), (uc, 'cleo'), (us, 'sam'), (ui, 'ivy'), (uo, 'olga')) x(u, n);
  insert into private.platform_admins (user_id) values (ua);

  t1 := pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', ''DR Cleo Inn'', ''Cleo Contact'', %L, ''{tasks,housekeeping}'', %L)', d1, 'cleo-' || sfx || '@example.test', today + 5), 'aal2');
  perform pg_temp.r(uc, format('select public.demo_claim(%L)', t1));
  o1 := pg_temp.r(uc, format('select id from public.create_organisation(''DR Cleo Inn'', %L, ''{hotel}'', ''Site'')', 'dr-cleo-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = o1;
  insert into public.memberships (organisation_id, user_id, role_id) select o1, us, r.id from public.roles r where r.organisation_id = o1 and r.key = 'team_member';
  insert into public.invitations (organisation_id, email, role_id, token_hash, invited_by) select o1, 'ivy-' || sfx || '@example.test', r.id, encode(sha256(convert_to(inv, 'UTF8')), 'hex'), uc from public.roles r where r.organisation_id = o1 and r.key = 'team_member';

  -- V1 the same form sent twice changes the link; the same id with other details is not somebody else's demo
  v := concat_ws(' | ', length(pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', ''DR Two'', ''Dee Two'', %L, ''{tasks}'', %L)', d2, 'dee-' || sfx || '@example.test', today + 5), 'aal2')),
    length(pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', '' DR Two'', ''Dee Two'', %L, ''{tasks}'', %L)', d2, 'Dee-' || sfx || '@example.test', today + 5), 'aal2')),
    left(pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', ''DR Three'', ''Eve Three'', %L, ''{tasks}'', %L)', d2, 'eve-' || sfx || '@example.test', today + 5), 'aal2'), 27));
  if v = '43 | 43 | ERR P0001 This demo has alr' then passed := passed + 1; else fails := fails || ('V1 ' || v); end if;

  -- V2 what is found in the property is in the business's own change record
  insert into public.hk_lost_items (organisation_id, location_id, description, category, found_at, dispose_after) values (o1, loc, 'DR umbrella', 'other', now(), today + 90) returning id into item;
  select count(*) filter (where organisation_id = o1) || ' of ' || count(*) into v from public.audit_logs where entity_id = item;
  if v = '1 of 1' then passed := passed + 1; else fails := fails || ('V2 ' || v); end if;

  -- V3 colleagues' names and addresses are closed with the workspace, and there again when it is extended
  v := pg_temp.r(us, format('select count(*) from public.profiles where id in (%L, %L)', uc, us));
  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d1), 'aal2');
  v := concat_ws(' ', v, pg_temp.r(us, format('select count(*) from public.profiles where id in (%L, %L)', uc, us)));
  -- V4 nobody joins a closed workspace
  v2 := left(pg_temp.r(ui, format('select public.accept_invitation(%L)', inv)), 9);
  -- V5 modules of an ended demo are changed after extending it, so that what they buy is what the Console shows
  t1 := left(pg_temp.r(ua, format('select public.admin_demo_set_modules(%L, ''{tasks,spa}'')', d1), 'aal2'), 27);
  perform pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2');
  v := concat_ws(' ', v, pg_temp.r(us, format('select count(*) from public.profiles where id in (%L, %L)', uc, us)));
  v2 := concat_ws(' ', v2, pg_temp.r(ui, format('select public.accept_invitation(%L)', inv)));
  if v = '2 1 2' then passed := passed + 1; else fails := fails || ('V3 ' || v); end if;
  if v2 = 'ERR 22023 dr-cleo-' || sfx then passed := passed + 1; else fails := fails || ('V4 ' || v2); end if;
  if t1 = 'ERR P0001 This demo has end' then passed := passed + 1; else fails := fails || ('V5 ' || t1); end if;

  -- V6 the sign-in that visitors share joins no workspace that can be bought
  delete from private.showcase_demo; insert into private.showcase_demo (login_user_id) values (uo);
  begin insert into public.memberships (organisation_id, user_id, role_id) select o1, uo, r.id from public.roles r where r.organisation_id = o1 and r.key = 'team_member'; v := 'joined'; exception when raise_exception then v := ''; end;
  if v = '' then passed := passed + 1; else fails := fails || ('V6 ' || v); end if;

  -- V7 a copy's own sign-in goes with it, also when somebody gave it another address
  select pg_temp.r(ua, format('select public.admin_create_demo(%L, ''sample'', ''DR Gus'', ''Gus Contact'', %L, ''{tasks}'', %L)', d3, 'gus-' || sfx || '@example.test', today + 5), 'aal2') into t1;
  select login_user_id into login from private.demos where id = d3;
  update auth.users set email = 'mine-' || sfx || '@example.test' where id = login;

  -- V8 closing ended demos doesn't wait for, nor hold up, the building of a copy: it comes after it, so no row is held meanwhile
  insert into public.organisations (name, slug) values ('DR Built', 'dr-built-' || sfx) returning id into o_x;
  update public.organisations set is_demo = true where id = o_x;
  update private.demos set ends_at = now() - interval '1 minute' where id = d1; update public.organisations set demo_expires_at = now() - interval '1 minute' where id = o1;
  update private.demos set created_at = now() - interval '9 days' where id = d3;
  execute format($b$create or replace function private.build_demo_copy(p_login uuid, p_copy text) returns uuid language plpgsql security definer set search_path = '' as $c$
    begin perform set_config('test.held', (select (suspended_at is not null)::text from public.organisations where id = %L), true); return %L::uuid; end $c$ $b$, o1, o_x);
  perform private.demo_work();
  v := concat_ws(' ', current_setting('test.held', true), (select build_state from private.demos where id = d3), (select suspended_at is not null from public.organisations where id = o1));
  if v = 'false ready t' then passed := passed + 1; else fails := fails || ('V8 ' || v); end if;

  -- V9 the link still opens the copy when somebody inside changed the password of its sign-in
  update auth.users set encrypted_password = extensions.crypt('Something-else-1', extensions.gen_salt('bf', 4)) where id = login;
  v := pg_temp.r(null, format('select public.demo_open_sample(%L) ->> ''password''', t1));
  if (select encrypted_password = extensions.crypt(v, encrypted_password) from auth.users where id = login) then passed := passed + 1; else fails := fails || 'V9'::text; end if;

  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d3), 'aal2');
  perform private.cleanup_demos();
  select count(*) into n from auth.users where id = login;
  if n = 0 and (select organisation_id is null and login_user_id is null from private.demos where id = d3) then passed := passed + 1; else fails := fails || format('V7 %s left', n); end if;

  if cardinality(fails) > 0 then raise exception E'DEMOS REVIEW TESTS FAILED (%/9):\n  %', passed, array_to_string(fails, E'\n  '); end if;
  raise exception 'DEMOS REVIEW TESTS PASSED (%/9)', passed;
end $t$;
