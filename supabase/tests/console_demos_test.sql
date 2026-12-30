-- Taventra Hub · Demos that only the owner of Taventra Hub gives (owner decision of 30/12/2026, 20270120010010 to …060).
-- The copy of the example business and "bought with every table compared" are in console_demos_full_test.sql; two at once in scripts/db-local/races.sh.
-- LOCAL HARNESS AND CI ONLY. Self-rolling-back. success → "CONSOLE DEMOS TESTS PASSED (22/22)".
do $t$
declare
  -- Ada and Ben run the Console; Cleo is given a demo and has no account; Dev is given one and has an account; Eli has nothing to do with it; Fay asks for access
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); uc uuid; us uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); d3 uuid := gen_random_uuid(); d4 uuid := gen_random_uuid(); d5 uuid := gen_random_uuid();
  t1 text; t1b text; t2 text; t3 text; o1 uuid; o2 uuid; o_eli uuid; m1 uuid; req uuid; today date := (now() at time zone 'Europe/London')::date;
  v text; v2 text; n int; k record; j jsonb; mods text[]; ts timestamptz;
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
  execute $f$create function pg_temp.make(p_user uuid, p_id uuid, p_kind text, p_business text, p_email text, p_modules text[], p_day date, p_request uuid default null) returns text language sql as $b$
    select pg_temp.r(p_user, format('select public.admin_create_demo(%L, %L, %L, ''Cleo Contact'', %L, %L, %L, %L)', p_id, p_kind, p_business, p_email, p_modules, p_day, p_request), 'aal2') $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.n || '-' || sfx || '@example.test', now(), now(), now()
  from (values (ua, 'ada'), (ub, 'ben'), (ud, 'dev'), (ue, 'eli'), (us, 'sam')) x(u, n);
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at) values (uv, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, now(), now());
  insert into private.platform_admins (user_id) values (ua), (ub);
  insert into public.access_grants (email) values ('eli-' || sfx || '@example.test');
  o_eli := pg_temp.r(ue, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site'')', 'CD Eli', 'cd-eli-' || sfx))::uuid;
  insert into public.access_requests (business_name, contact_name, email) values ('CD Fay Inn', 'Fay Fictional', 'fay-' || sfx || '@example.test') returning id into req;

  -- N1 every function of the Console refuses a visitor, somebody signed in, an owner of a business, and an administrator without two-step
  v := '';
  for k in select p.oid::regprocedure::text f, p.proname, p.pronargs from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_demo%' or p.proname = 'admin_create_demo') loop
    v2 := format('select public.%I(%s)', k.proname, case k.proname when 'admin_demos' then '' when 'admin_create_demo' then format('%L, ''own'', ''CD X'', ''Cleo'', ''x@example.test'', ''{tasks}'', %L, null', d5, today)
      when 'admin_demo_set_end' then format('%L, %L', d5, today) when 'admin_demo_set_modules' then format('%L, ''{tasks}''', d5) when 'admin_demo_delete' then format('%L, ''x''', d5) else format('%L', d5) end);
    if pg_temp.r(null, v2) not like 'ERR 42501%' or pg_temp.r(ue, v2, 'aal2') not like 'ERR 42501%' or pg_temp.r(ua, v2) not like 'ERR 42501%' then v := v || ' ' || k.proname; end if;
  end loop;
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_demo%' or p.proname = 'admin_create_demo');
  if v = '' and n = 10 and not exists (select 1 from private.demos where id = d5) then passed := passed + 1; else fails := fails || format('N1 (%s)%s', n, v); end if;

  -- N2 nobody reads the table, no inner function runs, and the public start is gone
  select string_agg(p.proname, ', ') into v from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ 'demo'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) and p.prorettype <> 'trigger'::regtype and p.proname !~ '^shared_demo';
  if v is null and to_regprocedure('public.start_demo()') is null and to_regclass('private.demo_sessions') is null
    and pg_temp.r(ua, 'select count(*) from private.demos', 'aal2') like 'ERR 42501%'
    and pg_temp.r(uv, format('select id from public.create_organisation(''CD V'', %L, ''{hotel}'', ''Site'')', 'cd-v-' || sfx)) like 'ERR%' then passed := passed + 1; else fails := fails || ('N2 ' || coalesce(v, '')); end if;

  -- N3 what the form refuses
  v := concat_ws(' | ', pg_temp.make(ua, d1, 'other', 'CD Cleo Inn', 'c@example.test', '{tasks}', today), pg_temp.make(ua, d1, 'own', ' ', 'c@example.test', '{tasks}', today),
    pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'nope', '{tasks}', today), pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'c@example.test', '{}', today), pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'c@example.test', '{nothing}', today),
    pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'c@example.test', '{tasks}', today - 1), pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'c@example.test', '{tasks}', today + 366));
  if (select bool_and(x like 'ERR P0001%') from unnest(string_to_array(v, ' | ')) x) and not exists (select 1 from private.demos where id = d1) then passed := passed + 1; else fails := fails || ('N3 ' || v); end if;

  -- N4 a demo is made with the needs of its modules; the link is long and only its hash is kept; the request it came from is dealt with
  t1 := pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'Cleo-' || sfx || '@example.test', array['hr_pay', 'time_attendance'], today + 6, req);
  select x.modules, x.ends_at into mods, ts from private.demos x where x.id = d1;
  if t1 ~ '^[A-Za-z0-9_-]{43}$' and mods @> '{hr_pay,time_attendance,staff,rota}' and ts = private.uk_day_start(today + 6, true)
    and exists (select 1 from private.demos x where x.id = d1 and x.token_hash = encode(extensions.digest(t1, 'sha256'), 'hex') and x::text not like '%' || t1 || '%' and x.request_id = req)
    and (select status from public.access_requests where id = req) = 'granted' then passed := passed + 1; else fails := fails || ('N4 ' || t1 || ' ' || mods::text); end if;

  -- N5 a second click on the same form changes the link and makes no second demo; the first link stops. Another administrator can't take over the form's id
  t1b := t1; t1 := pg_temp.make(ua, d1, 'own', 'CD Cleo Inn', 'cleo-' || sfx || '@example.test', array['hr_pay', 'time_attendance'], today + 6);
  v := concat_ws(' ', pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1b)), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1)), (select count(*) from private.demos where business_name = 'CD Cleo Inn'));
  if v = 'none account 1' and pg_temp.make(ub, d1, 'own', 'CD Cleo Inn', 'cleo-' || sfx || '@example.test', array['hr_pay', 'time_attendance'], today + 6) like 'ERR P0001%'
    and pg_temp.make(ub, d2, 'own', 'CD Cleo Two', 'cleo-' || sfx || '@example.test', '{tasks}', today + 6) like 'ERR P0001 This email already%' then passed := passed + 1; else fails := fails || ('N5 ' || v); end if;

  -- N6 a link that isn't one says nothing, whatever is typed
  v := concat_ws(' ', pg_temp.r(null, 'select public.demo_link(null)'), pg_temp.r(null, 'select public.demo_link('''')'), pg_temp.r(null, format('select public.demo_link(%L)', repeat('A', 43))), pg_temp.r(null, format('select public.demo_link(%L)', repeat('x', 9000))),
    pg_temp.r(ue, format('select public.demo_link(%L)', d1)));
  if v = concat_ws(' ', '{"state": "none"}', '{"state": "none"}', '{"state": "none"}', '{"state": "none"}', '{"state": "none"}')
    and pg_temp.r(null, format('select public.demo_make_account(%L, ''Cleo'', ''Correct-horse-1'')', repeat('A', 43))) like 'ERR P0002%' and pg_temp.r(null, format('select public.demo_open_sample(%L)', t1)) like 'ERR P0002%' then passed := passed + 1; else fails := fails || ('N6 ' || v); end if;

  -- N7 the contact chooses a password once: a confirmed account that Supabase Auth can read, and nothing for somebody else who opens the link later
  v := concat_ws(' | ', pg_temp.r(null, format('select public.demo_make_account(%L, ''Cleo Contact'', ''short1'')', t1)), pg_temp.r(null, format('select public.demo_make_account(%L, ''Cleo Contact'', ''onlyletters'')', t1)), pg_temp.r(null, format('select public.demo_make_account(%L, '' '', ''Correct-horse-1'')', t1)));
  v2 := pg_temp.r(null, format('select public.demo_make_account(%L, ''Cleo Contact'', ''Correct-horse-1'')', t1));
  select u.id into uc from auth.users u where u.email = 'cleo-' || sfx || '@example.test' and u.email_confirmed_at is not null and u.encrypted_password = extensions.crypt('Correct-horse-1', u.encrypted_password) and u.confirmation_token = '' and u.recovery_token = ''
    and u.email_change_token_new = '' and u.email_change = '' and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email') and exists (select 1 from public.profiles p where p.id = u.id and p.full_name = 'Cleo Contact');
  if (select bool_and(x like 'ERR P0001%') from unnest(string_to_array(v, ' | ')) x) and v2 = 'cleo-' || sfx || '@example.test' and uc is not null
    and pg_temp.r(null, format('select public.demo_make_account(%L, ''Mallory'', ''Another-pass-1'')', t1)) like 'ERR P0001 There is already an account%'
    and pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1)) = 'sign_in' and pg_temp.r(uc, format('select public.demo_link(%L) ->> ''state''', t1)) = 'open' then passed := passed + 1; else fails := fails || ('N7 ' || v || ' / ' || v2); end if;

  -- N8 somebody else signed in can't take the link, and can't set the workspace up
  if pg_temp.r(ue, format('select public.demo_claim(%L)', t1)) like 'ERR P0002%' and pg_temp.r(null, format('select public.demo_claim(%L)', t1)) like 'ERR 42501%' and pg_temp.r(ud, 'select public.can_create_organisation()') = 'false' then passed := passed + 1; else fails := fails || 'N8'::text; end if;

  -- N9 the workspace: the usual set-up, once, a demo with the chosen modules only and the chosen end
  v := concat_ws(' ', pg_temp.r(uc, format('select public.demo_claim(%L)', t1)), pg_temp.r(uc, 'select public.my_demo_to_set_up() ->> ''business'''), pg_temp.r(uc, 'select public.can_create_organisation()'));
  o1 := pg_temp.r(uc, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site'')', 'CD Cleo Inn', 'cd-cleo-' || sfx))::uuid;
  v2 := pg_temp.r(uc, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site'')', 'CD Cleo Again', 'cd-again-' || sfx));
  select string_agg(om.module_key, ',' order by om.module_key) into t2 from public.organisation_modules om where om.organisation_id = o1 and om.disabled_at is null;
  if v = ' CD Cleo Inn true' and v2 like 'ERR P0001%' and (select x.is_demo and x.demo_expires_at = ts from public.organisations x where x.id = o1) and (select x.organisation_id from private.demos x where x.id = d1) = o1
    and t2 = (select string_agg(x, ',' order by x) from unnest(mods) x) and pg_temp.r(uc, format('select public.demo_claim(%L)', t1)) = 'cd-cleo-' || sfx then passed := passed + 1; else fails := fails || format('N9 %s / %s / %s', v, v2, t2); end if;

  -- N10 a module that wasn't chosen can't be switched on from inside; one that was needs no code
  select x.id into m1 from public.memberships x where x.organisation_id = o1;
  if pg_temp.r(uc, format('insert into public.organisation_modules (organisation_id, module_key) values (%L, ''spa'') returning 1', o1)) like 'ERR%' and not private.module_enabled(o1, 'spa')
    and pg_temp.r(uc, format('select public.hr_setup(%L)', o1)) not like 'ERR%' and pg_temp.r(uc, format('select public.workspace_context(%L) ->> ''demo_kind''', 'cd-cleo-' || sfx)) = 'own' then passed := passed + 1; else fails := fails || 'N10'::text; end if;

  -- N11 staff can be invited, unlike in the example business
  v := pg_temp.r(uc, format('insert into public.invitations (organisation_id, email, role_id, token_hash) select %L, ''sam@example.test'', ro.id, encode(extensions.digest(''x'', ''sha256''), ''hex'') from public.roles ro where ro.organisation_id = %1$L and ro.key = ''team_member'' returning 1', o1));
  if v = '1' then passed := passed + 1; else fails := fails || ('N11 ' || v); end if;

  -- N12 whoever adds an authenticator app there is asked for it, as in a real business
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values (gen_random_uuid(), uc, 'phone', 'totp', 'verified', now(), now());
  v := concat_ws(' ', pg_temp.r(uc, format('select public.hr_setup(%L)', o1)) like 'ERR%', pg_temp.r(uc, format('select public.hr_setup(%L)', o1), 'aal2') like 'ERR%', pg_temp.r(uc, format('select public.workspace_context(%L) ->> ''two_step_pending''', 'cd-cleo-' || sfx)));
  delete from auth.mfa_factors where user_id = uc;
  if v = 't f true' then passed := passed + 1; else fails := fails || ('N12 ' || v); end if;

  -- N13 changing the modules: one taken away is hidden with its records, one given back shows them again
  insert into public.memberships (organisation_id, user_id, role_id) select o1, us, ro.id from public.roles ro where ro.organisation_id = o1 and ro.key = 'team_member';
  perform pg_temp.r(uc, format('select public.hr_save_personal(%L, ''{"address_line1": "1 Example Street"}'', null)', m1));
  v := pg_temp.r(ua, format('select public.admin_demo_set_modules(%L, ''{staff,rota,spa}'')', d1), 'aal2');
  v := concat_ws(' ', v, private.module_enabled(o1, 'hr_pay'), private.module_enabled(o1, 'spa'), (select count(*) from private.staff_personal x where x.membership_id = m1));
  v2 := pg_temp.r(ub, format('select public.admin_demo_set_modules(%L, ''{hr_pay}'')', d1), 'aal2');
  v := concat_ws(' ', v, private.module_enabled(o1, 'hr_pay'), private.module_enabled(o1, 'spa'), private.module_enabled(o1, 'staff'));
  if v = ' f t 1 t f t' and v2 = '' then passed := passed + 1; else fails := fails || ('N13 ' || v || v2); end if;

  -- N14 longer and shorter: the business and every module follow
  v := pg_temp.r(ub, format('select public.admin_demo_set_end(%L, %L)', d1, today + 20), 'aal2');
  if v = '' and (select x.demo_expires_at from public.organisations x where x.id = o1) = private.uk_day_start(today + 20, true) and (select x.ends_at from private.demos x where x.id = d1) = private.uk_day_start(today + 20, true)
    and not exists (select 1 from public.subscription_entitlements e where e.organisation_id = o1 and e.module_key in ('staff', 'hr_pay') and e.valid_to > now() and e.valid_to <> private.uk_day_start(today + 20, true)) then passed := passed + 1; else fails := fails || ('N14 ' || v); end if;

  -- N15 ended now: nobody of theirs reads or writes anything, no notices, the link and the page say so, and nothing is deleted
  select count(*) into n from public.audit_logs where organisation_id = o1;
  v := pg_temp.r(ua, format('select public.admin_demo_end(%L)', d1), 'aal2');
  v := concat_ws(' ', v, pg_temp.r(uc, format('select count(*) from public.organisations where id = %L', o1)), pg_temp.r(uc, format('select count(*) from public.locations where organisation_id = %L', o1)), pg_temp.r(us, format('select count(*) from public.locations where organisation_id = %L', o1)),
    pg_temp.r(uc, format('with x as (update public.locations set name = ''Changed'' where organisation_id = %L returning 1) select count(*) from x', o1)), left(pg_temp.r(uc, format('select public.hr_get_personal(%L)', m1)), 3),
    pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1)), pg_temp.r(uc, format('select public.my_ended_demo(%L) ->> ''kind''', 'cd-cleo-' || sfx)), pg_temp.r(ue, format('select public.my_ended_demo(%L)', 'cd-cleo-' || sfx)));
  perform private.notify(o1, uc, 'task', 'CD after the end', 'x', '/');
  perform private.cleanup_demos(); perform private.metrics_nightly();
  if v = ' 0 0 0 0 ERR ended own' || ' ' and exists (select 1 from public.locations where organisation_id = o1 and name = 'Site') and not exists (select 1 from public.notifications where organisation_id = o1 and title = 'CD after the end')
    and (select count(*) from public.audit_logs where organisation_id = o1) >= n and exists (select 1 from private.staff_personal x where x.membership_id = m1) then passed := passed + 1; else fails := fails || ('N15 ' || v); end if;

  -- N16 the older controls can't open it, a new link needs an extension first; extending opens it as it was
  v := concat_ws(' | ', pg_temp.r(ua, format('select public.admin_set_suspension(%L, false, null)', o1), 'aal2'), pg_temp.r(ua, format('select public.admin_set_demo(%L, ''extend'')', o1), 'aal2'), pg_temp.r(ua, format('select public.admin_demo_new_link(%L)', d1), 'aal2'));
  v2 := pg_temp.r(ub, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2');
  v2 := concat_ws(' ', v2, pg_temp.r(uc, format('select count(*) from public.locations where organisation_id = %L', o1)),
    pg_temp.r(uc, format('select public.hr_get_personal(%L) ->> ''address_line1''', m1)), private.module_enabled(o1, 'staff'), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1)));
  if (select bool_and(x like 'ERR P0001%') from unnest(string_to_array(v, ' | ')) x) and v2 = ' 1 1 Example Street t sign_in' then passed := passed + 1; else fails := fails || format('N16 %s / %s', v, v2); end if;

  -- N17 when the time runs out by itself the job closes it, or the first page opened after it; a suspension by hand stays one
  update private.demos set ends_at = now() - interval '1 minute' where id = d1; update public.organisations set demo_expires_at = now() - interval '1 minute' where id = o1;
  v := pg_temp.r(uc, 'select public.my_ended_demo() ->> ''slug''');
  v := concat_ws(' ', v, (select x.suspended_at is not null from public.organisations x where x.id = o1));
  perform pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2');
  update private.demos set ends_at = now() - interval '1 minute' where id = d1; update public.organisations set demo_expires_at = now() - interval '1 minute' where id = o1;
  perform private.demo_work();
  v := concat_ws(' ', v, (select x.suspended_at is not null from public.organisations x where x.id = o1));
  perform pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2');
  perform pg_temp.r(ua, format('select public.admin_set_suspension(%L, true, ''By hand'')', o1), 'aal2');
  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d1), 'aal2');
  perform pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2');
  v := concat_ws(' ', v, (select x.suspended_reason from public.organisations x where x.id = o1));
  perform pg_temp.r(ua, format('select public.admin_set_suspension(%L, false, null)', o1), 'aal2');
  if v = 'cd-cleo-' || sfx || ' t t By hand' then passed := passed + 1; else fails := fails || ('N17 ' || v); end if;

  -- N18 somebody with an account signs in with it: no second account, and no password of theirs is touched
  t2 := pg_temp.make(ub, d2, 'own', 'CD Dev Arms', 'dev-' || sfx || '@example.test', '{tasks}', today);
  v := concat_ws(' ', pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t2)), left(pg_temp.r(null, format('select public.demo_make_account(%L, ''Dev'', ''Correct-horse-1'')', t2)), 9), pg_temp.r(ud, 'select public.can_create_organisation()'),
    pg_temp.r(ud, format('select public.demo_claim(%L)', t2)), pg_temp.r(ud, 'select public.can_create_organisation()'), (select count(*) from auth.users u where u.email = 'dev-' || sfx || '@example.test'));
  if v = 'sign_in ERR P0001 false  true 1' then passed := passed + 1; else fails := fails || ('N18 ' || v); end if;

  -- N19 bought: at once a real business that asks for two-step, open again if it had ended, for good; a second click changes nothing
  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d1), 'aal2');
  v := concat_ws(' ', pg_temp.r(ua, format('select public.admin_demo_bought(%L)', d1), 'aal2') = o1::text, pg_temp.r(ub, format('select public.admin_demo_bought(%L)', d1), 'aal2') = o1::text);
  v := concat_ws(' ', v, (select concat(x.is_demo, x.demo_expires_at, x.suspended_at) from public.organisations x where x.id = o1), private.module_enabled(o1, 'hr_pay'), (select count(*) from public.subscription_entitlements e where e.organisation_id = o1 and e.source = 'trial' and (e.valid_to is null or e.valid_to > now())),
    left(pg_temp.r(uc, format('select public.hr_setup(%L)', o1)), 3), left(pg_temp.r(uc, format('select public.hr_get_personal(%L) ->> ''address_line1''', m1), 'aal2'), 9), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t1)));
  begin update public.organisations set is_demo = true where id = o1; v2 := 'turned back'; exception when raise_exception then v2 := ''; end;
  if v = 't t f t 0 ERR 1 Example none' and v2 = '' and pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d1, today + 3), 'aal2') like 'ERR P0001%' and pg_temp.r(ua, format('select public.admin_demo_end(%L)', d1), 'aal2') like 'ERR P0001%'
    and pg_temp.r(ua, format('select public.admin_demo_delete(%L, ''CD Cleo Inn'')', d1), 'aal2') like 'ERR P0001%' and pg_temp.r(ua, format('select public.admin_demo_bought(%L)', d2), 'aal2') like 'ERR P0001 They have not%' then passed := passed + 1; else fails := fails || format('N19 %s / %s', v, v2); end if;

  -- N20 deleting: only after the end, with the name typed, and then all of it with its account; other businesses and administrators stay
  o2 := pg_temp.r(ud, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site'')', 'CD Dev Arms', 'cd-dev-' || sfx))::uuid;
  insert into public.memberships (organisation_id, user_id, role_id) select o2, u, ro.id from public.roles ro, unnest(array[ue, us]) u where ro.organisation_id = o2 and ro.key = 'team_member';
  insert into storage.objects (bucket_id, name) values ('evidence', o2 || '/x/file.jpg');
  v := pg_temp.r(ua, format('select public.admin_demo_delete(%L, ''CD Dev Arms'')', d2), 'aal2');
  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d2), 'aal2');
  perform private.cleanup_demos();
  v := concat_ws(' | ', v, pg_temp.r(ua, format('select public.admin_demo_delete(%L, ''CD Dev'')', d2), 'aal2'), (select count(*) from public.organisations where id = o2), pg_temp.r(ua, format('select public.admin_demo_delete(%L, ''cd dev arms '')', d2), 'aal2'));
  perform private.cleanup_demos();
  v2 := concat_ws(' ', (select count(*) from public.organisations where id = o2), (select count(*) from private.demos where id = d2), (select count(*) from public.audit_logs where organisation_id = o2), (select count(*) from auth.users where id = ud),
    (select count(*) from auth.users where id in (ue, us)), (select count(*) from public.organisations where id in (o1, o_eli)), (select count(*) from private.storage_purge_queue q where q.path like o2 || '/%'));
  if v like 'ERR P0001 End the demo first.% | ERR P0001 Type the name% | 1 | ' and v2 = '0 0 0 0 2 2 1' then passed := passed + 1; else fails := fails || format('N20 %s / %s', v, v2); end if;

  -- N21 example demos: at most so many at once, in line, one job for one at a time; ended ones make room
  insert into private.app_settings (key, value) values ('demo_copies_max', '1') on conflict (key) do update set value = excluded.value;
  t3 := pg_temp.make(ua, d3, 'sample', 'CD Gus Hotel', 'gus-' || sfx || '@example.test', array['rota'], today + 2);
  v := concat_ws(' ', length(t3), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t3)), left(pg_temp.r(null, format('select public.demo_open_sample(%L)', t3)), 9), left(pg_temp.make(ub, d4, 'sample', 'CD Hal Hotel', 'hal-' || sfx || '@example.test', array['rota'], today + 2), 24));
  j := pg_temp.r(ua, 'select public.admin_demos()', 'aal2')::jsonb;
  v := concat_ws(' ', v, j ->> 'copies', j ->> 'copies_max', (select x ->> 'state' from jsonb_array_elements(j -> 'demos') x where x ->> 'id' = d3::text));
  perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d3), 'aal2');
  perform private.cleanup_demos();
  v := concat_ws(' ', v, length(pg_temp.make(ub, d4, 'sample', 'CD Hal Hotel', 'hal-' || sfx || '@example.test', array['rota'], today + 2)), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', t3)), (select count(*) from auth.users u where u.email like '%' || private.demo_copy_name(d3) || '%'),
    left(pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', d3, today + 3), 'aal2'), 9), left(pg_temp.r(ua, format('select public.admin_demo_bought(%L)', d4), 'aal2'), 9));
  update private.demos set ends_at = now() - interval '13 months' where id = d3;
  perform private.cleanup_demos();
  v := concat_ws(' ', v, (select count(*) from private.demos where id = d3));
  if v = '43 preparing ERR P0002 ERR P0001 There are alre 1 1 preparing 43 ended 0 ERR P0001 ERR P0001 0' then passed := passed + 1; else fails := fails || ('N21 ' || v); end if;

  -- N22 the change record says who did what to which business, never the link or the contact's details
  select string_agg(distinct l.action, ',' order by l.action) into v from private.platform_audit_log l where l.action like 'demo.%' and l.admin_user_id in (ua, ub);
  select count(*) into n from private.platform_audit_log l where l.admin_user_id in (ua, ub) and (l::text ~* ('cleo-|dev-' || sfx) or strpos(l::text, t1) > 0 or strpos(l::text, t2) > 0 or strpos(l::text, t3) > 0 or l::text ~ 'Cleo Contact');
  if v = 'demo.bought,demo.created,demo.dates,demo.deleted,demo.end,demo.modules' and n = 0 and pg_temp.r(ua, 'select count(*) from public.admin_activity(50) a where a.action like ''demo.%''', 'aal2')::int >= 10 then passed := passed + 1; else fails := fails || format('N22 %s, %s', v, n); end if;

  if cardinality(fails) > 0 then raise exception E'CONSOLE DEMOS TESTS FAILED (%/22):\n  %', passed, array_to_string(fails, E'\n  '); end if;
  raise exception 'CONSOLE DEMOS TESTS PASSED (%/22)', passed;
end $t$;
